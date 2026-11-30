import { Request, Response, NextFunction, RequestHandler } from 'express';

export interface RateLimitOptions {
  /** Identificador lógico del limitador para mensajes y claves internas. */
  name: string;
  /** Ventana temporal en milisegundos. */
  windowMs: number;
  /** Máximo de solicitudes permitidas por clave dentro de la ventana. */
  max: number;
  /** Mensaje devuelto cuando se excede el límite. */
  message: string;
  /** Función para derivar la clave de rate limit desde la solicitud. */
  keyGenerator?: (req: Request) => string;
  /** Límite máximo de entradas en memoria para evitar crecimiento sin cota (plan gratuito 512 MB). */
  maxEntries?: number;
  /** Permite desactivar el límite explícitamente (por ejemplo, en benchmarks locales controlados). */
  enabled?: boolean;
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export interface RateLimiterMiddleware extends RequestHandler {
  reset(): void;
}

const DEFAULT_MAX_ENTRIES = 10_000;

/**
 * Limitador de tasa en memoria acotado (sin consumo de comandos en Upstash Free).
 *
 * Limitación conocida: el contador vive por proceso; se reinicia tras un spin-down
 * o redespliegue de Render Free y no se comparte si se escalara a múltiples réplicas.
 */
export function createRateLimitMiddleware(options: RateLimitOptions): RateLimiterMiddleware {
  const store = new Map<string, RateLimitBucket>();
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const enabled = options.enabled ?? true;
  const keyGenerator = options.keyGenerator ?? ((req: Request) => `ip:${req.ip || 'unknown'}`);

  const pruneExpired = (now: number) => {
    for (const [key, bucket] of store.entries()) {
      if (bucket.resetAt <= now) {
        store.delete(key);
      }
    }
    // Si aún supera maxEntries, expulsar las entradas más antiguas (orden de inserción de Map)
    while (store.size >= maxEntries) {
      const oldestKey = store.keys().next().value;
      if (oldestKey === undefined) break;
      store.delete(oldestKey);
    }
  };

  const middleware = (req: Request, res: Response, next: NextFunction): void => {
    if (!enabled) {
      next();
      return;
    }

    const now = Date.now();
    const key = keyGenerator(req);
    const existing = store.get(key);

    let bucket: RateLimitBucket;
    if (!existing || existing.resetAt <= now) {
      if (!existing && store.size >= maxEntries) {
        pruneExpired(now);
      }
      bucket = { count: 1, resetAt: now + options.windowMs };
      store.set(key, bucket);
    } else {
      existing.count += 1;
      bucket = existing;
    }

    const remaining = Math.max(0, options.max - bucket.count);
    const resetSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));

    res.setHeader('RateLimit-Limit', String(options.max));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(resetSeconds));

    if (bucket.count > options.max) {
      res.setHeader('Retry-After', String(resetSeconds));
      if (!res.locals) res.locals = {};
      res.locals.errorCode = 'ERR_RATE_LIMIT_EXCEEDED';
      res.status(429).json({
        error: true,
        message: options.message,
        code: 'ERR_RATE_LIMIT_EXCEEDED',
      });
      return;
    }

    next();
  };

  middleware.reset = () => {
    store.clear();
  };

  return middleware;
}

export function resolveRateLimitMax(raw: string | undefined, fallback: number): number {
  if (!raw || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : fallback;
}
