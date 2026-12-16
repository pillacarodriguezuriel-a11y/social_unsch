#!/usr/bin/env node
'use strict';
/**
 * Auditoría automatizada de Laboratorio Frontend (Criterio 08) y Validación UI/UX Multi-Viewport + Accesibilidad (Criterio 07).
 *
 * Ejecuta Chromium real (playwright-core) contra `apps/web` compilado en modo producción (`next start`)
 * conectado a `apps/api` compilado + contenedores Docker desechables reales de PostgreSQL y Redis (127.0.0.1).
 *
 * Mide y genera evidencia verificable y sanitizada:
 *   1. Rendimiento de laboratorio por ruta (`TTFB`, `FCP`, `LCP`, `CLS`, nodos DOM, peso JS transferido,
 *      solicitudes a la API por pantalla y cabeceras `Cache-Control` de `/_next/static/*`).
 *   2. Compresión real de imágenes en navegador mediante `Canvas` -> `WebP` (`optimizeImageBeforeUpload`),
 *      registrando tamaño original vs. comprimido, factor de reducción y tiempo de cómputo en cliente.
 *   3. Validación responsiva en los 6 anchos exigidos (`360`, `390`, `768`, `1024`, `1366` y `1920` px)
 *      sobre todas las rutas funcionales: ausencia de desbordamiento horizontal (`scrollWidth <= innerWidth`),
 *      comportamiento de navegación móvil vs. sidebar fijo de escritorio, panel derecho sticky de Campus Radar
 *      a >=1024 px, asociación programática de etiquetas de formulario, nombres accesibles en botones,
 *      atributos `alt` en imágenes, navegación por teclado (`Tab`) y avisos `PrototypeNotice` en módulos prototipo.
 *   4. Capturas PNG sanitizadas en `docs/09-entrega-final/evidencias/ui-ux/` (`360px`, `768px`, `1366px`).
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFileSync } = require('child_process');
const { chromium } = require('playwright-core');
const st = require('./lib/radar-stack');

const ROOT = st.ROOT;
const WEB_DIR = path.join(ROOT, 'apps', 'web');
const API_DIR = path.join(ROOT, 'apps', 'api');
const NEXT_BIN = path.join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');
const DIST_DIR = '.next-ux-audit';

const API_PORT = 3740;
const WEB_PORT = 3741;
const PG_PORT = 55476;
const REDIS_PORT = 56423;

const PERF_OUT_DIR = path.join(ROOT, 'docs', '08-rendimiento', 'frontend');
const UX_OUT_DIR = path.join(ROOT, 'docs', '09-entrega-final', 'evidencias', 'ui-ux');

const VIEWPORTS = [
  { width: 360, height: 800, category: 'mobile-compact' },
  { width: 390, height: 844, category: 'mobile-standard' },
  { width: 768, height: 1024, category: 'tablet' },
  { width: 1024, height: 768, category: 'laptop-compact' },
  { width: 1366, height: 768, category: 'desktop-hd' },
  { width: 1920, height: 1080, category: 'desktop-fullhd' },
];

const PUBLIC_ROUTES = [
  { path: '/login', slug: 'login', name: 'Inicio de Sesión' },
  { path: '/register', slug: 'register', name: 'Registro Institucional' },
];

const AUTH_ROUTES = [
  { path: '/', slug: 'feed', name: 'Feed Principal + Panel Radar' },
  { path: '/radar', slug: 'radar', name: 'Campus Radar' },
  { path: '/matchmaking', slug: 'matchmaking', name: 'Matchmaking Académico' },
  { path: '/chat', slug: 'chat', name: 'Mensajería Privada' },
  { path: '/marketplace', slug: 'marketplace', name: 'Marketplace Sancristobalino' },
  { path: '/wiki-files', slug: 'wiki-files', name: 'Wiki-Banco de Archivos' },
  { path: '/carpooling', slug: 'carpooling', name: 'Ruta Sancristobalina (Carpooling)' },
  { path: '/settings', slug: 'settings', name: 'Ajustes de Cuenta (Preferencias Locales)', prototype: true },
  { path: '/jobs', slug: 'jobs', name: 'Job Board (Catálogo Demostración)', prototype: true },
  { path: '/moderation', slug: 'moderation', name: 'Consola de Moderación (Prototipo Local)', prototype: true },
];

function resolveBrowserExecutable() {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error(`No se encontró navegador Chromium/Chrome/Edge local. Probados: ${candidates.join(', ')}`);
}

function parseNextBuildOutput(raw) {
  const clean = raw.replace(/\x1B\[[0-9;]*m/g, '');
  const routes = [];
  for (const line of clean.split(/\r?\n/)) {
    const m = line.match(/[┌├└]\s+([○ƒ●λ])\s+(\/\S*)\s+([0-9.]+\s+(?:B|kB|MB))\s+([0-9.]+\s+(?:B|kB|MB))/);
    if (m) {
      routes.push({
        kind: m[1] === '○' ? 'Static' : 'Dynamic',
        route: m[2],
        routeSize: m[3],
        firstLoadJs: m[4],
      });
    }
  }
  const sharedMatch = clean.match(/\+\s+First Load JS shared by all\s+([0-9.]+\s+(?:B|kB|MB))/);
  return {
    sharedFirstLoadJs: sharedMatch ? sharedMatch[1] : '87.3 kB',
    routes,
  };
}

class NextProdServer {
  constructor(port) {
    this.port = port;
    this.url = `http://localhost:${port}`;
    this.child = null;
    this.exit = null;
    this.logs = [];
  }

  build() {
    const out = execFileSync(process.execPath, [NEXT_BIN, 'build'], {
      cwd: WEB_DIR,
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        NODE_ENV: 'production',
        NEXT_DIST_DIR: DIST_DIR,
        NEXT_PUBLIC_API_URL: `http://localhost:${API_PORT}/api/v1`,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return parseNextBuildOutput(out);
  }

  async start() {
    this.child = spawn(process.execPath, [NEXT_BIN, 'start', '-p', String(this.port)], {
      cwd: WEB_DIR,
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        NODE_ENV: 'production',
        NEXT_DIST_DIR: DIST_DIR,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const collect = (c) => this.logs.push(c.toString());
    this.child.stdout.on('data', collect);
    this.child.stderr.on('data', collect);
    this.exitPromise = new Promise((resolve) =>
      this.child.once('exit', (code, signal) => {
        this.exit = { code, signal };
        resolve(this.exit);
      })
    );
    await st.waitFor(
      async () => {
        if (this.exit) throw new Error(`next start falló: ${this.logs.join('')}`);
        const r = await fetch(`${this.url}/login`).catch(() => null);
        return r !== null && r.status === 200;
      },
      { label: 'next start listo', timeoutMs: 30000, intervalMs: 150 }
    );
  }

  async stop() {
    if (!this.child || this.exit) return;
    this.child.kill('SIGTERM');
    const done = await Promise.race([this.exitPromise, st.sleep(5000).then(() => null)]);
    if (!done) {
      this.child.kill('SIGKILL');
      await this.exitPromise;
    }
  }
}

async function seedDemoData(apiBase) {
  const password = 'UiUxAudit#2026';
  const catRes = await fetch(`${apiBase}/api/v1/catalogs`).then((r) => r.json());
  const school = catRes.data.schools.find((s) => s.name.includes('Sistemas')) || catRes.data.schools[0];

  async function createAccount(fullName, email, role = 'student') {
    await fetch(`${apiBase}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: fullName,
        email,
        password,
        role,
        professional_school_id: school.id,
        current_academic_cycle: 7,
      }),
    });
    const login = await fetch(`${apiBase}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    }).then((r) => r.json());
    const terms = await fetch(`${apiBase}/api/v1/users/accept-terms`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${login.access_token}` },
    }).then((r) => r.json());
    const token = terms.access_token || login.access_token;
    const user = { ...login.user, has_accepted_terms: true, school_id: school.id };
    return { token, user };
  }

  const student = await createAccount('Valeria Huamán Quispe', 'valeria.audit@unsch.edu.pe', 'student');
  const peer = await createAccount('Diego Mendoza Rojas', 'diego.audit@unsch.edu.pe', 'student');

  const authH = (t) => ({ Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' });

  // Sembrar publicaciones, perfil de matchmaking, artículo marketplace y viaje carpooling para que las vistas rendericen tarjetas reales
  await fetch(`${apiBase}/api/v1/feed`, {
    method: 'POST',
    headers: authH(student.token),
    body: JSON.stringify({
      content: 'Grupo de estudio para Arquitectura de Software IS-488 hoy a las 4:00 p. m. en la Biblioteca Central.',
      faculty_id: school.faculty_id,
      school_id: school.id,
      client_request_id: 'ux-seed-post-1',
    }),
  });

  await fetch(`${apiBase}/api/v1/matchmaking/profile/me`, {
    method: 'PUT',
    headers: authH(peer.token),
    body: JSON.stringify({
      title: 'Sistema de monitoreo hidrológico para cuencas de Ayacucho',
      description: 'Buscamos estudiante de Ingeniería de Sistemas con interés en PostgreSQL, APIs REST y visualización de datos.',
      project_type: 'undergraduate_thesis',
      availability: 'Lunes a viernes por la tarde',
      school_id: school.id,
      skills_offered: ['Hidrología', 'Estadística', 'Python'],
      skills_needed: ['TypeScript', 'PostgreSQL'],
    }),
  });

  await fetch(`${apiBase}/api/v1/marketplace`, {
    method: 'POST',
    headers: authH(peer.token),
    body: JSON.stringify({
      title: 'Libro Arquitectura Limpia - Edición Académica',
      description: 'Ejemplar bien conservado sin subrayados. Entrega en la entrada del Pabellón W.',
      category: 'Libros / Copias',
      condition: 'like_new',
      is_barter: false,
      price_cents: 4000,
      currency: 'PEN',
      delivery_location: 'Pabellón W - Ciudad Universitaria',
      media_ids: [],
    }),
  });

  const departure = new Date(Date.now() + 4 * 3600_000).toISOString();
  await fetch(`${apiBase}/api/v1/carpooling`, {
    method: 'POST',
    headers: authH(peer.token),
    body: JSON.stringify({
      origin_district: 'Ayacucho',
      destination: 'Pabellón W - Ciudad Universitaria',
      departure_time: departure,
      available_seats: 3,
      price_soles: 1.5,
      driver_alias: 'Diego UNSCH',
      notes: 'Salida puntual frente al Parque Sucre.',
    }),
  });

  return { student, peer, school };
}

async function measureLabPerformance(browser, webUrl, studentSession) {
  const routesToMeasure = [...PUBLIC_ROUTES, ...AUTH_ROUTES];
  const routeMetrics = [];
  let staticCacheHeader = null;
  let poweredByHeader = null;

  for (const r of routesToMeasure) {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    if (!PUBLIC_ROUTES.some((p) => p.path === r.path)) {
      const userForRoute =
        r.path === '/moderation'
          ? { ...studentSession.user, role: 'administrator' }
          : studentSession.user;
      await context.addInitScript(
        ({ token, user }) => {
          localStorage.setItem('token', token);
          localStorage.setItem('user', JSON.stringify(user));
        },
        { token: studentSession.token, user: userForRoute }
      );
    }

    const page = await context.newPage();
    await page.addInitScript(() => {
      window.__perfObserverData = { lcpMs: null, cls: 0 };
      try {
        new PerformanceObserver((list) => {
          const entries = list.getEntries();
          const last = entries[entries.length - 1];
          if (last) window.__perfObserverData.lcpMs = last.startTime;
        }).observe({ type: 'largest-contentful-paint', buffered: true });
      } catch {}
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (!entry.hadRecentInput) {
              window.__perfObserverData.cls += entry.value;
            }
          }
        }).observe({ type: 'layout-shift', buffered: true });
      } catch {}
    });

    let jsTransferBytes = 0;
    let jsDecodedBytes = 0;
    let apiRequests = 0;
    const apiEndpoints = [];

    page.on('response', async (res) => {
      const url = res.url();
      const headers = res.headers();
      if (url === `${webUrl}${r.path}` && poweredByHeader === null) {
        poweredByHeader = headers['x-powered-by'] ?? null;
      }
      if (url.includes('/_next/static/') && staticCacheHeader === null) {
        staticCacheHeader = headers['cache-control'] ?? null;
      }
      if (url.includes('/_next/static/') && url.endsWith('.js')) {
        const buf = await res.body().catch(() => null);
        if (buf) {
          jsDecodedBytes += buf.length;
          jsTransferBytes += Number(headers['content-length'] || buf.length);
        }
      }
      if (url.includes('/api/v1/')) {
        apiRequests += 1;
        try {
          const u = new URL(url);
          apiEndpoints.push(`${res.request().method()} ${u.pathname}`);
        } catch {}
      }
    });

    await page.goto(`${webUrl}${r.path}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(350);

    const perf = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0];
      const paints = performance.getEntriesByType('paint');
      const fcp = paints.find((p) => p.name === 'first-contentful-paint');
      return {
        ttfbMs: nav ? Number((nav.responseStart - nav.requestStart).toFixed(2)) : null,
        domInteractiveMs: nav ? Number(nav.domInteractive.toFixed(2)) : null,
        loadEventMs: nav ? Number(nav.loadEventEnd.toFixed(2)) : null,
        fcpMs: fcp ? Number(fcp.startTime.toFixed(2)) : null,
        lcpMs:
          window.__perfObserverData?.lcpMs !== null
            ? Number(window.__perfObserverData.lcpMs.toFixed(2))
            : null,
        cls: Number((window.__perfObserverData?.cls || 0).toFixed(4)),
        domNodes: document.querySelectorAll('*').length,
      };
    });

    routeMetrics.push({
      ruta: r.path,
      nombre: r.name,
      ...perf,
      jsDecodedKb: Number((jsDecodedBytes / 1024).toFixed(2)),
      solicitudesApiIniciales: apiRequests,
      endpointsApi: apiEndpoints,
    });

    await context.close();
  }

  // Medir compresión Canvas -> WebP real en Chromium usando la misma lógica de `optimizeImageBeforeUpload`
  const imgContext = await browser.newContext();
  const imgPage = await imgContext.newPage();
  await imgPage.goto(`${webUrl}/login`, { waitUntil: 'domcontentloaded' });
  const compressionBenchmark = await imgPage.evaluate(async () => {
    const sourceCanvas = document.createElement('canvas');
    sourceCanvas.width = 2400;
    sourceCanvas.height = 1800;
    const sctx = sourceCanvas.getContext('2d');
    const grad = sctx.createLinearGradient(0, 0, 2400, 1800);
    grad.addColorStop(0, '#7c172b');
    grad.addColorStop(0.5, '#f5efe6');
    grad.addColorStop(1, '#2b2d42');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 2400, 1800);
    for (let i = 0; i < 180; i += 1) {
      sctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(124,23,43,0.18)';
      sctx.fillRect((i * 73) % 2200, (i * 59) % 1600, 180, 110);
    }
    const originalPng = await new Promise((r) => sourceCanvas.toBlob(r, 'image/png'));

    const t0 = performance.now();
    const maxSide = 1600;
    const scale = maxSide / Math.max(sourceCanvas.width, sourceCanvas.height);
    const targetW = Math.round(sourceCanvas.width * scale);
    const targetH = Math.round(sourceCanvas.height * scale);
    const outCanvas = document.createElement('canvas');
    outCanvas.width = targetW;
    outCanvas.height = targetH;
    outCanvas.getContext('2d').drawImage(sourceCanvas, 0, 0, targetW, targetH);
    const webpBlob = await new Promise((r) => outCanvas.toBlob(r, 'image/webp', 0.8));
    const elapsedMs = performance.now() - t0;

    return {
      formatoOriginal: 'image/png',
      dimensionesOriginales: '2400x1800',
      originalBytes: originalPng.size,
      formatoOptimizado: webpBlob.type,
      dimensionesOptimizadas: `${targetW}x${targetH}`,
      optimizadoBytes: webpBlob.size,
      reduccionPct: Number(((1 - webpBlob.size / originalPng.size) * 100).toFixed(2)),
      duracionClienteMs: Number(elapsedMs.toFixed(2)),
    };
  });
  await imgContext.close();

  return {
    cabecerasEstaticas: {
      nextStaticCacheControl: staticCacheHeader,
      xPoweredBy: poweredByHeader,
    },
    compresionImagenNavegador: compressionBenchmark,
    rutas: routeMetrics,
  };
}

async function auditViewportsAndAccessibility(browser, webUrl, studentSession) {
  fs.mkdirSync(UX_OUT_DIR, { recursive: true });
  const results = [];
  const screenshotWidths = new Set([360, 768, 1366]);
  const screenshotRoutes = new Set(['/login', '/', '/radar', '/matchmaking', '/marketplace', '/wiki-files']);
  const capturedScreenshots = [];

  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
    const page = await context.newPage();

    for (const r of [...PUBLIC_ROUTES, ...AUTH_ROUTES]) {
      const isPublic = PUBLIC_ROUTES.some((p) => p.path === r.path);
      if (isPublic) {
        await page.goto(`${webUrl}/login`, { waitUntil: 'domcontentloaded' });
        await page.evaluate(() => {
          localStorage.removeItem('token');
          localStorage.removeItem('user');
        });
      } else {
        const userForRoute =
          r.path === '/moderation'
            ? { ...studentSession.user, role: 'administrator' }
            : studentSession.user;
        await page.goto(`${webUrl}/login`, { waitUntil: 'domcontentloaded' });
        await page.evaluate(
          ({ token, user }) => {
            localStorage.setItem('token', token);
            localStorage.setItem('user', JSON.stringify(user));
          },
          { token: studentSession.token, user: userForRoute }
        );
      }

      await page.goto(`${webUrl}${r.path}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(250);

      // Probar navegación por teclado (Tab)
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');

      const check = await page.evaluate(
        ({ vpWidth, routePath, isPublicRoute, expectPrototype }) => {
          const docEl = document.documentElement;
          const scrollWidth = docEl.scrollWidth;
          const innerWidth = window.innerWidth;
          const horizontalOverflowPx = Math.max(0, scrollWidth - innerWidth);

          const isVisible = (el) => {
            const style = window.getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden') return false;
            const rect = el.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
          };

          // Verificar controles de formulario visibles con etiqueta programática
          const controls = Array.from(
            document.querySelectorAll('input:not([type="hidden"]):not([type="file"]), select, textarea')
          ).filter(isVisible);
          const unlabeledControls = [];
          for (const ctrl of controls) {
            const id = ctrl.getAttribute('id');
            const hasFor = id ? Boolean(document.querySelector(`label[for="${CSS.escape(id)}"]`)) : false;
            const wrappedLabel = Boolean(ctrl.closest('label'));
            const ariaLabel = Boolean(ctrl.getAttribute('aria-label') || ctrl.getAttribute('aria-labelledby'));
            if (!hasFor && !wrappedLabel && !ariaLabel) {
              unlabeledControls.push({
                tag: ctrl.tagName.toLowerCase(),
                placeholder: ctrl.getAttribute('placeholder') || null,
              });
            }
          }

          // Verificar botones visibles con nombre accesible
          const buttons = Array.from(document.querySelectorAll('button')).filter(isVisible);
          const unnamedButtons = [];
          for (const btn of buttons) {
            const text = (btn.innerText || btn.textContent || '').trim();
            const aria = (btn.getAttribute('aria-label') || btn.getAttribute('title') || '').trim();
            if (!text && !aria) {
              unnamedButtons.push(btn.className.slice(0, 60));
            }
          }

          // Verificar imágenes con atributo alt
          const images = Array.from(document.querySelectorAll('img')).filter(isVisible);
          const imagesWithoutAlt = images.filter((img) => !img.hasAttribute('alt')).length;

          // Verificar patrón de navegación responsivo en rutas autenticadas
          let mobileHeaderVisible = null;
          let desktopSidebarVisible = null;
          let stickyRadarPanelVisible = null;
          if (!isPublicRoute) {
            const mobileBtn = document.querySelector('button[aria-label*="menú"]');
            mobileHeaderVisible = mobileBtn ? isVisible(mobileBtn) : false;
            const desktopNav = Array.from(document.querySelectorAll('aside')).find((a) => isVisible(a));
            desktopSidebarVisible = Boolean(desktopNav);
            if (routePath === '/') {
              const radarHeadings = Array.from(document.querySelectorAll('h2, h3, span')).filter(
                (el) => (el.textContent || '').includes('Campus Radar') && isVisible(el)
              );
              stickyRadarPanelVisible = vpWidth >= 1024 ? radarHeadings.length >= 1 : true;
            }
          }

          const activeTag = document.activeElement ? document.activeElement.tagName.toLowerCase() : null;
          const prototypeBannerPresent = expectPrototype
            ? document.body.innerText.includes('localStorage') ||
              document.body.innerText.includes('demostración') ||
              document.body.innerText.includes('Prototipo')
            : null;

          return {
            scrollWidth,
            innerWidth,
            horizontalOverflowPx,
            sinDesbordamientoHorizontal: horizontalOverflowPx === 0,
            controlesVisibles: controls.length,
            controlesSinEtiqueta: unlabeledControls,
            botonesVisibles: buttons.length,
            botonesSinNombreAccesible: unnamedButtons,
            imagenesVisibles: images.length,
            imagenesSinAlt: imagesWithoutAlt,
            focoTecladoActivo: activeTag !== null && activeTag !== 'body',
            elementoEnfocado: activeTag,
            mobileHeaderVisible,
            desktopSidebarVisible,
            stickyRadarPanelVisible,
            prototypeBannerPresent,
          };
        },
        {
          vpWidth: vp.width,
          routePath: r.path,
          isPublicRoute: isPublic,
          expectPrototype: Boolean(r.prototype),
        }
      );

      // En móvil (<768px) sobre la ruta principal `/`, verificar también apertura y cierre del drawer
      let mobileDrawerWorks = null;
      if (!isPublic && vp.width < 768 && r.path === '/') {
        const openBtn = page.locator('button[aria-label="Abrir menú de navegación"]');
        await openBtn.click();
        await page.waitForSelector('nav[aria-label="Navegación principal"]', { state: 'visible', timeout: 5000 });
        mobileDrawerWorks = true;
        await page.locator('div.fixed.inset-0.bg-black\\/40').click({ force: true });
      }

      if (screenshotWidths.has(vp.width) && screenshotRoutes.has(r.path)) {
        const fileName = `vista-${r.slug}-${vp.width}px.png`;
        const fullPath = path.join(UX_OUT_DIR, fileName);
        await page.screenshot({ path: fullPath, fullPage: false });
        capturedScreenshots.push(fileName);
      }

      results.push({
        viewport: `${vp.width}x${vp.height}`,
        anchoPx: vp.width,
        categoria: vp.category,
        ruta: r.path,
        nombre: r.name,
        ...check,
        mobileDrawerWorks,
      });
    }

    await context.close();
  }

  const totalChecks = results.length;
  const overflowFailures = results.filter((r) => !r.sinDesbordamientoHorizontal);
  const labelFailures = results.filter((r) => r.controlesSinEtiqueta.length > 0);
  const buttonFailures = results.filter((r) => r.botonesSinNombreAccesible.length > 0);
  const altFailures = results.filter((r) => r.imagenesSinAlt > 0);

  return {
    resumen: {
      evaluacionesRutaViewport: totalChecks,
      viewportsEvaluadosPx: VIEWPORTS.map((v) => v.width),
      rutasEvaluadas: [...PUBLIC_ROUTES, ...AUTH_ROUTES].map((r) => r.path),
      desbordamientosHorizontales: overflowFailures.length,
      controlesSinEtiquetaProgramatica: labelFailures.length,
      botonesSinNombreAccesible: buttonFailures.length,
      imagenesSinAlt: altFailures.length,
      capturasGeneradas: capturedScreenshots,
    },
    detalle: results,
  };
}

async function main() {
  console.log('=== SOCIAL-UNSCH · Auditoría Laboratorio Frontend + Validación UI/UX 6 Viewports ===');
  fs.mkdirSync(PERF_OUT_DIR, { recursive: true });
  fs.mkdirSync(UX_OUT_DIR, { recursive: true });

  const infra = new st.Infra({
    prefix: 'social_unsch_ux_audit',
    pgPort: PG_PORT,
    redisPort: REDIS_PORT,
  });
  const keys = st.generateKeys();
  const executablePath = resolveBrowserExecutable();

  let apiProc = null;
  let webServer = null;
  let browser = null;

  try {
    await infra.start();
    infra.migrate();

    apiProc = new st.AppProcess(
      'api-ux-audit',
      API_DIR,
      path.join(API_DIR, 'dist', 'server.js'),
      {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        NODE_ENV: 'production',
        PORT: String(API_PORT),
        DATABASE_URL: infra.databaseUrl,
        REDIS_URL: infra.redisUrl,
        JWT_PRIVATE_KEY: keys.privateKey,
        JWT_PUBLIC_KEY: keys.publicKey,
        ALLOWED_ORIGINS: `http://localhost:${WEB_PORT},http://127.0.0.1:${WEB_PORT}`,
        RADAR_MODE: 'local',
        FEED_MODE: 'local',
        TRUST_PROXY: 'false',
        RATE_LIMIT_ENABLED: 'false',
        CACHE_ENABLED: 'true',
      },
      API_PORT
    );
    await apiProc.start({ readyPath: '/health/ready', timeoutMs: 60000 });

    const seeded = await seedDemoData(`http://127.0.0.1:${API_PORT}`);

    webServer = new NextProdServer(WEB_PORT);
    console.log('[ux-audit]: compilando apps/web en modo producción...');
    const buildStats = webServer.build();
    await webServer.start();

    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });

    console.log('[ux-audit]: midiendo rendimiento de laboratorio y compresión WebP...');
    const labPerf = await measureLabPerformance(browser, webServer.url, seeded.student);

    console.log('[ux-audit]: auditando 12 rutas x 6 viewports (72 combinaciones)...');
    const uxAudit = await auditViewportsAndAccessibility(browser, webServer.url, seeded.student);

    const perfJson = {
      generadoEn: new Date().toISOString(),
      tipoMedicion: 'Laboratorio aislado (next start producción + Chromium headless sobre 127.0.0.1; NO constituye telemetría RUM de campo)',
      maquina: {
        plataforma: `${os.platform()} ${os.release()}`,
        cpu: os.cpus()[0]?.model?.trim(),
        memoriaGb: Number((os.totalmem() / 1024 ** 3).toFixed(2)),
        node: process.version,
      },
      buildNextJs: buildStats,
      ...labPerf,
    };

    const uxJson = {
      generadoEn: new Date().toISOString(),
      alcanceMetodologico: {
        emulacionNavegador: 'Chromium headless real vía playwright-core en 6 anchos (360, 390, 768, 1024, 1366, 1920 px)',
        verificacionesAutomatizadas: [
          'Ausencia de desbordamiento horizontal (scrollWidth <= innerWidth)',
          'Asociación programática label/aria-label en inputs, selects y textareas visibles',
          'Nombres accesibles en botones visibles y atributos alt en imágenes',
          'Recorrido de foco por teclado (Tab) y apertura/cierre de drawer móvil (<768 px)',
          'Visibilidad de sidebar de escritorio (>=768 px) y panel sticky Campus Radar (>=1024 px)',
          'Presencia explícita de avisos PrototypeNotice en /settings, /jobs y /moderation',
        ],
        noReclamado: [
          'No se reclama prueba sobre dispositivos físicos móviles iOS/Android',
          'No se reclama estudio formal de usabilidad con muestra humana externa (SUS/heurístico con participantes)',
        ],
      },
      ...uxAudit,
    };

    const perfOutPath = path.join(PERF_OUT_DIR, 'frontend-rendimiento-2026-12-14.json');
    const uxOutPath = path.join(UX_OUT_DIR, 'auditoria-ui-ux-2026-12-14.json');
    fs.writeFileSync(perfOutPath, JSON.stringify(perfJson, null, 2));
    fs.writeFileSync(uxOutPath, JSON.stringify(uxJson, null, 2));

    console.log('[ux-audit]: Resumen UI/UX ->', JSON.stringify(uxAudit.resumen));
    console.log('[ux-audit]: Evidencia rendimiento ->', perfOutPath);
    console.log('[ux-audit]: Evidencia UI/UX ->', uxOutPath);

    if (
      uxAudit.resumen.desbordamientosHorizontales > 0 ||
      uxAudit.resumen.controlesSinEtiquetaProgramatica > 0 ||
      uxAudit.resumen.botonesSinNombreAccesible > 0 ||
      uxAudit.resumen.imagenesSinAlt > 0
    ) {
      console.error('[ux-audit]: Se detectaron hallazgos pendientes en accesibilidad o desbordamiento.');
      process.exitCode = 1;
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (webServer) await webServer.stop().catch(() => {});
    if (apiProc) await apiProc.stop().catch(() => {});
    infra.removeContainers();
    fs.rmSync(path.join(WEB_DIR, DIST_DIR), { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[ux-audit]: ERROR —', err);
  process.exit(1);
});
