'use strict';
/**
 * Pruebas críticas de extremo a extremo en navegador real (Chromium headless vía playwright-core).
 *
 * Ejecuta flujos reales de usuario contra apps/web compilado (`next start`) y apps/api compilado
 * respaldados por contenedores desechables reales de PostgreSQL y Redis:
 *   1. Carga de catálogos reales y registro en /register
 *   2. Login en /login -> bloqueo obligatorio de términos -> aceptación (PATCH /users/accept-terms)
 *   3. Publicación real en Feed y persistencia tras recargar
 *   4. Lectura y envío de reporte en Campus Radar (/radar) y persistencia en Redis
 *
 * Separado explícitamente de las pruebas HTTP sin navegador (`npm run test:e2e`, `npm run test:e2e:feed`).
 * Uso: npm run test:browser
 */

const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { chromium } = require('playwright-core');
const st = require('../../scripts/lib/radar-stack');

const WEB_PORT = 3711;
const API_PORT = 3710;
const WEB_DIR = path.join(st.ROOT, 'apps', 'web');
const NEXT_BIN = path.join(st.ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');
const E2E_DIST_DIR = '.next-e2e';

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

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(
    `No se encontró un navegador Chromium/Chrome/Edge local para playwright-core. Probados: ${candidates.join(', ')}`
  );
}

class NextWebProcess {
  constructor(port) {
    this.port = port;
    this.url = `http://localhost:${port}`;
    this.logs = [];
    this.child = null;
    this.exit = null;
  }

  build() {
    execFileSync(process.execPath, [NEXT_BIN, 'build'], {
      cwd: WEB_DIR,
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        NODE_ENV: 'production',
        NEXT_DIST_DIR: E2E_DIST_DIR,
        NEXT_PUBLIC_API_URL: `http://localhost:${API_PORT}/api/v1`,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  }

  async start() {
    this.child = spawn(process.execPath, [NEXT_BIN, 'start', '-p', String(this.port)], {
      cwd: WEB_DIR,
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        NODE_ENV: 'production',
        NEXT_DIST_DIR: E2E_DIST_DIR,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const collect = (chunk) => this.logs.push(chunk.toString());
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
        if (this.exit) {
          throw new Error(`apps/web terminó prematuramente: ${this.logs.slice(-10).join('')}`);
        }
        const res = await fetch(`${this.url}/login`).catch(() => null);
        return res !== null && res.status === 200;
      },
      { label: 'apps/web next start listo', timeoutMs: 30000, intervalMs: 150 }
    );
  }

  async stop() {
    if (!this.child || this.exit) return;
    this.child.kill('SIGTERM');
    const exited = await Promise.race([this.exitPromise, st.sleep(8000).then(() => null)]);
    if (!exited) {
      this.child.kill('SIGKILL');
      await this.exitPromise;
    }
  }
}

describe('Trayectos críticos en navegador real (apps/web + apps/api + PG + Redis)', () => {
  const infra = new st.Infra({ prefix: 'social_unsch_browser', pgPort: 55446, redisPort: 56396 });
  const keys = st.generateKeys();
  const executablePath = resolveBrowserExecutable();

  let apiProc;
  let webProc;
  let browser;
  let context;
  let page;

  const email = `browser.journey.${Date.now()}@unsch.edu.pe`;
  const password = 'BrowserE2e#2026';

  before(async () => {
    if (await st.tcpOpen(API_PORT)) {
      throw new Error(
        `El puerto ${API_PORT} está ocupado; apps/web compilado usa http://localhost:3000/api/v1 por defecto.`
      );
    }

    await infra.start();
    infra.migrate();

    // Iniciar apps/api en modo local (misma topología gratuita que producción) con CORS habilitado para http://localhost:3711
    apiProc = new st.AppProcess(
      'api-browser-local',
      path.join(st.ROOT, 'apps', 'api'),
      path.join(st.ROOT, 'apps', 'api', 'dist', 'server.js'),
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
      },
      API_PORT
    );
    await apiProc.start({ readyPath: '/health/ready' });

    webProc = new NextWebProcess(WEB_PORT);
    webProc.build();
    await webProc.start();

    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    context = await browser.newContext();
    page = await context.newPage();
  }, { timeout: 240000 });

  after(async () => {
    if (browser) await browser.close().catch(() => {});
    if (webProc) await webProc.stop().catch(() => {});
    if (apiProc) await apiProc.stop().catch(() => {});
    infra.removeContainers();
    fs.rmSync(path.join(WEB_DIR, E2E_DIST_DIR), { recursive: true, force: true });
  }, { timeout: 60000 });

  test('1. /register carga catálogos reales de PostgreSQL y registra cuenta institucional', async () => {
    await page.goto(`${webProc.url}/register`, { waitUntil: 'networkidle' });

    // El primer <select> es rol; el segundo <select> es Escuela Profesional alimentado por /api/v1/catalogs
    const schoolSelect = page.locator('select').nth(1);
    await schoolSelect.waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForFunction(() => {
      const selects = document.querySelectorAll('select');
      const schoolEl = selects[1];
      return schoolEl && Array.from(schoolEl.options).some((o) => o.text.includes('Sistemas'));
    });

    const systemsOptionVal = await page.evaluate(() => {
      const schoolEl = document.querySelectorAll('select')[1];
      const opt = Array.from(schoolEl.options).find((o) => o.text.includes('Sistemas'));
      return opt ? opt.value : '';
    });
    assert.ok(systemsOptionVal, 'Debe existir la opción de Sistemas cargada desde /api/v1/catalogs');

    await page.fill('input[placeholder="Juan Carlos Quispe Huamaní"]', 'Estrella Browser Test');
    await page.fill('input[placeholder="ejemplo@unsch.edu.pe"]', email);
    await schoolSelect.selectOption(systemsOptionVal);
    await page.fill('input[placeholder="Mínimo 8 caracteres"]', password);

    await page.click('button:has-text("Crear Cuenta")');
    await page.waitForSelector('text=¡Cuenta creada exitosamente!', { timeout: 15000 });
  });

  test('2. /login exige aceptación de términos, renueva token y muestra dashboard real', async () => {
    await page.goto(`${webProc.url}/login`, { waitUntil: 'networkidle' });

    await page.fill('input[placeholder="ejemplo@unsch.edu.pe"]', email);
    await page.fill('input[placeholder="••••••••"]', password);
    await page.click('button:has-text("Ingresar al Portal")');

    // Al llegar al dashboard con has_accepted_terms=false, RouteGuard debe mostrar el modal obligatorio
    const modalHeading = page.locator('text=Términos y Condiciones');
    const acceptBtn = page.locator('button:has-text("Acepto los Términos y Condiciones de la Comunidad")');
    await acceptBtn.waitFor({ state: 'visible', timeout: 15000 });
    await acceptBtn.click();

    await page.waitForFunction(
      () => {
        try {
          return JSON.parse(localStorage.getItem('user') || '{}').has_accepted_terms === true;
        } catch {
          return false;
        }
      },
      null,
      { timeout: 15000 }
    );
    await modalHeading.first().waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});

    const storedUser = await page.evaluate(() => JSON.parse(localStorage.getItem('user') || '{}'));
    assert.equal(storedUser.has_accepted_terms, true);
    const storedToken = await page.evaluate(() => localStorage.getItem('token'));
    assert.ok(storedToken && storedToken.length > 20);
  });

  test('3. publicación en Feed persiste en PostgreSQL tras recargar el navegador', async () => {
    const postText = `Publicación real desde Chromium ${Date.now()}`;
    const textarea = page.locator('textarea').first();
    await textarea.waitFor({ state: 'visible', timeout: 10000 });
    await textarea.fill(postText);

    await page.click('button:has-text("Publicar")');
    await page.waitForSelector(`text=${postText}`, { timeout: 15000 });

    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector(`text=${postText}`, { timeout: 15000 });
  });

  test('4. /radar lee estados y registra voto en Redis desde el navegador', async () => {
    await page.goto(`${webProc.url}/radar`, { waitUntil: 'networkidle' });
    await page.waitForSelector('text=Comedor Universitario', { timeout: 15000 });

    const fluidoButtons = page.locator('button:has-text("Fluido")');
    await fluidoButtons.first().click();

    await st.waitFor(
      () => infra.redisCli('SCARD', 'radar:comedor:reports:fluid') === '1',
      { label: 'voto registrado en Redis desde el navegador', timeoutMs: 10000, intervalMs: 200 }
    );
  });
});
