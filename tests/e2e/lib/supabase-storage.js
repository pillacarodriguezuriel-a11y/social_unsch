'use strict';
/**
 * Supabase Storage real y desechable para pruebas de extremo a extremo.
 *
 * Levanta el servidor oficial `supabase/storage-api` contra un PostgreSQL propio y lo expone a
 * través de una pasarela local que añade el prefijo `/storage/v1`, que es exactamente lo que hace
 * Kong delante del servicio en el Supabase alojado. Así, `SupabaseStorageProvider` —el mismo código
 * que corre en producción— habla HTTP real contra un servidor real: se ejercitan la autenticación
 * con la clave de servicio, la privacidad del bucket, las URL firmadas y los 404, en lugar del
 * proveedor en memoria.
 *
 * Límite honesto de este montaje: es `storage-api` autoalojado, no el proyecto alojado de Supabase.
 * No cubre las políticas RLS que se configuren en el panel de ese proyecto ni sus cuotas.
 */

const http = require('http');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const jwt = require('jsonwebtoken');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function docker(args) {
  return execFileSync('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
}

function dockerQuiet(args) {
  try {
    return docker(args);
  } catch {
    return null;
  }
}

async function waitFor(check, { timeoutMs = 90000, intervalMs = 500, label = 'condición' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    try {
      if (await check()) return;
    } catch (e) {
      last = e;
    }
    await sleep(intervalMs);
  }
  throw new Error(`Tiempo agotado esperando ${label}${last ? `: ${last.message}` : ''}`);
}

/** Roles que el esquema `storage` espera encontrar; en Supabase alojado los crea la plataforma. */
const ROLES_SQL = `
CREATE ROLE anon NOLOGIN NOINHERIT;
CREATE ROLE authenticated NOLOGIN NOINHERIT;
CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS;
CREATE ROLE authenticator NOINHERIT LOGIN PASSWORD 'storage';
GRANT anon, authenticated, service_role TO authenticator;
CREATE ROLE supabase_storage_admin LOGIN CREATEROLE CREATEDB PASSWORD 'storage';
GRANT anon, authenticated, service_role TO supabase_storage_admin;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
`;

const GRANTS_SQL = `
GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA storage TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA storage TO service_role;
GRANT ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA storage TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA storage GRANT ALL ON TABLES TO service_role;
`;

class SupabaseStorageStack {
  constructor(options = {}) {
    this.prefix = options.prefix || 'social_unsch_storage';
    this.pgPort = options.pgPort || 55492;
    this.storagePort = options.storagePort || 5190;
    this.gatewayPort = options.gatewayPort || 5191;
    this.buckets = options.buckets || ['social-unsch-media', 'social-unsch-wiki'];
    this.jwtSecret = options.jwtSecret || crypto.randomBytes(32).toString('hex');
    this.pgName = `${this.prefix}_pg`;
    this.apiName = `${this.prefix}_api`;
    this.netName = `${this.prefix}_net`;
    this.gateway = null;
    this.serviceKey = jwt.sign({ role: 'service_role', iss: 'supabase' }, this.jwtSecret, { expiresIn: '1h' });
    this.anonKey = jwt.sign({ role: 'anon', iss: 'supabase' }, this.jwtSecret, { expiresIn: '1h' });
  }

  /** URL que recibe la aplicación: incluye la pasarela, no el puerto directo de storage-api. */
  get supabaseUrl() {
    return `http://127.0.0.1:${this.gatewayPort}`;
  }

  get directUrl() {
    return `http://127.0.0.1:${this.storagePort}`;
  }

  removeContainers() {
    dockerQuiet(['rm', '-f', this.pgName, this.apiName]);
    dockerQuiet(['network', 'rm', this.netName]);
  }

  async start() {
    this.removeContainers();
    docker(['network', 'create', this.netName]);
    docker(['run', '-d', '--name', this.pgName, '--network', this.netName, '-p', `127.0.0.1:${this.pgPort}:5432`,
      '-e', 'POSTGRES_DB=storage', '-e', 'POSTGRES_USER=postgres', '-e', 'POSTGRES_PASSWORD=storage',
      'postgres:15-alpine']);
    await waitFor(
      () => dockerQuiet(['exec', this.pgName, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'storage']) !== null,
      { label: 'PostgreSQL de Supabase Storage' }
    );
    docker(['exec', this.pgName, 'psql', '-U', 'postgres', '-d', 'storage', '-c', ROLES_SQL]);

    docker(['run', '-d', '--name', this.apiName,
      '--network', this.netName,
      '-p', `127.0.0.1:${this.storagePort}:5000`,
      '-e', `ANON_KEY=${this.anonKey}`,
      '-e', `SERVICE_KEY=${this.serviceKey}`,
      '-e', `AUTH_JWT_SECRET=${this.jwtSecret}`,
      '-e', `PGRST_JWT_SECRET=${this.jwtSecret}`,
      '-e', `DATABASE_URL=postgres://postgres:storage@${this.pgName}:5432/storage`,
      '-e', 'FILE_SIZE_LIMIT=52428800',
      '-e', 'STORAGE_BACKEND=file',
      '-e', 'FILE_STORAGE_BACKEND_PATH=/var/lib/storage',
      '-e', 'TENANT_ID=unsch',
      '-e', 'REGION=local',
      '-e', 'GLOBAL_S3_BUCKET=unsch-local',
      'supabase/storage-api:latest']);

    // Las migraciones del esquema `storage` corren al arrancar; después hay que otorgar permisos.
    await waitFor(async () => {
      const logs = dockerQuiet(['logs', this.apiName]) || '';
      if (logs.includes('Server not started with error')) {
        throw new Error(`storage-api no arrancó:\n${logs.split('\n').slice(-3).join('\n').slice(0, 800)}`);
      }
      return logs.includes('[Server] Started Successfully');
    }, { label: 'storage-api' });

    docker(['exec', this.pgName, 'psql', '-U', 'postgres', '-d', 'storage', '-c', GRANTS_SQL]);

    await this.startGateway();
    await this.createBuckets();
  }

  /**
   * Pasarela que traduce `/storage/v1/...` a `/...`, igual que Kong en Supabase alojado.
   * Existe para que la aplicación use su URL de producción sin cambiar una línea de código.
   */
  startGateway() {
    const target = this.directUrl;
    const server = http.createServer((req, res) => {
      const ruta = req.url.startsWith('/storage/v1') ? req.url.slice('/storage/v1'.length) || '/' : req.url;
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const cuerpo = Buffer.concat(chunks);
        const cabeceras = { ...req.headers };
        delete cabeceras.host;
        delete cabeceras['content-length'];
        if (cuerpo.length > 0) cabeceras['content-length'] = String(cuerpo.length);
        const upstream = http.request(
          `${target}${ruta}`,
          { method: req.method, headers: cabeceras },
          (up) => {
            res.writeHead(up.statusCode || 502, up.headers);
            up.pipe(res);
          }
        );
        upstream.on('error', (e) => {
          res.writeHead(502, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'pasarela', message: e.message }));
        });
        if (cuerpo.length > 0) upstream.write(cuerpo);
        upstream.end();
      });
    });
    this.gateway = server;
    return new Promise((resolve) => server.listen(this.gatewayPort, '127.0.0.1', resolve));
  }

  async createBuckets() {
    for (const bucket of this.buckets) {
      const res = await fetch(`${this.supabaseUrl}/storage/v1/bucket`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.serviceKey}`,
          apikey: this.serviceKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name: bucket, public: false }),
      });
      if (!res.ok) throw new Error(`No se pudo crear el bucket ${bucket}: ${res.status} ${await res.text()}`);
    }
  }

  /**
   * URL de un objeto construida igual que en SupabaseStorageProvider.getObject:
   * cada segmento se codifica por separado para no romper las barras de la clave.
   */
  objectUrl(bucket, objectKey) {
    const clave = String(objectKey).split('/').map(encodeURIComponent).join('/');
    return `${this.supabaseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${clave}`;
  }

  /** Lee un objeto directamente del servidor de almacenamiento, sin pasar por la API de SOCIAL-UNSCH. */
  async readObjectDirect(bucket, objectKey) {
    const res = await fetch(this.objectUrl(bucket, objectKey), {
      headers: { Authorization: `Bearer ${this.serviceKey}`, apikey: this.serviceKey },
    });
    if (!res.ok) {
      this.ultimoErrorLectura = `${res.status} ${(await res.text()).slice(0, 200)}`;
      if (res.status === 404 || res.status === 400) return null;
      throw new Error(`Lectura directa falló con ${this.ultimoErrorLectura}`);
    }
    return Buffer.from(await res.arrayBuffer());
  }

  /** Intenta leer el objeto sin credenciales: debe fallar porque el bucket es privado. */
  async readObjectAnonymous(bucket, objectKey) {
    const res = await fetch(this.objectUrl(bucket, objectKey));
    return res.status;
  }

  /**
   * Intenta leer el objeto con la clave anónima (rol `anon`, la que llevaría un navegador).
   * Debe fallar: el bucket es privado y ninguna política concede acceso a ese rol.
   */
  async readObjectWithAnonKey(bucket, objectKey) {
    const res = await fetch(this.objectUrl(bucket, objectKey), {
      headers: { Authorization: `Bearer ${this.anonKey}`, apikey: this.anonKey },
    });
    return res.status;
  }

  /** Objetos presentes en la base del almacenamiento (fuente de verdad del servidor). */
  listStoredObjects() {
    const out = dockerQuiet(['exec', this.pgName, 'psql', '-U', 'postgres', '-d', 'storage', '-tA', '-c',
      "SELECT b.name || '/' || o.name FROM storage.objects o JOIN storage.buckets b ON b.id = o.bucket_id ORDER BY 1"]);
    return out ? out.split('\n').map((s) => s.trim()).filter(Boolean) : [];
  }

  async stop() {
    if (this.gateway) {
      await new Promise((r) => this.gateway.close(() => r()));
      this.gateway = null;
    }
    this.removeContainers();
  }
}

module.exports = { SupabaseStorageStack };
