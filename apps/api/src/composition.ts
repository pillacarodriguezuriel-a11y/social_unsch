import { pool } from './config/database';
import { ServerConfig } from './config/env';
import { createRedisClient } from './config/redis';
import { AppDependencies } from './app';
import { createLocalRadarModule, RadarModule } from './modules/radar/radar.module';
import { createRadarProxyModule } from './modules/radar/radar.proxy';
import { createFeedRouter } from './modules/feed/feed.module';
import { createFeedProxyModule } from './modules/feed/feed.proxy';
import { createStorageProviderFromEnv } from './shared/storage/storage.provider';
import {
  CacheProvider,
  DisabledCacheProvider,
  RedisCacheProvider,
  cacheEnabledFromEnv,
  resolveCatalogCacheTtl,
  waitForRedisReady,
} from './shared/cache/cache.provider';

export interface AppResources {
  deps: AppDependencies;
  /** Espera de forma acotada dependencias opcionales (p. ej. apretón inicial de Redis) sin bloquear si están caídas. */
  warmup?(): Promise<void>;
  /** Cierra las conexiones abiertas por la composición. Idempotente. */
  close(): Promise<void>;
}

/**
 * Composición explícita del proceso: único lugar que crea conexiones externas.
 * - PostgreSQL: pool compartido de config/database (conecta en la primera consulta).
 * - Radar local: crea el cliente Redis y lo inyecta en el módulo.
 * - Radar proxy: no abre Redis en este proceso.
 * - Caché de catálogos: reutiliza el cliente Redis del radar local cuando existe, para no gastar
 *   una segunda conexión del plan gratuito (Upstash Free limita conexiones simultáneas). Si el
 *   radar corre en modo proxy, la caché abre su propio cliente solo cuando está habilitada.
 */
export function createAppResources(config: ServerConfig): AppResources {
  const closers: Array<() => Promise<unknown>> = [];

  let radar: RadarModule;
  let sharedRedis: ReturnType<typeof createRedisClient> | null = null;
  if (config.radar.mode === 'proxy') {
    const proxyModule = createRadarProxyModule({ target: config.radar.target, timeoutMs: config.radar.timeoutMs, healthPath: '/health/ready' });
    radar = proxyModule;
    if (proxyModule.close) closers.push(() => Promise.resolve(proxyModule.close!()));
  } else {
    const redis = createRedisClient(config.redisUrl);
    sharedRedis = redis;
    closers.push(() => redis.quit().catch(() => redis.disconnect()));
    radar = createLocalRadarModule({ redis, rateLimitEnabled: config.rateLimitEnabled });
  }
  closers.push(() => pool.end());

  // Feed: local (default) o proxy hacia apps/feed
  let feedRouter: AppDependencies['feedRouter'];
  // Solo en modo proxy aporta información: en modo local el Feed vive en este
  // proceso y su dependencia real ya se reporta como `database`.
  let feedReadiness: (() => Promise<boolean>) | null = null;
  if (config.feed.mode === 'proxy') {
    const feedProxy = createFeedProxyModule({
      target: config.feed.target,
      timeoutMs: config.feed.timeoutMs,
      healthPath: '/health/ready',
    });
    feedRouter = feedProxy.router;
    feedReadiness = () => feedProxy.checkReady();
    if (feedProxy.close) closers.push(() => Promise.resolve(feedProxy.close!()));
  } else {
    feedRouter = createFeedRouter({ pool: pool as any });
  }

  const storageProvider = createStorageProviderFromEnv(process.env);

  // Caché de datos de referencia. Nunca es una dependencia crítica: si no se puede crear
  // o Redis deja de responder, las rutas de catálogos vuelven a consultar PostgreSQL.
  let cache: CacheProvider = new DisabledCacheProvider();
  let redisForWarmup: ReturnType<typeof createRedisClient> | null = sharedRedis;
  if (cacheEnabledFromEnv(process.env)) {
    const cacheClient = sharedRedis ?? createRedisClient(config.redisUrl);
    if (!sharedRedis) {
      redisForWarmup = cacheClient;
      closers.push(() => cacheClient.quit().catch(() => cacheClient.disconnect()));
    }
    cache = new RedisCacheProvider({
      client: cacheClient,
      ttlSeconds: resolveCatalogCacheTtl(process.env.CATALOG_CACHE_TTL_SECONDS),
    });
  }

  let closed: Promise<void> | null = null;
  return {
    deps: {
      radar,
      feedRouter,
      storageProvider,
      cache,
      allowedOrigins: config.allowedOrigins,
      trustProxy: config.trustProxy,
      rateLimitEnabled: config.rateLimitEnabled,
      readinessChecks: [
        {
          name: 'database',
          critical: true,
          check: async () => {
            await pool.query('SELECT 1');
            return true;
          },
        },
        { name: 'radar', critical: false, check: () => radar.checkReady() },
        ...(feedReadiness ? [{ name: 'feed', critical: false, check: feedReadiness }] : []),
      ],
    },
    async warmup() {
      if (redisForWarmup) {
        await waitForRedisReady(redisForWarmup);
      }
    },
    close() {
      if (!closed) {
        closed = Promise.allSettled(closers.map((fn) => fn())).then(() => undefined);
      }
      return closed;
    },
  };
}
