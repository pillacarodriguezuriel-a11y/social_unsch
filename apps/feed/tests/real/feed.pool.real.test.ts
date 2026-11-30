import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { Pool } from 'pg';
import { createFeedApp } from '../../src/app';
import { createFeedPool } from '../../src/config/database';
import { createFeedAuthGuard } from '../../src/middlewares/auth.middleware';

const PG_CONTAINER = 'social_unsch_feed_real_pg';
const PG_PORT = 55459;
const DATABASE_URL = `postgresql://feed_test:feed_test_pw@127.0.0.1:${PG_PORT}/social_unsch_feed_real`;

const docker = (args: string[]) =>
  execFileSync('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] })
    .toString()
    .trim();

const dockerQuiet = (args: string[]) => {
  try {
    return docker(args);
  } catch {
    return null;
  }
};

async function waitForPgReady(timeoutMs = 60000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = dockerQuiet([
      'exec',
      PG_CONTAINER,
      'pg_isready',
      '-h',
      '127.0.0.1',
      '-U',
      'feed_test',
      '-d',
      'social_unsch_feed_real',
    ]);
    if (ok !== null) {
      const probe = new Pool({ connectionString: DATABASE_URL, connectionTimeoutMillis: 1500 });
      try {
        await probe.query('SELECT 1');
        return;
      } catch {
        // esperar unos ms más mientras acepta TCP
      } finally {
        await probe.end().catch(() => {});
      }
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('PostgreSQL desechable para apps/feed no quedó listo a tiempo.');
}

describe('Real Feed Pool, Persistence & Failure Recovery (apps/feed)', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const userId = '55555555-5555-4555-8555-555555555555';
  const validToken = jwt.sign(
    { user_id: userId, role: 'student', has_accepted_terms: true },
    privateKey,
    { algorithm: 'RS256', expiresIn: '1h' }
  );

  let pool: Pool;
  let app: ReturnType<typeof createFeedApp>;

  beforeAll(async () => {
    dockerQuiet(['rm', '-f', PG_CONTAINER]);
    docker([
      'run',
      '-d',
      '--name',
      PG_CONTAINER,
      '-p',
      `127.0.0.1:${PG_PORT}:5432`,
      '-e',
      'POSTGRES_DB=social_unsch_feed_real',
      '-e',
      'POSTGRES_USER=feed_test',
      '-e',
      'POSTGRES_PASSWORD=feed_test_pw',
      'postgres:15-alpine',
    ]);

    try {
      await waitForPgReady();
      pool = createFeedPool(DATABASE_URL);

      const sqlDir = path.resolve(__dirname, '../../../api/src/database/migrations/sql');
      const sqlFiles = fs.readdirSync(sqlDir).filter((f) => f.endsWith('.sql')).sort();
      for (const file of sqlFiles) {
        await pool.query(fs.readFileSync(path.join(sqlDir, file), 'utf8'));
      }

      await pool.query(
        `INSERT INTO faculties (id, name, abbreviation) VALUES (5, 'Ingeniería de Minas, Geología y Civil', 'FIMGC')`
      );
      await pool.query(
        `INSERT INTO professional_schools (id, faculty_id, name, code) VALUES (20, 5, 'Ingeniería de Sistemas', 'IS')`
      );
      await pool.query(
        `INSERT INTO users (id, full_name, email, password_hash, role, professional_school_id, has_accepted_terms)
         VALUES ($1, 'Estudiante Feed Real', 'feed.real@unsch.edu.pe', '$2b$12$hashplaceholder', 'student', 20, true)`,
        [userId]
      );

      app = createFeedApp({
        pool,
        authGuard: createFeedAuthGuard({ jwtPublicKey: publicKey }),
      });
    } catch (error) {
      dockerQuiet(['rm', '-f', PG_CONTAINER]);
      throw error;
    }
  });

  afterAll(async () => {
    await pool?.end().catch(() => {});
    dockerQuiet(['rm', '-f', PG_CONTAINER]);
  });

  it('configura max=10 en createFeedPool, persiste publicaciones reales y responde /health/ready', async () => {
    expect((pool as unknown as { options: { max?: number } }).options.max).toBe(10);

    const readyRes = await request(app).get('/health/ready');
    expect(readyRes.status).toBe(200);
    expect(readyRes.body).toEqual({
      service: 'social-unsch-feed',
      status: 'ready',
      checks: { database: 'up' },
    });

    const createRes = await request(app)
      .post('/api/v1/feed')
      .set('Authorization', `Bearer ${validToken}`)
      .send({ content: 'Publicación real desde apps/feed <script>alert(1)</script>', faculty_id: 5, school_id: 20 });

    expect(createRes.status).toBe(201);
    expect(createRes.body.post_id).toBeDefined();

    const listRes = await request(app)
      .get('/api/v1/feed?faculty_id=5&school_id=20')
      .set('Authorization', `Bearer ${validToken}`);

    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].author_name).toBe('Estudiante Feed Real');
    expect(listRes.body.data[0].content).toContain('&lt;script&gt;');
  });

  it('maneja errores de cliente inactivo del pool sin exponer DATABASE_URL ni abortar el proceso', () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      pool.emit('error', new Error('terminating connection due to administrator command'), {} as any);
      expect(errorSpy).toHaveBeenCalledTimes(1);
      const logged = String(errorSpy.mock.calls[0][0]);
      expect(logged).toContain('pg_pool_error');
      expect(logged).not.toContain('feed_test_pw');
      expect(logged).not.toContain(DATABASE_URL);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('detecta caída de PostgreSQL en /health/ready (503), devuelve 500 seguro en API y se recupera al reiniciar BD', async () => {
    docker(['stop', '-t', '1', PG_CONTAINER]);

    const degradedReady = await request(app).get('/health/ready');
    expect(degradedReady.status).toBe(503);
    expect(degradedReady.body).toEqual({
      service: 'social-unsch-feed',
      status: 'unavailable',
      checks: { database: 'down' },
    });

    const failFeed = await request(app)
      .get('/api/v1/feed')
      .set('Authorization', `Bearer ${validToken}`);
    expect(failFeed.status).toBe(500);
    expect(failFeed.body).toEqual({
      error: true,
      message: 'Ha ocurrido un error interno en el servidor. Inténtelo más tarde.',
      code: 'ERR_SERVER_INTERNAL_ERROR',
    });

    docker(['start', PG_CONTAINER]);
    await waitForPgReady();

    const recoveredReady = await request(app).get('/health/ready');
    expect(recoveredReady.status).toBe(200);
    expect(recoveredReady.body).toEqual({
      service: 'social-unsch-feed',
      status: 'ready',
      checks: { database: 'up' },
    });

    const recoveredList = await request(app)
      .get('/api/v1/feed')
      .set('Authorization', `Bearer ${validToken}`);
    expect(recoveredList.status).toBe(200);
    expect(recoveredList.body.data.length).toBeGreaterThanOrEqual(1);
  });
});
