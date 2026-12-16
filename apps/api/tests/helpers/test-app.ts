/**
 * Construcción de la aplicación para pruebas.
 *
 * Desde la etapa 3 la aplicación no se crea al importar src/app: se compone con createApp() y
 * recibe sus dependencias. Aquí se monta el radar local con un cliente Redis falso (o el que se
 * indique) y sin comprobaciones de salud, salvo que la prueba las aporte.
 *
 * Desde la etapa 6, el feedRouter también se compone aquí usando el pool del módulo database
 * (que las pruebas de integración mockean a nivel de módulo con jest.mock).
 */
import { Application, Router } from 'express';
import { createApp } from '../../src/app';
import { DependencyCheck } from '../../src/health/health.routes';
import { createLocalRadarModule, LocalRadarDependencies, RadarModule } from '../../src/modules/radar/radar.module';
import { createFeedRouter } from '../../src/modules/feed/feed.module';
import { pool } from '../../src/config/database';
import { CacheProvider } from '../../src/shared/cache/cache.provider';

export interface FakeRedis {
  pipeline: jest.Mock;
  eval: jest.Mock;
  ping: jest.Mock;
}

export function createFakeRedis(): FakeRedis {
  return {
    pipeline: jest.fn(),
    eval: jest.fn(),
    ping: jest.fn().mockResolvedValue('PONG'),
  };
}

export interface TestAppOptions {
  redis?: unknown;
  radar?: RadarModule;
  feedRouter?: Router;
  readinessChecks?: DependencyCheck[];
  allowedOrigins?: string[];
  trustProxy?: number | boolean;
  rateLimitEnabled?: boolean;
  cache?: CacheProvider;
}

export function createTestApp(options: TestAppOptions = {}): Application {
  const redis = (options.redis ?? createFakeRedis()) as LocalRadarDependencies['redis'];
  return createApp({
    radar: options.radar ?? createLocalRadarModule({ redis, rateLimitEnabled: options.rateLimitEnabled }),
    feedRouter: options.feedRouter ?? createFeedRouter({ pool: pool as any }),
    readinessChecks: options.readinessChecks ?? [],
    allowedOrigins: options.allowedOrigins,
    trustProxy: options.trustProxy,
    rateLimitEnabled: options.rateLimitEnabled,
    cache: options.cache,
  });
}
