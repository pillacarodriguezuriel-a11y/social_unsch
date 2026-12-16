/**
 * Pruebas unitarias de la caché de datos de referencia (Cache-Aside resiliente).
 *
 * Cubren los comportamientos exigidos por la Fase 4:
 *  1. Acierto (hit) y cálculo de hitRatio.
 *  2. Fallo (miss) y persistencia con TTL configurable (300 s por omisión).
 *  3. Invalidación explícita y comportamiento seguro si Redis no está listo o cae.
 *  4. Protección contra estampidas (single-flight): lecturas concurrentes comparten una sola carga.
 *  5. Arranque en frío (P-30): estado 'connecting' sirve desde PostgreSQL sin sumar errores ni abrir cortacircuitos.
 *  6. Caída de Redis, cortacircuitos ('open'/'closed') y recuperación tras reconexión.
 *  7. Espera acotada waitForRedisReady en el arranque sin bloquear si Redis está caído.
 */
import { EventEmitter } from 'events';
import {
  CacheRedisClient,
  DEFAULT_CATALOG_CACHE_TTL_SECONDS,
  DisabledCacheProvider,
  RedisCacheProvider,
  cacheEnabledFromEnv,
  resolveCatalogCacheTtl,
  waitForRedisReady,
} from '../../src/shared/cache/cache.provider';

class FakeRedis extends EventEmitter implements CacheRedisClient {
  public status?: string = 'ready';
  public store = new Map<string, string>();
  public failGet = false;
  public failSet = false;
  public failDel = false;
  public getDelayMs = 0;
  public getCalls = 0;
  public setCalls: Array<{ key: string; ttl: number }> = [];

  async get(key: string): Promise<string | null> {
    this.getCalls += 1;
    if (this.getDelayMs > 0) {
      await new Promise((r) => setTimeout(r, this.getDelayMs));
    }
    if (this.failGet) throw new Error('ECONNREFUSED');
    return this.store.get(key) ?? null;
  }

  async set(key: string, value: string, _mode: 'EX', ttlSeconds: number): Promise<unknown> {
    if (this.failSet) throw new Error('ECONNREFUSED');
    this.setCalls.push({ key: key, ttl: ttlSeconds });
    this.store.set(key, value);
    return 'OK';
  }

  async del(...keys: string[]): Promise<unknown> {
    if (this.failDel) throw new Error('ECONNREFUSED');
    let removed = 0;
    for (const k of keys) if (this.store.delete(k)) removed += 1;
    return removed;
  }
}

describe('RedisCacheProvider', () => {
  it('fallo de caché: consulta el origen una vez y guarda la entrada con el TTL configurado', async () => {
    const redis = new FakeRedis();
    const cache = new RedisCacheProvider({ client: redis, ttlSeconds: 120 });
    const loader = jest.fn().mockResolvedValue({ faculties: [{ id: 1 }] });

    expect(cache.metrics().hitRatio).toBeNull();
    const value = await cache.readThrough('k', loader);

    expect(value).toEqual({ faculties: [{ id: 1 }] });
    expect(loader).toHaveBeenCalledTimes(1);
    expect(redis.setCalls).toEqual([{ key: 'k', ttl: 120 }]);
    expect(cache.status()).toBe('active');
    expect(cache.metrics()).toMatchObject({
      hits: 0,
      misses: 1,
      hitRatio: 0,
      coalesced: 0,
      errors: 0,
      fallbacks: 0,
      circuitState: 'closed',
    });
  });

  it('acierto de caché: la segunda lectura no vuelve a consultar el origen y calcula hitRatio', async () => {
    const redis = new FakeRedis();
    const cache = new RedisCacheProvider({ client: redis });
    const loader = jest.fn().mockResolvedValue([{ id: 42 }]);

    await cache.readThrough('k', loader);
    const second = await cache.readThrough('k', loader);

    expect(second).toEqual([{ id: 42 }]);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(cache.metrics()).toMatchObject({ hits: 1, misses: 1, hitRatio: 0.5 });
  });

  it('usa 300 s de TTL por defecto', async () => {
    const redis = new FakeRedis();
    const cache = new RedisCacheProvider({ client: redis });
    expect(cache.ttlSeconds).toBe(DEFAULT_CATALOG_CACHE_TTL_SECONDS);
    await cache.readThrough('k', async () => 1);
    expect(redis.setCalls[0].ttl).toBe(DEFAULT_CATALOG_CACHE_TTL_SECONDS);
  });

  it('protección contra estampidas (single-flight): 20 lecturas concurrentes ejecutan el origen una sola vez', async () => {
    const redis = new FakeRedis();
    redis.getDelayMs = 5;
    const cache = new RedisCacheProvider({ client: redis });
    const loader = jest.fn().mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({ schools: [1, 2, 3] }), 20))
    );

    const results = await Promise.all(
      Array.from({ length: 20 }, () => cache.readThrough('catalogs', loader))
    );

    expect(results).toHaveLength(20);
    for (const item of results) {
      expect(item).toEqual({ schools: [1, 2, 3] });
    }
    expect(loader).toHaveBeenCalledTimes(1);
    expect(redis.setCalls).toHaveLength(1);
    expect(cache.metrics().misses).toBe(1);
    expect(cache.metrics().coalesced).toBe(19);

    // Una solicitud adicional posterior ya recibe hit directo desde Redis
    await cache.readThrough('catalogs', loader);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(cache.metrics().hits).toBe(1);
  });

  it('single-flight limpia la promesa en vuelo si el origen falla, permitiendo reintentar después', async () => {
    const redis = new FakeRedis();
    const cache = new RedisCacheProvider({ client: redis });
    let failDb = true;
    const loader = jest.fn().mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 10));
      if (failDb) throw new Error('DB caída');
      return 'ok';
    });

    const [r1, r2] = await Promise.allSettled([
      cache.readThrough('k', loader),
      cache.readThrough('k', loader),
    ]);
    expect(r1.status).toBe('rejected');
    expect(r2.status).toBe('rejected');
    expect(loader).toHaveBeenCalledTimes(1);

    failDb = false;
    await expect(cache.readThrough('k', loader)).resolves.toBe('ok');
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('resolución P-30: mientras Redis está en estado connecting sirve desde origen sin errores ni abrir cortacircuitos', async () => {
    const redis = new FakeRedis();
    redis.status = 'connecting';
    redis.failGet = true; // Si intentara llamar get(), fallaría como con enableOfflineQueue: false
    const cache = new RedisCacheProvider({ client: redis, failureThreshold: 3 });
    const loader = jest.fn().mockResolvedValue('desde postgres');

    for (let i = 0; i < 5; i += 1) {
      await expect(cache.readThrough('k', loader)).resolves.toBe('desde postgres');
    }
    await expect(cache.invalidate('k')).resolves.toBeUndefined();

    expect(redis.getCalls).toBe(0);
    expect(cache.status()).toBe('degraded');
    expect(cache.metrics()).toMatchObject({
      errors: 0,
      fallbacks: 5,
      circuitOpen: false,
      circuitState: 'closed',
    });

    // En cuanto Redis pasa a ready, cachea con normalidad sin esperar ventana de cortacircuitos
    redis.status = 'ready';
    redis.failGet = false;
    await cache.readThrough('k', loader);
    await cache.readThrough('k', loader);
    expect(cache.status()).toBe('active');
    expect(cache.metrics()).toMatchObject({ misses: 1, hits: 1, errors: 0 });
  });

  it('invalidación explícita: tras invalidar, la siguiente lectura vuelve al origen', async () => {
    const redis = new FakeRedis();
    const cache = new RedisCacheProvider({ client: redis });
    const loader = jest.fn().mockResolvedValue('v1');

    await cache.readThrough('k', loader);
    await cache.readThrough('k', loader);
    expect(loader).toHaveBeenCalledTimes(1);

    await cache.invalidate('k');
    loader.mockResolvedValue('v2');
    const after = await cache.readThrough('k', loader);

    expect(after).toBe('v2');
    expect(loader).toHaveBeenCalledTimes(2);
    expect(cache.metrics().invalidations).toBe(1);
  });

  it('invalidar sin claves no toca Redis', async () => {
    const redis = new FakeRedis();
    redis.failDel = true;
    const cache = new RedisCacheProvider({ client: redis });
    await expect(cache.invalidate()).resolves.toBeUndefined();
    expect(cache.metrics().errors).toBe(0);
  });

  it('invalidación con Redis caído no propaga el error y lo contabiliza', async () => {
    const redis = new FakeRedis();
    redis.failDel = true;
    const cache = new RedisCacheProvider({ client: redis });

    await expect(cache.invalidate('k')).resolves.toBeUndefined();
    expect(cache.metrics()).toMatchObject({ errors: 1, invalidations: 0 });
  });

  it('Redis caído en lectura: sirve desde el origen y contabiliza error y fallback', async () => {
    const redis = new FakeRedis();
    redis.failGet = true;
    const cache = new RedisCacheProvider({ client: redis });
    const loader = jest.fn().mockResolvedValue('desde postgres');

    const value = await cache.readThrough('k', loader);

    expect(value).toBe('desde postgres');
    expect(loader).toHaveBeenCalledTimes(1);
    expect(cache.metrics()).toMatchObject({ errors: 1, fallbacks: 1, hits: 0, misses: 0 });
  });

  it('Redis caído en escritura: devuelve el valor y contabiliza el error', async () => {
    const redis = new FakeRedis();
    redis.failSet = true;
    const cache = new RedisCacheProvider({ client: redis });

    await expect(cache.readThrough('k', async () => 7)).resolves.toBe(7);
    expect(cache.metrics()).toMatchObject({ misses: 1, errors: 1 });
  });

  it('cortacircuitos: tras 3 fallos consecutivos omite Redis durante la ventana abierta y luego se recupera', async () => {
    const redis = new FakeRedis();
    redis.failGet = true;
    let now = 1_000;
    const cache = new RedisCacheProvider({
      client: redis,
      failureThreshold: 3,
      openMs: 10_000,
      now: () => now,
    });
    const loader = jest.fn().mockResolvedValue('origen');

    for (let i = 0; i < 3; i += 1) await cache.readThrough('k', loader);
    expect(redis.getCalls).toBe(3);
    expect(cache.status()).toBe('degraded');
    expect(cache.metrics()).toMatchObject({ circuitOpen: true, circuitState: 'open', fallbacks: 3 });

    await cache.readThrough('k', loader);
    expect(redis.getCalls).toBe(3);
    expect(cache.metrics()).toMatchObject({ bypassed: 1, fallbacks: 4 });

    // Transcurrida la ventana, vuelve a intentar con Redis (ya restablecido).
    now += 10_001;
    redis.failGet = false;
    await cache.readThrough('k', loader);
    expect(redis.getCalls).toBe(4);
    expect(cache.status()).toBe('active');
    expect(cache.metrics()).toMatchObject({ circuitOpen: false, circuitState: 'closed' });
  });

  it('una entrada corrupta se trata como fallo y regenera el valor', async () => {
    const redis = new FakeRedis();
    redis.store.set('k', '{no es json');
    const cache = new RedisCacheProvider({ client: redis });

    await expect(cache.readThrough('k', async () => 'regenerado')).resolves.toBe('regenerado');
    expect(cache.metrics()).toMatchObject({ errors: 1, misses: 1, hits: 0 });
  });

  it('resetMetrics deja los contadores en cero', async () => {
    const redis = new FakeRedis();
    const cache = new RedisCacheProvider({ client: redis });
    await cache.readThrough('k', async () => 1);
    cache.resetMetrics();
    expect(cache.metrics()).toMatchObject({
      hits: 0,
      misses: 0,
      hitRatio: null,
      coalesced: 0,
      errors: 0,
      fallbacks: 0,
      bypassed: 0,
      invalidations: 0,
    });
  });
});

describe('waitForRedisReady', () => {
  it('resuelve true de inmediato si el cliente no define status o ya está en ready', async () => {
    await expect(waitForRedisReady(null)).resolves.toBe(true);
    await expect(waitForRedisReady({})).resolves.toBe(true);
    const readyClient = new FakeRedis();
    readyClient.status = 'ready';
    await expect(waitForRedisReady(readyClient, 50)).resolves.toBe(true);
  });

  it('resuelve false de inmediato si el cliente ya está cerrado (end) o carece de suscripción', async () => {
    const endedClient = new FakeRedis();
    endedClient.status = 'end';
    await expect(waitForRedisReady(endedClient, 50)).resolves.toBe(false);
    await expect(waitForRedisReady({ status: 'connecting' }, 50)).resolves.toBe(false);
  });

  it('espera el evento ready cuando arranca en connecting', async () => {
    const client = new FakeRedis();
    client.status = 'connecting';
    setTimeout(() => {
      client.status = 'ready';
      client.emit('ready');
    }, 15);
    await expect(waitForRedisReady(client, 200)).resolves.toBe(true);
  });

  it('resuelve false sin lanzar excepción ante evento error o vencimiento de timeout', async () => {
    const errClient = new FakeRedis();
    errClient.status = 'connecting';
    setTimeout(() => errClient.emit('error', new Error('ECONNREFUSED')), 10);
    await expect(waitForRedisReady(errClient, 200)).resolves.toBe(false);

    const slowClient = new FakeRedis();
    slowClient.status = 'connecting';
    await expect(waitForRedisReady(slowClient, 25)).resolves.toBe(false);
  });
});

describe('DisabledCacheProvider', () => {
  it('siempre consulta el origen y declara la caché desactivada', async () => {
    const cache = new DisabledCacheProvider();
    const loader = jest.fn().mockResolvedValue('origen');

    await cache.readThrough('k', loader);
    await cache.readThrough('k', loader);
    await cache.invalidate();

    expect(loader).toHaveBeenCalledTimes(2);
    expect(cache.enabled).toBe(false);
    expect(cache.driverName).toBe('disabled');
    expect(cache.status()).toBe('disabled');
    expect(cache.ttlSeconds).toBe(0);
    expect(cache.metrics()).toMatchObject({
      hits: 0,
      misses: 0,
      hitRatio: null,
      bypassed: 2,
      fallbacks: 2,
      circuitState: 'closed',
    });
    cache.resetMetrics();
    expect(cache.metrics()).toMatchObject({ bypassed: 0, fallbacks: 0 });
  });
});

describe('configuración de la caché desde el entorno', () => {
  it.each([
    [undefined, DEFAULT_CATALOG_CACHE_TTL_SECONDS],
    ['', DEFAULT_CATALOG_CACHE_TTL_SECONDS],
    ['0', DEFAULT_CATALOG_CACHE_TTL_SECONDS],
    ['-5', DEFAULT_CATALOG_CACHE_TTL_SECONDS],
    ['no-numero', DEFAULT_CATALOG_CACHE_TTL_SECONDS],
    ['86401', DEFAULT_CATALOG_CACHE_TTL_SECONDS],
    ['60', 60],
    ['86400', 86400],
  ])('resolveCatalogCacheTtl(%p) = %p', (raw, expected) => {
    expect(resolveCatalogCacheTtl(raw as string | undefined)).toBe(expected);
  });

  it.each([
    [{}, true],
    [{ CACHE_ENABLED: 'true' }, true],
    [{ CACHE_ENABLED: '' }, true],
    [{ CACHE_ENABLED: 'false' }, false],
    [{ CACHE_ENABLED: ' FALSE ' }, false],
  ])('cacheEnabledFromEnv(%p) = %p', (env, expected) => {
    expect(cacheEnabledFromEnv(env as Record<string, string | undefined>)).toBe(expected);
  });
});
