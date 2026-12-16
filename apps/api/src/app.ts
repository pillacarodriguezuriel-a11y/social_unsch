import express, { Application, Router } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import swaggerUi from 'swagger-ui-express';
import { createAuthRouter } from './modules/auth/auth.routes';
import usersRoutes from './modules/users/users.routes';
import matchmakingRoutes from './modules/matchmaking/matchmaking.routes';
import carpoolingRoutes from './modules/carpooling/carpooling.routes';
import { createCatalogsRouter } from './modules/catalogs/catalogs.routes';
import { createChatRouter } from './modules/chat/chat.routes';
import { createMediaRouter } from './modules/media/media.routes';
import { createMarketplaceRouter } from './modules/marketplace/marketplace.routes';
import { createWikiRouter } from './modules/wiki/wiki.routes';
import { StorageProvider } from './shared/storage/storage.provider';
import { CacheProvider } from './shared/cache/cache.provider';
import { RadarModule } from './modules/radar/radar.module';
import { createHealthRouter, DependencyCheck } from './health/health.routes';
import { errorMiddleware } from './middlewares/error.middleware';
import { createApiLoggingMiddleware } from './middlewares/logging.middleware';
import { resolveAllowedOrigins } from './config/env';
import { getOpenApiDocument } from './docs/openapi';

/** Prefijo bajo el que se monta el radar, sea local o proxy. El frontend no cambia. */
export const RADAR_MOUNT_PATH = '/api/v1/radar';

export interface AppDependencies {
  /** Unidad de radar a montar (local por defecto; proxy previsto para la etapa 4). */
  radar: RadarModule;
  /**
   * Router del dominio Feed. Punto de sustitución (ADR-009): en la etapa 7 se
   * reemplazaría por un proxy sin cambiar el resto de app.ts.
   */
  feedRouter: Router;
  /** Comprobaciones para GET /health/ready. */
  readinessChecks: DependencyCheck[];
  /** Orígenes CORS permitidos. Si se omite, se calculan desde el entorno como antes. */
  allowedOrigins?: string[];
  /** Configuración de `trust proxy` para Express (`false` en desarrollo, `1` en Render). */
  trustProxy?: number | boolean;
  /** Activa o desactiva los limitadores de tasa en memoria (`true` por defecto). */
  rateLimitEnabled?: boolean;
  /** Proveedor de almacenamiento compartido (Supabase Storage en producción, memoria en tests). */
  storageProvider?: StorageProvider;
  /**
   * Caché de datos de referencia (catálogo institucional). Opcional: sin ella las rutas de
   * catálogos consultan PostgreSQL en cada solicitud, como antes de introducirla.
   */
  cache?: CacheProvider;
}

/**
 * Construye la aplicación Express sin abrir conexiones ni escuchar puertos.
 * El arranque del proceso (configuración, conexiones, puerto y apagado) está en bootstrap.ts.
 */
export function createApp(deps: AppDependencies): Application {
  const app: Application = express();
  const allowedOrigins = deps.allowedOrigins ?? resolveAllowedOrigins(process.env);
  const trustProxy = deps.trustProxy ?? (process.env.NODE_ENV === 'production' ? 1 : false);
  const rateLimitEnabled = deps.rateLimitEnabled ?? process.env.RATE_LIMIT_ENABLED !== 'false';

  app.set('trust proxy', trustProxy);

  // Middleware de seguridad Helmet
  app.use(helmet());

  // Observabilidad estructurada y propagación de x-request-id
  app.use(createApiLoggingMiddleware('social-unsch-api'));

  // Salud: fuera de /api/v1 y antes de CORS (la consulta la plataforma, no el navegador)
  app.use('/health', createHealthRouter(deps.readinessChecks, { cache: deps.cache }));

  // Documentación OpenAPI y Swagger UI pública (antes de CORS para consulta directa en navegador)
  app.get('/api/openapi.json', (_req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.status(200).json(getOpenApiDocument());
  });
  app.use(
    '/api/docs',
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          upgradeInsecureRequests: null,
        },
      },
    }),
    swaggerUi.serve,
    swaggerUi.setup(getOpenApiDocument(), {
      customSiteTitle: 'SOCIAL-UNSCH API — Documentación OpenAPI',
      swaggerOptions: { persistAuthorization: false },
    })
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        // Permitir peticiones sin cabecera de origen (como clientes REST, cURL, etc.)
        if (!origin) {
          return callback(null, true);
        }
        if (allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error('Bloqueado por la política de CORS de la aplicación.'));
      },
      credentials: true,
    })
  );

  // Habilitar el análisis de cuerpos JSON y formularios URL-encoded
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  app.use('/api/v1/auth', createAuthRouter({ rateLimitEnabled }));
  app.use('/api/v1/users', usersRoutes);
  // Punto de montaje reemplazable del radar (ADR-007)
  app.use(RADAR_MOUNT_PATH, deps.radar.router);
  // Punto de montaje reemplazable del feed (ADR-009)
  app.use('/api/v1/feed', deps.feedRouter);
  app.use('/api/v1/matchmaking', matchmakingRoutes);
  app.use('/api/v1/carpooling', carpoolingRoutes);
  app.use('/api/v1/catalogs', createCatalogsRouter({ cache: deps.cache }));
  app.use('/api/v1/chat', createChatRouter({ rateLimitEnabled }));
  app.use('/api/v1/media', createMediaRouter({ rateLimitEnabled, storage: deps.storageProvider }));
  app.use('/api/v1/marketplace', createMarketplaceRouter({ rateLimitEnabled }));
  app.use('/api/v1/wiki', createWikiRouter({ rateLimitEnabled }));

  // Middleware centralizado de manejo de errores (debe registrarse al final)
  app.use(errorMiddleware);

  return app;
}
