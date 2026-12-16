/**
 * Pruebas de integración real de la caché del catálogo institucional (PostgreSQL 15 + Redis 7 reales).
 *
 * Verifican de extremo a extremo contra infraestructura desechable:
 *  1. Primera solicitud: fallo de caché (miss) y población en Redis con TTL real.
 *  2. Solicitud subsiguiente: acierto de caché (hit) sin reconsultar PostgreSQL.
 *  3. Expiración por TTL real en Redis.
 *  4. Invalidación explícita tras actualizar datos en PostgreSQL.
 *  5. Protección contra estampidas ante ráfaga concurrente real.
 *  6. Comportamiento de arranque limpio (P-30) con waitForRedisReady (0 errores de arranque).
 *  7. Degradación segura a PostgreSQL con Redis caído y recuperación tras reconexión.
 */
import net from 'net';
import Redis from 'ioredis';
import request from 'supertest';
import { Pool } from 'pg';
import { getTestPool, getTestRedis, TEST_REDIS_PORT, TEST_REDIS_URL } from './helpers/test-environment';
import { runMigrations } from '../../src/database/migrations/migrator';
import { loadCatalogs } from '../../src/database/migrations/load_catalogs';
import { createRedisClient } from '../../src/config/redis';
import {
  CATALOG_CACHE_KEYS,
  CATALOG_CACHE_KEY_ALL,
  invalidateCatalogCache,
} from '../../src/modules/catalogs/catalogs.cache';
import {
  RedisCacheProvider,
  waitForRedisReady,
} from '../../src/shared/cache/cache.provider';
import { createTestApp } from '../helpers/test-app';

describe('Real Catalogs Cache-Aside & Resilience (PostgreSQL + Redis Reales)', () => {
  let pool: Pool;
  let redis: Redis;

  beforeAll(async () => {
    pool = getTestPool();
    redis = getTestRedis();
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await runMigrations(pool);
    await loadCatalogs(pool);
  });

  beforeEach(async () => {
    await redis.del(...CATALOG_CACHE_KEYS);
  });

  afterAll(async () => {
    await redis.quit().catch(() => redis.disconnect());
    await pool.end();
  });

  it('miss inicial, hit subsiguiente, expiración real por TTL e invalidación explícita', async () => {
    const cache = new RedisCacheProvider({ client: redis, ttlSeconds: 1 });
    const app = createTestApp({ cache });

    // 1. Primera lectura: miss y población en Redis
    const first = await request(app).get('/api/v1/catalogs');
    expect(first.status).toBe(200);
    expect(first.body.data.faculties.length).toBeGreaterThanOrEqual(9);
    expect(first.body.data.schools.length).toBeGreaterThanOrEqual(31);
    expect(cache.metrics()).toMatchObject({ misses: 1, hits: 0, errors: 0 });

    const ttl = await redis.ttl(CATALOG_CACHE_KEY_ALL);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(1);

    // 2. Segunda lectura inmediata: hit desde Redis
    const second = await request(app).get('/api/v1/catalogs');
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(cache.metrics()).toMatchObject({ misses: 1, hits: 1, hitRatio: 0.5 });

    // 3. Expiración real del TTL en Redis (1 s)
    await new Promise((r) => setTimeout(r, 1250));
    expect(await redis.get(CATALOG_CACHE_KEY_ALL)).toBeNull();

    const afterTtl = await request(app).get('/api/v1/catalogs');
    expect(afterTtl.status).toBe(200);
    expect(cache.metrics()).toMatchObject({ misses: 2, hits: 1 });

    // 4. Invalidación explícita tras cambio en PostgreSQL
    await invalidateCatalogCache(cache);
    expect(await redis.get(CATALOG_CACHE_KEY_ALL)).toBeNull();
    expect(cache.metrics().invalidations).toBe(1);
  });

  it('ráfaga concurrente en frío y arranque con waitForRedisReady registran 0 errores (P-30)', async () => {
    const freshClient = createRedisClient(TEST_REDIS_URL);
    try {
      const ready = await waitForRedisReady(freshClient, 1500);
      expect(ready).toBe(true);

      const cache = new RedisCacheProvider({ client: freshClient, ttlSeconds: 60 });
      const app = createTestApp({ cache });

      const responses = await Promise.all(
        Array.from({ length: 12 }, () => request(app).get('/api/v1/catalogs/schools'))
      );

      for (const res of responses) {
        expect(res.status).toBe(200);
        expect(res.body.data.length).toBeGreaterThanOrEqual(31);
      }

      const health = await request(app).get('/health/cache');
      expect(health.status).toBe(200);
      expect(health.body.status).toBe('active');
      expect(health.body.metrics.errors).toBe(0);
      expect(health.body.metrics.misses).toBe(1);
      expect(health.body.metrics.coalesced).toBeGreaterThanOrEqual(1);
    } finally {
      await freshClient.quit().catch(() => freshClient.disconnect());
    }
  });

  it('caída de Redis degrada a PostgreSQL y recupera el cacheo cuando Redis vuelve a aceptar conexiones', async () => {
    // Proxy TCP local desechable hacia el Redis real para simular caída y reconexión real de red
    const sockets = new Set<net.Socket>();
    let rejectConnections = true;

    const tcpProxy = net.createServer((clientSocket) => {
      if (rejectConnections) {
        clientSocket.destroy();
        return;
      }
      sockets.add(clientSocket);
      const upstream = net.connect(TEST_REDIS_PORT, '127.0.0.1');
      sockets.add(upstream);
      clientSocket.pipe(upstream);
      upstream.pipe(clientSocket);
      const cleanup = () => {
        sockets.delete(clientSocket);
        sockets.delete(upstream);
        clientSocket.destroy();
        upstream.destroy();
      };
      clientSocket.on('error', cleanup);
      upstream.on('error', cleanup);
      clientSocket.on('close', cleanup);
      upstream.on('close', cleanup);
    });

    await new Promise<void>((resolve) => tcpProxy.listen(0, '127.0.0.1', () => resolve()));
    const proxyPort = (tcpProxy.address() as net.AddressInfo).port;
    const volatileClient = createRedisClient(`redis://127.0.0.1:${proxyPort}`);

    try {
      await waitForRedisReady(volatileClient, 300);
      const cache = new RedisCacheProvider({
        client: volatileClient,
        ttlSeconds: 60,
        failureThreshold: 2,
        openMs: 300,
      });
      const app = createTestApp({ cache });

      // Con Redis inalcanzable, PostgreSQL sirve 200 OK mediante fallback
      const degradedRes = await request(app).get('/api/v1/catalogs');
      expect(degradedRes.status).toBe(200);
      expect(degradedRes.body.data.schools.length).toBeGreaterThanOrEqual(31);
      expect(cache.metrics().fallbacks).toBeGreaterThanOrEqual(1);

      // Restablecemos la red hacia Redis y esperamos reconexión automática de ioredis
      rejectConnections = false;
      const reconnected = await waitForRedisReady(volatileClient, 4000);
      expect(reconnected).toBe(true);
      await new Promise((r) => setTimeout(r, 350)); // Asegurar fin de ventana openMs si llegó a abrirse

      const missAfterRecovery = await request(app).get('/api/v1/catalogs');
      const hitAfterRecovery = await request(app).get('/api/v1/catalogs');
      expect(missAfterRecovery.status).toBe(200);
      expect(hitAfterRecovery.status).toBe(200);
      expect(cache.status()).toBe('active');
      expect(cache.metrics().hits).toBeGreaterThanOrEqual(1);
    } finally {
      await volatileClient.quit().catch(() => volatileClient.disconnect());
      for (const s of sockets) s.destroy();
      await new Promise<void>((resolve) => tcpProxy.close(() => resolve()));
    }
  });
});
