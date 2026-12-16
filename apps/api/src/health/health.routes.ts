import { Request, Response, Router } from 'express';
import { CacheProvider } from '../shared/cache/cache.provider';

/**
 * Comprobaciones de salud.
 *
 * GET /health/live  → 200 si el proceso atiende solicitudes. No consulta dependencias.
 * GET /health/ready → estado de las dependencias:
 *   - 200 "ready"     todas responden;
 *   - 200 "degraded"  falla una dependencia no crítica (Redis/radar): el resto de la API funciona;
 *   - 503 "unavailable" falla una dependencia crítica (PostgreSQL).
 * GET /health/cache → contadores de la caché de datos de referencia (aciertos, fallos, errores,
 *   omisiones por cortacircuitos). Solo números y el nombre del controlador: ni claves ni valores.
 * Las respuestas solo indican "up"/"down": sin mensajes de error, URLs ni credenciales.
 */

export interface DependencyCheck {
  name: string;
  /** Crítica: sin ella la mayoría de las rutas fallan. */
  critical: boolean;
  check: () => Promise<boolean>;
}

export const DEFAULT_CHECK_TIMEOUT_MS = 2000;

async function runCheck(dep: DependencyCheck, timeoutMs: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  try {
    return await Promise.race([dep.check().catch(() => false), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface HealthRouterOptions {
  timeoutMs?: number;
  /** Caché de datos de referencia, para exponer sus contadores en GET /health/cache. */
  cache?: CacheProvider;
}

export function createHealthRouter(
  checks: DependencyCheck[],
  options: number | HealthRouterOptions = {}
): Router {
  const resolved: HealthRouterOptions = typeof options === 'number' ? { timeoutMs: options } : options;
  const timeoutMs = resolved.timeoutMs ?? DEFAULT_CHECK_TIMEOUT_MS;
  const router = Router();

  router.get('/live', (_req: Request, res: Response) => {
    res.status(200).json({ status: 'ok' });
  });

  router.get('/ready', async (_req: Request, res: Response) => {
    const results = await Promise.all(checks.map(async (dep) => ({ dep, up: await runCheck(dep, timeoutMs) })));
    const criticalDown = results.some((r) => r.dep.critical && !r.up);
    const anyDown = results.some((r) => !r.up);
    const status = criticalDown ? 'unavailable' : anyDown ? 'degraded' : 'ready';
    res
      .status(criticalDown ? 503 : 200)
      .set('Cache-Control', 'no-store')
      .json({
        status,
        checks: Object.fromEntries(results.map((r) => [r.dep.name, r.up ? 'up' : 'down'])),
      });
  });

  router.get('/cache', (_req: Request, res: Response) => {
    const cache = resolved.cache;
    res
      .status(200)
      .set('Cache-Control', 'no-store')
      .json({
        status: cache?.status() ?? 'disabled',
        driver: cache?.driverName ?? 'disabled',
        enabled: cache?.enabled ?? false,
        ttlSeconds: cache?.ttlSeconds ?? 0,
        metrics: cache?.metrics() ?? {
          hits: 0,
          misses: 0,
          hitRatio: null,
          coalesced: 0,
          errors: 0,
          fallbacks: 0,
          bypassed: 0,
          invalidations: 0,
          circuitOpen: false,
          circuitState: 'closed',
        },
      });
  });

  return router;
}
