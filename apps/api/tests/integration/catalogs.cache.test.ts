/**
 * Pruebas de integración HTTP de la caché del catálogo institucional.
 *
 * Verifican, sobre la aplicación Express completa, que:
 *  - con caché activa la segunda solicitud no vuelve a consultar PostgreSQL;
 *  - la respuesta es idéntica con y sin caché (paridad de contrato);
 *  - la invalidación explícita devuelve la lectura al origen;
 *  - con Redis caído las rutas siguen respondiendo 200 desde PostgreSQL;
 *  - GET /health/cache expone los contadores sin filtrar claves ni valores.
 */
jest.mock('../../src/config/database', () => ({
  pool: { query: jest.fn() },
}));

import request from 'supertest';
import { pool } from '../../src/config/database';
import { createTestApp } from '../helpers/test-app';
import {
  CacheRedisClient,
  DisabledCacheProvider,
  RedisCacheProvider,
} from '../../src/shared/cache/cache.provider';
import {
  CATALOG_CACHE_KEY_ALL,
  CATALOG_CACHE_KEY_SCHOOLS,
  invalidateCatalogCache,
} from '../../src/modules/catalogs/catalogs.cache';

const mockQuery = pool.query as jest.Mock;

class InMemoryRedis implements CacheRedisClient {
  public store = new Map<string, string>();
  public down = false;

  async get(key: string): Promise<string | null> {
    if (this.down) throw new Error('Redis no disponible');
    return this.store.get(key) ?? null;
  }

  async set(key: string, value: string): Promise<unknown> {
    if (this.down) throw new Error('Redis no disponible');
    this.store.set(key, value);
    return 'OK';
  }

  async del(...keys: string[]): Promise<unknown> {
    if (this.down) throw new Error('Redis no disponible');
    for (const k of keys) this.store.delete(k);
    return keys.length;
  }
}

const FACULTIES = [{ id: 10, name: 'Facultad de Ingeniería de Minas, Geología y Civil', abbreviation: 'FIMGC' }];
const SCHOOLS = [{ id: 99, faculty_id: 10, name: 'Ingeniería de Sistemas', code: 'ISI' }];
const PAVILIONS = [{ code: 'Hs', name: 'Pabellón Hs' }];

function primeCatalogQueries(): void {
  mockQuery
    .mockResolvedValueOnce({ rows: FACULTIES, rowCount: 1 })
    .mockResolvedValueOnce({ rows: SCHOOLS, rowCount: 1 })
    .mockResolvedValueOnce({ rows: PAVILIONS, rowCount: 1 });
}

describe('Caché del catálogo institucional — Integración HTTP', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('acierto: la segunda solicitud a /api/v1/catalogs no consulta PostgreSQL', async () => {
    const redis = new InMemoryRedis();
    const cache = new RedisCacheProvider({ client: redis, ttlSeconds: 300 });
    const app = createTestApp({ cache });

    primeCatalogQueries();
    const first = await request(app).get('/api/v1/catalogs');
    expect(first.status).toBe(200);
    expect(mockQuery).toHaveBeenCalledTimes(3);

    const second = await request(app).get('/api/v1/catalogs');
    expect(second.status).toBe(200);
    expect(mockQuery).toHaveBeenCalledTimes(3);
    expect(second.body).toEqual(first.body);
    expect(cache.metrics()).toMatchObject({ hits: 1, misses: 1, errors: 0 });
    expect(redis.store.has(CATALOG_CACHE_KEY_ALL)).toBe(true);
  });

  it('paridad: la respuesta cacheada es idéntica a la servida sin caché', async () => {
    primeCatalogQueries();
    const sinCache = await request(createTestApp({ cache: new DisabledCacheProvider() })).get('/api/v1/catalogs');

    const cache = new RedisCacheProvider({ client: new InMemoryRedis() });
    const app = createTestApp({ cache });
    primeCatalogQueries();
    await request(app).get('/api/v1/catalogs');
    const conCache = await request(app).get('/api/v1/catalogs');

    expect(conCache.status).toBe(sinCache.status);
    expect(conCache.body).toEqual(sinCache.body);
  });

  it('/catalogs/schools usa una clave propia y no colisiona con /catalogs', async () => {
    const redis = new InMemoryRedis();
    const app = createTestApp({ cache: new RedisCacheProvider({ client: redis }) });

    mockQuery.mockResolvedValueOnce({ rows: SCHOOLS, rowCount: 1 });
    const res = await request(app).get('/api/v1/catalogs/schools');

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(SCHOOLS);
    expect(redis.store.has(CATALOG_CACHE_KEY_SCHOOLS)).toBe(true);
    expect(redis.store.has(CATALOG_CACHE_KEY_ALL)).toBe(false);
  });

  it('invalidación explícita: tras invalidar, la lectura vuelve a PostgreSQL con el dato nuevo', async () => {
    const redis = new InMemoryRedis();
    const cache = new RedisCacheProvider({ client: redis });
    const app = createTestApp({ cache });

    primeCatalogQueries();
    await request(app).get('/api/v1/catalogs');
    await request(app).get('/api/v1/catalogs');
    expect(mockQuery).toHaveBeenCalledTimes(3);

    await invalidateCatalogCache(cache);
    expect(redis.store.size).toBe(0);

    const nuevasFacultades = [...FACULTIES, { id: 11, name: 'Facultad de Ciencias Agrarias', abbreviation: 'FCA' }];
    mockQuery
      .mockResolvedValueOnce({ rows: nuevasFacultades, rowCount: 2 })
      .mockResolvedValueOnce({ rows: SCHOOLS, rowCount: 1 })
      .mockResolvedValueOnce({ rows: PAVILIONS, rowCount: 1 });

    const res = await request(app).get('/api/v1/catalogs');
    expect(res.status).toBe(200);
    expect(res.body.data.faculties).toHaveLength(2);
    expect(mockQuery).toHaveBeenCalledTimes(6);
  });

  it('Redis caído: /api/v1/catalogs sigue respondiendo 200 desde PostgreSQL', async () => {
    const redis = new InMemoryRedis();
    redis.down = true;
    const cache = new RedisCacheProvider({ client: redis });
    const app = createTestApp({ cache });

    primeCatalogQueries();
    const res = await request(app).get('/api/v1/catalogs');

    expect(res.status).toBe(200);
    expect(res.body.data.faculties).toEqual(FACULTIES);
    expect(cache.metrics().errors).toBeGreaterThan(0);
  });

  it('GET /health/cache expone contadores sin claves ni valores cacheados', async () => {
    const cache = new RedisCacheProvider({ client: new InMemoryRedis(), ttlSeconds: 300 });
    const app = createTestApp({ cache });

    primeCatalogQueries();
    await request(app).get('/api/v1/catalogs');
    await request(app).get('/api/v1/catalogs');

    const res = await request(app).get('/health/cache');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({
      status: 'active',
      driver: 'redis',
      enabled: true,
      ttlSeconds: 300,
      metrics: {
        hits: 1,
        misses: 1,
        hitRatio: 0.5,
        coalesced: 0,
        errors: 0,
        fallbacks: 0,
        bypassed: 0,
        invalidations: 0,
        circuitOpen: false,
        circuitState: 'closed',
      },
    });
    expect(JSON.stringify(res.body)).not.toContain('Ingeniería');
  });

  it('GET /health/cache informa caché desactivada cuando no se inyecta ninguna', async () => {
    const res = await request(createTestApp()).get('/health/cache');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'disabled', driver: 'disabled', enabled: false, ttlSeconds: 0 });
  });

  it('un error de PostgreSQL con caché activa sigue devolviendo 500 y no cachea el fallo', async () => {
    const redis = new InMemoryRedis();
    const app = createTestApp({ cache: new RedisCacheProvider({ client: redis }) });

    mockQuery.mockRejectedValueOnce(new Error('DB failure'));
    const res = await request(app).get('/api/v1/catalogs');

    expect(res.status).toBe(500);
    expect(redis.store.size).toBe(0);
  });
});
