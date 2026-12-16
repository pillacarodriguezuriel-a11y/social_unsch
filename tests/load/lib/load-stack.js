'use strict';
/**
 * Banco de pruebas de carga aislado para SOCIAL-UNSCH.
 *
 * Levanta una pila completa y desechable en la máquina local — PostgreSQL y Redis en contenedores
 * propios, más `apps/api` compilada en un proceso separado — siembra datos de volumen controlado y
 * expone muestreo de recursos. Nada de esto toca el entorno de desarrollo ni, por supuesto,
 * producción: los puertos y nombres de contenedor son exclusivos de este banco y toda URL se
 * valida como local antes de usarse.
 *
 * Reutiliza deliberadamente `scripts/lib/radar-stack.js` (infraestructura, proceso de aplicación y
 * telemetría en proceso) para no mantener dos implementaciones del mismo arranque.
 */

const path = require('path');
const { Client } = require('pg');
const st = require('../../../scripts/lib/radar-stack');

const ROOT = st.ROOT;
const API_DIR = path.join(ROOT, 'apps', 'api');
const TELEMETRY_PRELOAD = path.join(ROOT, 'scripts', 'lib', 'bench-telemetry.js');

/** Puertos propios del banco de carga, distintos de los de test:real, e2e, navegador y bench. */
const LOAD_PORTS = { pg: 55462, redis: 56409, api: 3610 };

const PASSWORD = 'CargaUnsch#2026';

const FORBIDDEN_HOST_PATTERN =
  /socialunsch\.me|onrender\.com|supabase\.co|supabase\.com|upstash\.io|vercel\.app/i;

function assertIsolatedTargetUrl(rawUrl, label = 'URL') {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`SEGURIDAD: ${label} inválida para pruebas de carga (${rawUrl}).`);
  }
  if (!['127.0.0.1', 'localhost'].includes(parsed.hostname) || FORBIDDEN_HOST_PATTERN.test(rawUrl)) {
    throw new Error(
      `SEGURIDAD: Prohibido ejecutar pruebas de carga contra un destino no local o de producción (${parsed.hostname}).`
    );
  }
}

function assertLocalPort(port) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error(`Puerto de banco de carga inválido: ${port}`);
  }
}

class LoadEnvironment {
  /**
   * @param {object} options
   * @param {boolean} [options.cacheEnabled] Valor de CACHE_ENABLED para la API.
   * @param {number}  [options.catalogCacheTtlSeconds] TTL de la caché de catálogos.
   * @param {number}  [options.dbPoolMax] Tamaño del pool de PostgreSQL de la API.
   * @param {number}  [options.apiPort] Puerto de la API (único por ejecución).
   */
  constructor(options = {}) {
    this.options = {
      cacheEnabled: true,
      catalogCacheTtlSeconds: 300,
      dbPoolMax: 15,
      apiPort: LOAD_PORTS.api,
      ...options,
    };
    assertLocalPort(this.options.apiPort);
    this.infra = new st.Infra({
      prefix: 'social_unsch_load',
      pgPort: LOAD_PORTS.pg,
      redisPort: LOAD_PORTS.redis,
      pgImage: 'postgres:15-alpine',
      redisImage: 'redis:7-alpine',
    });
    this.keys = st.generateKeys();
    this.api = null;
  }

  get baseUrl() {
    return `http://127.0.0.1:${this.options.apiPort}`;
  }

  async startInfra() {
    await this.infra.start();
    this.infra.migrate();
  }

  /** Arranca apps/api compilada con la telemetría en proceso del repositorio activada. */
  async startApi(overrides = {}) {
    const env = {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      NODE_ENV: 'production',
      PORT: String(this.options.apiPort),
      DATABASE_URL: this.infra.databaseUrl,
      REDIS_URL: this.infra.redisUrl,
      JWT_PRIVATE_KEY: this.keys.privateKey,
      JWT_PUBLIC_KEY: this.keys.publicKey,
      ALLOWED_ORIGINS: 'http://localhost:3001',
      RADAR_MODE: 'local',
      FEED_MODE: 'local',
      TRUST_PROXY: 'false',
      // El limitador de tasa está pensado contra abuso desde una IP; en un banco de carga todas
      // las peticiones llegan de 127.0.0.1 y lo activarían de inmediato, midiendo el limitador en
      // lugar del sistema. Se desactiva solo aquí y se deja constancia en el informe.
      RATE_LIMIT_ENABLED: 'false',
      CACHE_ENABLED: this.options.cacheEnabled ? 'true' : 'false',
      CATALOG_CACHE_TTL_SECONDS: String(this.options.catalogCacheTtlSeconds),
      DB_POOL_MAX: String(this.options.dbPoolMax),
      ...overrides,
    };
    st.assertLocalUrl(this.infra.databaseUrl);
    st.assertLocalUrl(this.infra.redisUrl);
    assertIsolatedTargetUrl(this.infra.databaseUrl, 'DATABASE_URL');
    assertIsolatedTargetUrl(this.infra.redisUrl, 'REDIS_URL');
    assertIsolatedTargetUrl(this.baseUrl, 'BASE_URL');

    this.api = new st.AppProcess(
      `api-load-${this.options.cacheEnabled ? 'cache' : 'nocache'}`,
      API_DIR,
      path.join(API_DIR, 'dist', 'server.js'),
      env,
      this.options.apiPort
    );
    this.api.preload = TELEMETRY_PRELOAD;
    const startupMs = await this.api.start({ readyPath: '/health/ready', timeoutMs: 60000 });
    return startupMs;
  }

  async stopApi() {
    if (this.api) {
      await this.api.stop();
      this.api = null;
    }
  }

  async stop() {
    await this.stopApi();
    this.infra.removeContainers();
  }

  /** Cliente PostgreSQL directo del banco (para sembrar y para EXPLAIN); no es el pool de la API. */
  async withDb(fn) {
    st.assertLocalUrl(this.infra.databaseUrl);
    const client = new Client({ connectionString: this.infra.databaseUrl });
    await client.connect();
    try {
      return await fn(client);
    } finally {
      await client.end().catch(() => {});
    }
  }

  /** Conexiones abiertas contra la base del banco, leídas de pg_stat_activity. */
  async connectionStats() {
    return this.withDb(async (client) => {
      const res = await client.query(
        `SELECT state, count(*)::int AS n
           FROM pg_stat_activity
          WHERE datname = current_database() AND pid <> pg_backend_pid()
          GROUP BY state`
      );
      const byState = Object.fromEntries(res.rows.map((r) => [r.state || 'desconocido', r.n]));
      return { total: res.rows.reduce((a, r) => a + r.n, 0), byState };
    });
  }

  /** Uso de CPU y memoria de los contenedores de datos (docker stats, una sola muestra). */
  containerStats() {
    return this.infra.containerStats();
  }

  /** Telemetría en proceso de la API (CPU, RSS, retraso del bucle de eventos) por segundo. */
  telemetry() {
    return this.api ? this.api.telemetry.slice() : [];
  }

  logs(n = 40) {
    return this.api ? this.api.logs.slice(-n) : [];
  }
}

const LETRAS = ['Cero', 'Uno', 'Dos', 'Tres', 'Cuatro', 'Cinco', 'Seis', 'Siete', 'Ocho', 'Nueve'];

/** Convierte un índice en letras para cumplir el validador de nombre (solo letras y espacios). */
function numeroEnLetras(n) {
  return String(n)
    .split('')
    .map((d) => LETRAS[Number(d)])
    .join(' ');
}

/** Registra `count` cuentas institucionales reales por HTTP y devuelve sus tokens aceptados. */
async function seedAccounts(baseUrl, count, { schoolId, prefix = 'carga' } = {}) {
  const accounts = [];
  for (let i = 0; i < count; i += 1) {
    const email = `${prefix}.${Date.now().toString(36)}.${i}@unsch.edu.pe`;
    const register = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        // El validador solo admite letras y espacios: los índices se escriben en letras.
        full_name: `Usuario Carga ${numeroEnLetras(i)}`,
        email,
        password: PASSWORD,
        role: 'student',
        professional_school_id: schoolId,
        current_academic_cycle: ((i % 10) + 1),
      }),
    });
    if (register.status !== 201) {
      throw new Error(`Registro ${i} devolvió ${register.status}: ${await register.text()}`);
    }
    const login = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: PASSWORD }),
    });
    if (login.status !== 200) throw new Error(`Login ${i} devolvió ${login.status}`);
    const loginBody = await login.json();
    let token = loginBody.access_token;
    const userId = loginBody.user?.id;
    if (!token) throw new Error(`Login ${i} no devolvió access_token`);

    const accept = await fetch(`${baseUrl}/api/v1/users/accept-terms`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    });
    if (accept.status === 200) {
      const acceptBody = await accept.json().catch(() => ({}));
      token = acceptBody.access_token || token;
    } else {
      throw new Error(`Aceptación de términos ${i} devolvió ${accept.status}`);
    }
    accounts.push({ email, token, userId });
  }
  return accounts;
}

/**
 * Siembra `total` publicaciones por SQL directo, repartidas entre los autores indicados.
 *
 * Se usa SQL y no HTTP a propósito: aquí interesa fijar el **volumen** de datos para medir cómo se
 * comportan las consultas al crecer la tabla, no medir la ruta de escritura (eso lo hace k6).
 */
async function seedFeedPosts(env, { total, authorIds, schoolId, facultyId, spreadDays = 180 }) {
  if (authorIds.length === 0) throw new Error('Se requiere al menos un autor para sembrar el feed');
  return env.withDb(async (client) => {
    await client.query('SET synchronous_commit = off');
    const batch = 1000;
    let inserted = 0;
    while (inserted < total) {
      const n = Math.min(batch, total - inserted);
      await client.query(
        `INSERT INTO feed_posts (user_id, faculty_id, professional_school_id, content, is_visible, created_at)
         SELECT $1::uuid, $2::int, $3::int,
                'Publicacion sintetica de volumen numero ' || g::text ||
                ' para medir el comportamiento del feed al crecer la tabla en el banco de carga local.',
                true,
                -- Se multiplica por un INTERVAL en lugar de concatenar texto: con 150 000 filas
                -- random() produce a veces valores como 8.17e-05, y PostgreSQL rechaza
                -- esa notación científica al convertirla a interval.
                NOW() - (random() * $5::int) * INTERVAL '1 day'
           FROM generate_series(1, $4::int) g`,
        [authorIds[inserted % authorIds.length], facultyId, schoolId, n, spreadDays]
      );
      inserted += n;
    }
    await client.query('ANALYZE feed_posts');
    const count = await client.query('SELECT count(*)::int AS n FROM feed_posts');
    return count.rows[0].n;
  });
}

module.exports = {
  LoadEnvironment,
  LOAD_PORTS,
  PASSWORD,
  assertIsolatedTargetUrl,
  seedAccounts,
  seedFeedPosts,
  ROOT,
};
