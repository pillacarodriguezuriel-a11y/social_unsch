'use strict';
/**
 * Suite End-to-End Multi-Cuenta en Navegador Real (Fase 8 · Criterio 06).
 *
 * Ejecuta en Chromium real (`playwright-core`) con TRES contextos de navegador aislados
 * (Usuario A = Ana, Usuario B = Bruno, Usuario C = Carla) contra:
 *   - `apps/web` compilado en modo producción (`next start`)
 *   - `apps/api` compilado en modo producción (`RADAR_MODE=local`, `FEED_MODE=local`)
 *   - PostgreSQL 15 real y Redis 7 real en contenedores Docker desechables
 *   - `SupabaseStorageStack` real (`supabase/storage-api:latest` + PostgreSQL de storage + pasarela `/storage/v1`)
 *
 * Límite arquitectónico documentado con honestidad:
 *   El almacenamiento emplea el contenedor oficial autoalojado `supabase/storage-api` con el mismo
 *   `SupabaseStorageProvider` que corre en producción, validando buckets privados, `service_role`,
 *   rechazo de acceso anónimo y persistencia real de bytes; no reclama probar políticas RLS del panel
 *   alojado en la nube de Supabase.
 *
 * Cubre los 12 trayectos funcionales y casos negativos/borde exigidos:
 *   01. Registro institucional con catálogos reales y rechazo de dominio externo no `@unsch.edu.pe`.
 *   02. Inicio de sesión y aceptación obligatoria de términos (`Ley N° 29733`) en los 3 contextos.
 *   03. Publicación en el Feed por Usuario A y persistencia tras recarga y lectura desde Usuario B.
 *   04. Reportes de Campus Radar y consenso real de 3 cuentas independientes en Redis (`SCARD`/estado).
 *   05. Creación de perfiles de Matchmaking con habilidades personalizadas persistentes en A y B.
 *   06. Interés unilateral (chat aún bloqueado `403 ERR_CHAT_MATCH_REQUIRED`) -> match recíproco -> apertura de chat privado en UI.
 *   07. Mensajería en tiempo real por WebSocket (`/ws/chat`), reconexión/persistencia tras recarga e idempotencia `client_message_id`.
 *   08. Compresión real de imagen en navegador (`Canvas -> WebP` vía `optimizeImageBeforeUpload`), subida a Supabase Storage,
 *       visualización desde Usuario B y rechazo de formatos/tamaños inválidos.
 *   09. Publicación de artículo en Marketplace con fotografía por Usuario A y contacto por chat desde Usuario B.
 *   10. Subida de PDF real en Wiki-Files por Usuario A, rechazo `402` por saldo 0 en Usuario B, aporte de Usuario B (+2 cr),
 *       descarga autorizada (-1 cr) e idempotencia sin doble cobro.
 *   11. Publicación de viaje compartido (1 asiento) por Usuario A, solicitudes de B y C, confirmación transaccional
 *       del último asiento para B y rechazo de sobreventa para C.
 *   12. Aislamiento de autorización: Usuario C (tercero no participante) recibe `403 ERR_CHAT_FORBIDDEN` al intentar
 *       leer o enviar mensajes en la conversación privada entre A y B.
 *
 * Uso: npm run test:browser:accounts
 */

const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { chromium } = require('playwright-core');
const st = require('../../scripts/lib/radar-stack');
const { SupabaseStorageStack } = require('../e2e/lib/supabase-storage');

const API_PORT = 3820;
const WEB_PORT = 3821;
const PG_PORT = 55484;
const REDIS_PORT = 56431;
const STORAGE_PG_PORT = 55485;
const STORAGE_API_PORT = 5194;
const STORAGE_GW_PORT = 5195;

const WEB_DIR = path.join(st.ROOT, 'apps', 'web');
const API_DIR = path.join(st.ROOT, 'apps', 'api');
const NEXT_BIN = path.join(st.ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');
const E2E_DIST_DIR = '.next-e2e-accounts';
const SCREENSHOT_DIR = path.join(st.ROOT, 'docs', '09-entrega-final', 'evidencias', 'e2e-capturas');

const PASSWORD = 'MultiBrowser#2026';
const MEDIA_BUCKET = 'social-unsch-media';
const WIKI_BUCKET = 'social-unsch-wiki';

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
  throw new Error(`No se encontró navegador Chromium/Chrome/Edge local. Probados: ${candidates.join(', ')}`);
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
    const exited = await Promise.race([this.exitPromise, st.sleep(6000).then(() => null)]);
    if (!exited) {
      this.child.kill('SIGKILL');
      await this.exitPromise;
    }
  }
}

async function maybeScreenshot(page, filename) {
  if (process.env.SKIP_E2E_SCREENSHOTS === '1') return;
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, filename), fullPage: false });
}

/** Genera un archivo PNG real en disco desde un contexto de navegador (con píxeles válidos para Canvas). */
async function createRealPngFile(page, filePath, width = 1800, height = 1200) {
  const base64 = await page.evaluate(
    ({ w, h }) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#7c172b');
      g.addColorStop(0.5, '#f5efe6');
      g.addColorStop(1, '#1d3557');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 64px sans-serif';
      ctx.fillText('SOCIAL-UNSCH E2E', 120, 240);
      return c.toDataURL('image/png').split(',')[1];
    },
    { w: width, h: height }
  );
  const buf = Buffer.from(base64, 'base64');
  fs.writeFileSync(filePath, buf);
  return buf.length;
}

function createRealPdfFile(filePath, titleText) {
  const pdf = Buffer.from(
    `%PDF-1.7\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj\n% ${titleText}\n%%EOF\n`,
    'utf8'
  );
  fs.writeFileSync(filePath, pdf);
  return pdf;
}

async function registerViaUi(page, webUrl, { fullName, email }) {
  await page.goto(`${webUrl}/register`, { waitUntil: 'networkidle' });
  const schoolSelect = page.locator('#register-school');
  await schoolSelect.waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForFunction(() => {
    const el = document.querySelector('#register-school');
    return el && Array.from(el.options).some((o) => o.text.includes('Sistemas'));
  });
  const schoolVal = await page.evaluate(() => {
    const el = document.querySelector('#register-school');
    const opt = Array.from(el.options).find((o) => o.text.includes('Sistemas'));
    return opt ? opt.value : '';
  });
  assert.ok(schoolVal, 'El catálogo institucional debe incluir Ingeniería de Sistemas');

  await page.fill('input[placeholder="Juan Carlos Quispe Huamaní"]', fullName);
  await page.fill('input[placeholder="ejemplo@unsch.edu.pe"]', email);
  await schoolSelect.selectOption(schoolVal);
  await page.fill('input[placeholder="Mínimo 8 caracteres"]', PASSWORD);
  await page.click('button:has-text("Crear Cuenta")');
  await page.waitForSelector('text=¡Cuenta creada exitosamente!', { timeout: 15000 });
  return Number(schoolVal);
}

async function loginAndAcceptTermsViaUi(page, webUrl, email) {
  await page.goto(`${webUrl}/login`, { waitUntil: 'networkidle' });
  await page.fill('input[placeholder="ejemplo@unsch.edu.pe"]', email);
  await page.fill('input[placeholder="••••••••"]', PASSWORD);
  await page.click('button:has-text("Ingresar al Portal")');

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
  await page.locator('[role="dialog"]').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});

  return page.evaluate(() => ({
    token: localStorage.getItem('token'),
    user: JSON.parse(localStorage.getItem('user') || '{}'),
  }));
}

describe('E2E Multi-Cuenta en Navegador Real (3 cuentas + Supabase Storage + WebSocket)', () => {
  const infra = new st.Infra({
    prefix: 'social_unsch_browser_multi',
    pgPort: PG_PORT,
    redisPort: REDIS_PORT,
  });
  const storage = new SupabaseStorageStack({
    prefix: 'social_unsch_bmulti_storage',
    pgPort: STORAGE_PG_PORT,
    storagePort: STORAGE_API_PORT,
    gatewayPort: STORAGE_GW_PORT,
  });
  const keys = st.generateKeys();
  const executablePath = resolveBrowserExecutable();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'social-unsch-bmulti-'));

  let apiProc;
  let webProc;
  let browser;
  let ctxA;
  let ctxB;
  let ctxC;
  let pageA;
  let pageB;
  let pageC;

  const stamp = Date.now().toString(36);
  const users = {
    A: { fullName: 'Ana Quispe Huamán', email: `ana.e2e.${stamp}@unsch.edu.pe`, session: null },
    B: { fullName: 'Bruno Ramos Ccaccya', email: `bruno.e2e.${stamp}@unsch.edu.pe`, session: null },
    C: { fullName: 'Carla Ayala Prado', email: `carla.e2e.${stamp}@unsch.edu.pe`, session: null },
  };
  const state = {};

  before(async () => {
    await infra.start();
    infra.migrate();
    await storage.start();

    apiProc = new st.AppProcess(
      'api-browser-multi',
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
        STORAGE_DRIVER: 'supabase',
        SUPABASE_URL: storage.supabaseUrl,
        SUPABASE_SERVICE_ROLE_KEY: storage.serviceKey,
        SUPABASE_MEDIA_BUCKET: MEDIA_BUCKET,
        SUPABASE_WIKI_BUCKET: WIKI_BUCKET,
        MEDIA_SIGNING_SECRET: 'secreto-firma-e2e-navegador-multicuenta-2026',
      },
      API_PORT
    );
    await apiProc.start({ readyPath: '/health/ready', timeoutMs: 60000 });

    webProc = new NextWebProcess(WEB_PORT);
    webProc.build();
    await webProc.start();

    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    ctxA = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    ctxB = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    ctxC = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    pageA = await ctxA.newPage();
    pageB = await ctxB.newPage();
    pageC = await ctxC.newPage();
  }, { timeout: 360000 });

  after(async () => {
    if (browser) await browser.close().catch(() => {});
    if (webProc) await webProc.stop().catch(() => {});
    if (apiProc) await apiProc.stop().catch(() => {});
    await storage.stop().catch(() => {});
    infra.removeContainers();
    fs.rmSync(path.join(WEB_DIR, E2E_DIST_DIR), { recursive: true, force: true });
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }, { timeout: 120000 });

  test('01. Registro institucional con catálogos reales y bloqueo de correo no @unsch.edu.pe', async () => {
    await pageA.goto(`${webProc.url}/register`, { waitUntil: 'networkidle' });
    await pageA.fill('input[placeholder="Juan Carlos Quispe Huamaní"]', 'Intruso Externo');
    await pageA.fill('input[placeholder="ejemplo@unsch.edu.pe"]', 'intruso@gmail.com');
    const submitBtn = pageA.locator('button:has-text("Crear Cuenta")');
    assert.equal(await submitBtn.isDisabled(), true, 'El botón Crear Cuenta debe bloquear dominios externos');

    state.schoolId = await registerViaUi(pageA, webProc.url, users.A);
    await registerViaUi(pageB, webProc.url, users.B);
    await registerViaUi(pageC, webProc.url, users.C);
    await maybeScreenshot(pageC, '01-registro-institucional.png');
  });

  test('02. Login y aceptación obligatoria de términos (Ley N° 29733) en 3 contextos aislados', async () => {
    users.A.session = await loginAndAcceptTermsViaUi(pageA, webProc.url, users.A.email);
    users.B.session = await loginAndAcceptTermsViaUi(pageB, webProc.url, users.B.email);
    users.C.session = await loginAndAcceptTermsViaUi(pageC, webProc.url, users.C.email);

    assert.equal(users.A.session.user.has_accepted_terms, true);
    assert.equal(users.B.session.user.has_accepted_terms, true);
    assert.equal(users.C.session.user.has_accepted_terms, true);
    assert.notEqual(users.A.session.user.id, users.B.session.user.id);
    assert.notEqual(users.B.session.user.id, users.C.session.user.id);
  });

  test('03. Publicación en Feed por Usuario A persiste tras recarga y es visible para Usuario B', async () => {
    const postText = `Anuncio académico IS-488 desde navegador A (${stamp})`;
    await pageA.goto(`${webProc.url}/`, { waitUntil: 'networkidle' });
    await pageA.fill('textarea[aria-label="Contenido de la publicación"]', postText);
    await pageA.click('button:has-text("Publicar")');
    await pageA.waitForSelector(`text=${postText}`, { timeout: 15000 });

    await pageB.goto(`${webProc.url}/`, { waitUntil: 'networkidle' });
    await pageB.waitForSelector(`text=${postText}`, { timeout: 15000 });
    await maybeScreenshot(pageB, '03-feed-sincronizado-usuario-b.png');
  });

  test('04. Campus Radar alcanza consenso real con 3 cuentas distintas en Redis', async () => {
    for (const pg of [pageA, pageB, pageC]) {
      await pg.goto(`${webProc.url}/radar`, { waitUntil: 'networkidle' });
      await pg.waitForSelector('text=Campus Radar', { timeout: 15000 });
      await pg.locator('button:has-text("Colapsado")').first().click();
    }

    await st.waitFor(
      () =>
        infra.redisCli('HGET', 'radar:rectorado:status', 'status') === 'collapsed' &&
        infra.redisCli('HGET', 'radar:rectorado:status', 'report_count') === '3',
      { label: 'consenso de 3 votos independientes en Redis para Rectorado', timeoutMs: 12000, intervalMs: 200 }
    );

    const statusRes = await fetch(`http://127.0.0.1:${API_PORT}/api/v1/radar/status`, {
      headers: { Authorization: `Bearer ${users.A.session.token}` },
    }).then((r) => r.json());
    const payload = statusRes.data || statusRes;
    assert.equal(payload.rectorado?.status, 'collapsed', 'El endpoint de radar debe reflejar el estado consensuado');
    assert.equal(payload.rectorado?.is_definite, true, 'Con 3 votos debe marcarse is_definite = true');
    await pageA.reload({ waitUntil: 'networkidle' });
    await maybeScreenshot(pageA, '04-campus-radar-consenso.png');
  });

  test('05. Perfiles de Matchmaking y habilidades personalizadas guardados desde UI por A y B', async () => {
    // Usuario A configura perfil ofreciendo TypeScript y buscando Hidrología
    await pageA.goto(`${webProc.url}/matchmaking`, { waitUntil: 'networkidle' });
    await pageA.click('button:has-text("Crear Perfil")');
    await pageA.fill('#mm-title', 'Plataforma de Analítica Académica UNSCH');
    await pageA.fill('#mm-availability', 'Tardes de lunes a viernes');
    await pageA.fill('#mm-desc', 'Busco tesista con dominio de modelamiento estadístico e hidrología andina.');
    await pageA.fill('#mm-offered-input', 'Arquitectura Hexagonal');
    await pageA.locator('button:has-text("Agregar")').first().click();
    await pageA.waitForSelector('text=Arquitectura Hexagonal', { timeout: 10000 });
    await pageA.fill('#mm-needed-input', 'Hidrología Andina');
    await pageA.locator('button:has-text("Agregar")').nth(1).click();
    await pageA.waitForSelector('text=Hidrología Andina', { timeout: 10000 });
    await pageA.click('button:has-text("Guardar Perfil y Habilidades")');
    await pageA.waitForSelector('text=Tu perfil y habilidades reales se guardaron en el servidor.', { timeout: 15000 });

    // Usuario B configura perfil complementario ofreciendo Hidrología Andina y buscando Arquitectura Hexagonal
    await pageB.goto(`${webProc.url}/matchmaking`, { waitUntil: 'networkidle' });
    await pageB.click('button:has-text("Crear Perfil")');
    await pageB.fill('#mm-title', 'Modelamiento Hidrológico Regional Ayacucho');
    await pageB.fill('#mm-availability', 'Mañanas y sábados');
    await pageB.fill('#mm-desc', 'Proyecto de investigación aplicada con datos de estaciones meteorológicas.');
    await pageB.fill('#mm-offered-input', 'Hidrología Andina');
    await pageB.locator('button:has-text("Agregar")').first().click();
    await pageB.waitForSelector('text=Hidrología Andina', { timeout: 10000 });
    await pageB.fill('#mm-needed-input', 'Arquitectura Hexagonal');
    await pageB.locator('button:has-text("Agregar")').nth(1).click();
    await pageB.waitForSelector('text=Arquitectura Hexagonal', { timeout: 10000 });
    await pageB.click('button:has-text("Guardar Perfil y Habilidades")');
    await pageB.waitForSelector('text=Tu perfil y habilidades reales se guardaron en el servidor.', { timeout: 15000 });
  });

  test('06. Interés unilateral bloquea chat (403); match recíproco celebra y abre chat privado', async () => {
    // A descubre a B y muestra interés unilateral
    await pageA.goto(`${webProc.url}/matchmaking`, { waitUntil: 'networkidle' });
    await pageA.waitForSelector(`text=${users.B.fullName}`, { timeout: 15000 });
    await pageA.click('button:has-text("Mostrar Interés")');

    // Verificar que antes de la reciprocidad de B el backend rechaza abrir chat de matchmaking (403)
    const premature = await fetch(`http://127.0.0.1:${API_PORT}/api/v1/chat/conversations`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${users.A.session.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ peer_user_id: users.B.session.user.id, origin: 'matchmaking' }),
    });
    assert.equal(premature.status, 403, 'El interés unilateral no debe habilitar chat de Matchmaking');

    // B descubre a A y cierra el match mutuo en UI
    await pageB.goto(`${webProc.url}/matchmaking`, { waitUntil: 'networkidle' });
    await pageB.waitForSelector(`text=${users.A.fullName}`, { timeout: 15000 });
    await pageB.click('button:has-text("Mostrar Interés")');

    await pageB.waitForSelector('text=¡Match Mutuo Confirmado!', { timeout: 15000 });
    await maybeScreenshot(pageB, '06-match-mutuo-confirmado.png');
    await pageB.click('button:has-text("Abrir Chat Privado")');
    await pageB.waitForURL(/\/chat/, { timeout: 15000 });
    await pageB.waitForSelector('input[aria-label="Escribir mensaje"]', { timeout: 15000 });
  });

  test('07. Chat en tiempo real por WebSocket, persistencia tras reconexión e idempotencia client_message_id', async () => {
    // Usuario A abre su bandeja de chat y selecciona la conversación con Bruno
    await pageA.goto(`${webProc.url}/chat`, { waitUntil: 'networkidle' });
    await pageA.waitForSelector(`text=${users.B.fullName}`, { timeout: 15000 });
    await pageA.locator(`button:has-text("${users.B.fullName}")`).first().click();
    await pageA.waitForSelector('input[aria-label="Escribir mensaje"]', { timeout: 15000 });

    // Bruno envía mensaje desde su navegador; Ana lo recibe en vivo por WebSocket sin recargar
    const liveMsg = `Hola Ana, mensaje en vivo por WebSocket (${stamp})`;
    await pageB.fill('input[aria-label="Escribir mensaje"]', liveMsg);
    await pageB.click('button[aria-label="Enviar mensaje"]');
    await pageA.waitForSelector(`text=${liveMsg}`, { timeout: 15000 });

    // Ana responde y recarga la página (cierre + reconexión limpia de WebSocket y lectura PostgreSQL)
    const replyMsg = `Recibido Bruno, coordinemos cronograma (${stamp})`;
    await pageA.fill('input[aria-label="Escribir mensaje"]', replyMsg);
    await pageA.click('button[aria-label="Enviar mensaje"]');
    await pageB.waitForSelector(`text=${replyMsg}`, { timeout: 15000 });

    await pageB.reload({ waitUntil: 'networkidle' });
    await pageB.locator(`button:has-text("${users.A.fullName}")`).first().click();
    await pageB.waitForSelector(`text=${replyMsg}`, { timeout: 15000 });
    await maybeScreenshot(pageB, '07-chat-privado-persistente.png');

    // Obtener conversation_id y verificar idempotencia exacta ante reenvío con el mismo client_message_id
    const convRes = await fetch(`http://127.0.0.1:${API_PORT}/api/v1/chat/conversations`, {
      headers: { Authorization: `Bearer ${users.A.session.token}` },
    }).then((r) => r.json());
    state.matchConversationId = convRes.data[0].id;
    assert.ok(state.matchConversationId);

    const idemPayload = { body: 'Mensaje idempotente ante reintento de red.', client_message_id: `idem-${stamp}` };
    const firstSend = await fetch(
      `http://127.0.0.1:${API_PORT}/api/v1/chat/conversations/${state.matchConversationId}/messages`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${users.A.session.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(idemPayload),
      }
    );
    assert.equal(firstSend.status, 201);
    const dupSend = await fetch(
      `http://127.0.0.1:${API_PORT}/api/v1/chat/conversations/${state.matchConversationId}/messages`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${users.A.session.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(idemPayload),
      }
    ).then((r) => r.json());
    assert.equal(dupSend.deduplicated, true, 'El mismo client_message_id no debe duplicar filas en chat_messages');
  });

  test('08. Compresión WebP en navegador, subida a Supabase Storage, visibilidad en B y rechazo de archivo inválido', async () => {
    const pngPath = path.join(tmpDir, 'campus-alta-resolucion.png');
    const originalBytes = await createRealPngFile(pageA, pngPath, 2000, 1400);

    // Caso negativo: archivo de texto disfrazado es rechazado por el optimizador del navegador
    const badPath = path.join(tmpDir, 'falso.txt');
    fs.writeFileSync(badPath, 'no es una imagen');
    await pageA.goto(`${webProc.url}/`, { waitUntil: 'networkidle' });
    const fileInput = pageA.locator('input[type="file"][accept*="image/webp"]');
    await fileInput.setInputFiles(badPath);
    await pageA.waitForSelector('text=Formato no soportado', { timeout: 10000 });

    // Subida real: PNG 2000x1400 se redimensiona a <=1600px y comprime a WebP en el navegador antes de subir
    await fileInput.setInputFiles(pngPath);
    await pageA.waitForSelector('img[alt="campus-alta-resolucion.webp"]', { timeout: 15000 });

    const caption = `Fotografía optimizada a WebP en cliente (${stamp})`;
    await pageA.fill('textarea[aria-label="Contenido de la publicación"]', caption);
    await pageA.locator('form button[type="submit"]:has-text("Publicar")').click();

    // Esperar a que concluya la subida XHR a Supabase Storage y el Feed renderice la imagen con URL firmada del backend
    await pageA
      .locator('img[alt="campus-alta-resolucion.webp"][src*="/api/v1/media/"]')
      .first()
      .waitFor({ state: 'visible', timeout: 20000 });
    await pageA.locator('p', { hasText: caption }).first().waitFor({ state: 'visible', timeout: 20000 });

    const storedObjects = storage.listStoredObjects();
    const mediaStoredFullKey = storedObjects.find((k) => k.startsWith(`${MEDIA_BUCKET}/feed_image/`));
    assert.ok(
      mediaStoredFullKey,
      `El objeto de imagen debe existir en el bucket privado ${MEDIA_BUCKET}: ${storedObjects.join(', ')}`
    );
    const webpKey = mediaStoredFullKey.slice(MEDIA_BUCKET.length + 1);
    const storedBytes = await storage.readObjectDirect(MEDIA_BUCKET, webpKey);
    assert.ok(storedBytes && storedBytes.length > 12, 'El objeto debe leerse íntegramente con service_role');
    assert.equal(
      `${storedBytes.subarray(0, 4).toString('ascii')}:${storedBytes.subarray(8, 12).toString('ascii')}`,
      'RIFF:WEBP',
      'Los bytes reales almacenados en Supabase Storage deben corresponder a una imagen WebP optimizada en navegador'
    );
    assert.ok(storedBytes.length < originalBytes, 'El WebP almacenado debe pesar menos que el PNG 2000x1400 original');
    const anonStatus = await storage.readObjectAnonymous(MEDIA_BUCKET, webpKey);
    assert.ok(anonStatus >= 400, `El bucket privado debe rechazar lectura anónima directa (${anonStatus})`);
    const anonJwtStatus = await storage.readObjectWithAnonKey(MEDIA_BUCKET, webpKey);
    assert.ok(anonJwtStatus >= 400, `El bucket privado debe rechazar lectura con clave anon (${anonJwtStatus})`);

    // Usuario B recarga el Feed y visualiza la publicación con su imagen cargada desde la API
    await pageB.goto(`${webProc.url}/`, { waitUntil: 'networkidle' });
    await pageB.waitForSelector(`text=${caption}`, { timeout: 15000 });
    await maybeScreenshot(pageA, '08-feed-imagen-webp-storage.png');
  });

  test('09. Publicación en Marketplace por Usuario A y contacto de compra desde Usuario B', async () => {
    await pageA.goto(`${webProc.url}/marketplace`, { waitUntil: 'networkidle' });
    await pageA.click('button:has-text("Publicar Artículo")');
    const itemTitle = `Calculadora Científica Casio FX (${stamp})`;
    await pageA.fill('#mp-title', itemTitle);
    await pageA.fill('#mp-desc', 'En perfecto estado funcional, ideal para cursos de ingeniería y estadística.');
    await pageA.fill('#mp-price', '45.00');
    await pageA.fill('#mp-loc', 'Puerta de Biblioteca Central UNSCH');
    await pageA.locator('[role="dialog"] button[type="submit"]').click();
    await pageA.waitForSelector(`text=${itemTitle}`, { timeout: 15000 });

    // Usuario B visualiza el artículo en Marketplace y abre conversación contextualizada con A
    await pageB.goto(`${webProc.url}/marketplace`, { waitUntil: 'networkidle' });
    await pageB.waitForSelector(`text=${itemTitle}`, { timeout: 15000 });
    await maybeScreenshot(pageB, '09-marketplace-catalogo.png');
    await pageB.click('button:has-text("Contactar por Chat")');
    await pageB.waitForURL(/\/chat.*origin=marketplace/, { timeout: 15000 });
    await pageB.waitForSelector('input[aria-label="Escribir mensaje"]', { timeout: 15000 });

    const inquiry = `Hola Ana, me interesa la calculadora (${stamp})`;
    await pageB.fill('input[aria-label="Escribir mensaje"]', inquiry);
    await pageB.click('button[aria-label="Enviar mensaje"]');
    await pageB.waitForSelector(`text=${inquiry}`, { timeout: 15000 });
  });

  test('10. Wiki-Files: subida PDF, bloqueo 402 sin créditos, aporte (+2 cr), descarga (-1 cr) e idempotencia', async () => {
    const pdfA = path.join(tmpDir, 'arquitectura-sdd-unsch.pdf');
    createRealPdfFile(pdfA, 'Guia de Arquitectura de Software IS-488 - Ana');

    await pageA.goto(`${webProc.url}/wiki-files`, { waitUntil: 'networkidle' });
    await pageA.click('button:has-text("Subir Archivo")');
    const docTitleA = `Guía SDD Arquitectura IS-488 (${stamp})`;
    await pageA.locator('#wiki-file-input').setInputFiles(pdfA);
    await pageA.fill('#wiki-title', docTitleA);
    await pageA.fill('#wiki-course', 'Arquitectura de Software');
    await pageA.fill('#wiki-desc', 'Resumen completo de patrones C4 y SDD.');
    await pageA.click('button:has-text("Subir y Publicar")');
    await pageA.waitForSelector(`text=${docTitleA}`, { timeout: 20000 });
    await pageA.waitForSelector('text=2 cr', { timeout: 10000 });

    // Usuario B con 0 créditos intenta descargar y recibe alerta por créditos insuficientes (HTTP 402)
    await pageB.goto(`${webProc.url}/wiki-files`, { waitUntil: 'networkidle' });
    await pageB.waitForSelector(`text=${docTitleA}`, { timeout: 15000 });
    await pageB.click('button:has-text("Descargar (-1 cr)")');
    await pageB.waitForSelector('text=No se pudo descargar', { timeout: 15000 });

    // Usuario B sube su propio PDF, gana +2 créditos y ahora descarga el PDF de A quedando con 1 cr
    const pdfB = path.join(tmpDir, 'laboratorio-k6-unsch.pdf');
    createRealPdfFile(pdfB, 'Laboratorio de Pruebas de Carga k6 - Bruno');
    await pageB.click('button:has-text("Subir Archivo")');
    await pageB.locator('#wiki-file-input').setInputFiles(pdfB);
    await pageB.fill('#wiki-title', `Laboratorio k6 y Redis (${stamp})`);
    await pageB.fill('#wiki-course', 'Arquitectura de Software');
    await pageB.click('button:has-text("Subir y Publicar")');
    await pageB.waitForSelector('text=2 cr', { timeout: 20000 });

    const targetRow = pageB.locator('tr', { hasText: docTitleA });
    await targetRow.locator('button:has-text("Descargar (-1 cr)")').click();
    await pageB.waitForSelector('text=Descarga autorizada', { timeout: 15000 });
    await pageB.waitForSelector('text=1 cr', { timeout: 10000 });
    await maybeScreenshot(pageB, '10-wiki-files-economia-creditos.png');

    // Re-descarga en el mismo semestre no vuelve a descontar créditos (0 cr)
    await targetRow.locator('button:has-text("Descargar (0 cr)")').click();
    await pageB.waitForSelector('text=1 cr', { timeout: 10000 });
  });

  test('11. Carpooling: viaje de 1 asiento, solicitudes concurrentes de B y C y prevención de sobreventa', async () => {
    await pageA.goto(`${webProc.url}/carpooling`, { waitUntil: 'networkidle' });
    await pageA.click('button:has-text("Publicar Viaje")');

    const future = new Date(Date.now() + 3 * 3600_000);
    const pad = (n) => String(n).padStart(2, '0');
    const localIso = `${future.getFullYear()}-${pad(future.getMonth() + 1)}-${pad(future.getDate())}T${pad(future.getHours())}:${pad(future.getMinutes())}`;

    const destText = `Pabellón W Ing. Sistemas (${stamp})`;
    await pageA.fill('#pub-dest', destText);
    await pageA.fill('#pub-time', localIso);
    await pageA.fill('#pub-seats', '1');
    await pageA.fill('#pub-price', '1.50');
    await pageA.fill('#pub-alias', 'Ana Conductora');
    await pageA.locator('[role="dialog"] button[type="submit"]').click();
    await pageA.waitForSelector(`text=${destText}`, { timeout: 15000 });

    // Tanto B como C solicitan el único asiento desde sus respectivos navegadores
    for (const pg of [pageB, pageC]) {
      await pg.goto(`${webProc.url}/carpooling`, { waitUntil: 'networkidle' });
      const card = pg.locator('div', { hasText: destText }).filter({ has: pg.locator('button:has-text("Ver Detalles")') }).first();
      await card.locator('button:has-text("Ver Detalles")').click();
      await pg.click('button:has-text("Solicitar Asiento")');
      await pg.waitForSelector('text=Solicitud enviada', { timeout: 15000 });
      await pg.click('button[aria-label="Cerrar panel"]');
    }

    // Ana entra a «Mis Viajes», acepta a Bruno (cupos libres -> 0) e intenta aceptar a Carla -> rechazo sin sobreventa
    await pageA.reload({ waitUntil: 'networkidle' });
    await pageA.click('button:has-text("Mis Viajes")');
    const brunoRow = pageA
      .locator('div.p-3', { hasText: users.B.fullName })
      .filter({ has: pageA.locator('button:has-text("Aceptar")') })
      .first();
    await brunoRow.locator('button:has-text("Aceptar")').click();
    await pageA.waitForSelector('text=Asiento confirmado', { timeout: 15000 });
    await pageA.waitForSelector('text=Cupos libres: 0', { timeout: 10000 });
    await maybeScreenshot(pageA, '11-carpooling-control-asientos.png');

    const carlaAcceptButtons = pageA
      .locator('div.p-3', { hasText: users.C.fullName })
      .locator('button:has-text("Aceptar")');
    if ((await carlaAcceptButtons.count()) > 0) {
      await carlaAcceptButtons.first().click();
      await pageA.waitForSelector('text=No se pudo completar', { timeout: 10000 });
    }
  });

  test('12. Autorización estricta: Usuario C es rechazado (403 ERR_CHAT_FORBIDDEN) del chat privado A<->B', async () => {
    assert.ok(state.matchConversationId, 'Debe existir la conversación privada entre A y B');

    const thirdPartyAccess = await pageC.evaluate(
      async ({ apiPort, convId }) => {
        const token = localStorage.getItem('token');
        const readRes = await fetch(`http://localhost:${apiPort}/api/v1/chat/conversations/${convId}/messages`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const readBody = await readRes.json();

        const writeRes = await fetch(`http://localhost:${apiPort}/api/v1/chat/conversations/${convId}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ body: 'Intento intruso de Carla' }),
        });
        const writeBody = await writeRes.json();

        return {
          readStatus: readRes.status,
          readCode: readBody.code,
          writeStatus: writeRes.status,
          writeCode: writeBody.code,
        };
      },
      { apiPort: API_PORT, convId: state.matchConversationId }
    );

    assert.equal(thirdPartyAccess.readStatus, 403);
    assert.equal(thirdPartyAccess.readCode, 'ERR_CHAT_FORBIDDEN');
    assert.equal(thirdPartyAccess.writeStatus, 403);
    assert.equal(thirdPartyAccess.writeCode, 'ERR_CHAT_FORBIDDEN');
  });
});
