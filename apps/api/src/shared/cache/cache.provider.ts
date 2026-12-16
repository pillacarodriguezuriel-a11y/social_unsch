/**
 * Caché convencional de lectura (Cache-Aside / read-through) para datos de referencia.
 *
 * Distinción deliberada respecto de Redis en Campus Radar: allí Redis es el **sistema de registro**
 * del estado efímero (conjuntos de votos con TTL de 15 minutos), no una caché: si se vacía, el dato
 * desaparece y no puede reconstruirse desde PostgreSQL. Aquí, en cambio, Redis actúa como caché
 * propiamente dicha: toda entrada es reconstruible desde PostgreSQL, su pérdida solo cuesta latencia
 * y el sistema debe seguir sirviendo correctamente con la caché caída.
 *
 * Reglas de diseño:
 *  - La caché nunca es crítica. Cualquier fallo degrada a la consulta directa a PostgreSQL.
 *  - Arranque limpio (P-30): con `enableOfflineQueue: false`, emitir comandos mientras el cliente
 *    aún negocia TCP/TLS (`status !== 'ready'`) lanzaría error de escritura; el proveedor detecta
 *    ese estado transitorio y delega limpiamente al origen (`fallbacks`) sin disparar errores ni
 *    abrir en falso el cortacircuitos.
 *  - Protección frente a estampidas (single-flight): múltiples solicitudes concurrentes ante una
 *    clave fría comparten la misma promesa de carga contra PostgreSQL (`coalesced`).
 *  - Cortacircuitos: tras `failureThreshold` fallos consecutivos se omite la caché durante
 *    `openMs`, evitando sumar timeouts por solicitud cuando Redis queda inalcanzable.
 */

export type CacheStatus = 'active' | 'degraded' | 'disabled';
export type CircuitBreakerState = 'closed' | 'open';

export interface CacheMetricsSnapshot {
  hits: number;
  misses: number;
  /** Proporción hits / (hits + misses), o null si aún no se completaron lecturas de caché. */
  hitRatio: number | null;
  /** Solicitudes concurrentes absorbidas en memoria por protección single-flight. */
  coalesced: number;
  errors: number;
  /** Solicitudes servidas desde PostgreSQL por Redis no listo, fallo de red o cortacircuitos. */
  fallbacks: number;
  /** Solicitudes que omitieron consultar Redis por cortacircuitos abierto o caché desactivada. */
  bypassed: number;
  invalidations: number;
  circuitOpen: boolean;
  circuitState: CircuitBreakerState;
}

export interface CacheProvider {
  readonly driverName: 'redis' | 'disabled';
  readonly enabled: boolean;
  /** TTL aplicado a las entradas nuevas, en segundos. */
  readonly ttlSeconds: number;
  /** Estado agregado seguro para observabilidad operativa (GET /health/cache). */
  status(): CacheStatus;
  /**
   * Devuelve el valor cacheado o lo calcula con `loader` y lo guarda.
   * Nunca propaga errores de la caché: ante cualquier fallo ejecuta `loader`.
   */
  readThrough<T>(key: string, loader: () => Promise<T>): Promise<T>;
  /** Borra las claves indicadas. No falla si la caché no está disponible. */
  invalidate(...keys: string[]): Promise<void>;
  metrics(): CacheMetricsSnapshot;
  resetMetrics(): void;
}

/** Cliente mínimo que necesita la caché; lo cumple `ioredis`. */
export interface CacheRedisClient {
  readonly status?: string;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: 'EX', ttlSeconds: number): Promise<unknown>;
  del(...keys: string[]): Promise<unknown>;
  once?(event: string, listener: (...args: unknown[]) => void): unknown;
  off?(event: string, listener: (...args: unknown[]) => void): unknown;
}

export const DEFAULT_CATALOG_CACHE_TTL_SECONDS = 300;
export const DEFAULT_CACHE_FAILURE_THRESHOLD = 3;
export const DEFAULT_CACHE_OPEN_MS = 10_000;
export const DEFAULT_REDIS_READY_WAIT_MS = 1_500;

/**
 * Espera de forma acotada a que un cliente `ioredis` alcance `status === 'ready'`.
 * Nunca lanza excepciones: devuelve `false` si Redis falla o vence el tiempo límite, permitiendo
 * que la API arranque degradada pero operativa respaldada por PostgreSQL.
 */
export function waitForRedisReady(
  client: Pick<CacheRedisClient, 'status' | 'once' | 'off'> | null | undefined,
  timeoutMs: number = DEFAULT_REDIS_READY_WAIT_MS
): Promise<boolean> {
  if (!client || typeof client.status !== 'string') {
    return Promise.resolve(true);
  }
  if (client.status === 'ready') {
    return Promise.resolve(true);
  }
  if (client.status === 'end' || typeof client.once !== 'function') {
    return Promise.resolve(false);
  }

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ready: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      client.off?.('ready', onReady);
      client.off?.('error', onFail);
      client.off?.('close', onFail);
      client.off?.('end', onFail);
      resolve(ready);
    };
    const onReady = () => finish(true);
    const onFail = () => finish(false);
    const timer = setTimeout(() => finish(false), timeoutMs);
    timer.unref?.();

    client.once!('ready', onReady);
    client.once!('error', onFail);
    client.once!('close', onFail);
    client.once!('end', onFail);
  });
}

export interface RedisCacheOptions {
  client: CacheRedisClient;
  ttlSeconds?: number;
  failureThreshold?: number;
  openMs?: number;
  now?: () => number;
}

export class RedisCacheProvider implements CacheProvider {
  public readonly driverName = 'redis' as const;
  public readonly enabled = true;
  public readonly ttlSeconds: number;

  private readonly client: CacheRedisClient;
  private readonly failureThreshold: number;
  private readonly openMs: number;
  private readonly now: () => number;
  private readonly inflight = new Map<string, Promise<unknown>>();

  private consecutiveFailures = 0;
  private openUntil = 0;
  private hits = 0;
  private misses = 0;
  private coalesced = 0;
  private errors = 0;
  private fallbacks = 0;
  private bypassed = 0;
  private invalidations = 0;

  constructor(options: RedisCacheOptions) {
    this.client = options.client;
    this.ttlSeconds = options.ttlSeconds ?? DEFAULT_CATALOG_CACHE_TTL_SECONDS;
    this.failureThreshold = options.failureThreshold ?? DEFAULT_CACHE_FAILURE_THRESHOLD;
    this.openMs = options.openMs ?? DEFAULT_CACHE_OPEN_MS;
    this.now = options.now ?? Date.now;
  }

  private circuitOpen(): boolean {
    return this.now() < this.openUntil;
  }

  private isClientReady(): boolean {
    return typeof this.client.status !== 'string' || this.client.status === 'ready';
  }

  public status(): CacheStatus {
    return this.circuitOpen() || !this.isClientReady() ? 'degraded' : 'active';
  }

  private recordFailure(): void {
    this.errors += 1;
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= this.failureThreshold) {
      this.openUntil = this.now() + this.openMs;
      this.consecutiveFailures = 0;
    }
  }

  private recordSuccess(): void {
    this.consecutiveFailures = 0;
  }

  private runSingleFlight<T>(key: string, task: () => Promise<T>): Promise<T> {
    const existing = this.inflight.get(key) as Promise<T> | undefined;
    if (existing) {
      this.coalesced += 1;
      return existing;
    }
    const promise = (async () => {
      try {
        return await task();
      } finally {
        this.inflight.delete(key);
      }
    })();
    this.inflight.set(key, promise);
    return promise;
  }

  async readThrough<T>(key: string, loader: () => Promise<T>): Promise<T> {
    const existing = this.inflight.get(key) as Promise<T> | undefined;
    if (existing) {
      this.coalesced += 1;
      return existing;
    }

    if (this.circuitOpen()) {
      this.bypassed += 1;
      this.fallbacks += 1;
      return this.runSingleFlight(key, loader);
    }

    if (!this.isClientReady()) {
      this.fallbacks += 1;
      return this.runSingleFlight(key, loader);
    }

    let raw: string | null = null;
    try {
      raw = await this.client.get(key);
      this.recordSuccess();
    } catch {
      this.recordFailure();
      this.fallbacks += 1;
      return this.runSingleFlight(key, loader);
    }

    if (raw !== null) {
      try {
        const parsed = JSON.parse(raw) as T;
        this.hits += 1;
        return parsed;
      } catch {
        // Entrada corrupta: se trata como fallo de caché y se regenera.
        this.errors += 1;
      }
    }

    const pendingAfterGet = this.inflight.get(key) as Promise<T> | undefined;
    if (pendingAfterGet) {
      this.coalesced += 1;
      return pendingAfterGet;
    }

    this.misses += 1;
    return this.runSingleFlight(key, async () => {
      const value = await loader();
      if (this.isClientReady()) {
        try {
          await this.client.set(key, JSON.stringify(value), 'EX', this.ttlSeconds);
          this.recordSuccess();
        } catch {
          this.recordFailure();
        }
      }
      return value;
    });
  }

  async invalidate(...keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    if (!this.isClientReady()) {
      return;
    }
    try {
      await this.client.del(...keys);
      this.invalidations += 1;
      this.recordSuccess();
    } catch {
      this.recordFailure();
    }
  }

  metrics(): CacheMetricsSnapshot {
    const total = this.hits + this.misses;
    const isOpen = this.circuitOpen();
    return {
      hits: this.hits,
      misses: this.misses,
      hitRatio: total > 0 ? Number((this.hits / total).toFixed(6)) : null,
      coalesced: this.coalesced,
      errors: this.errors,
      fallbacks: this.fallbacks,
      bypassed: this.bypassed,
      invalidations: this.invalidations,
      circuitOpen: isOpen,
      circuitState: isOpen ? 'open' : 'closed',
    };
  }

  resetMetrics(): void {
    this.hits = 0;
    this.misses = 0;
    this.coalesced = 0;
    this.errors = 0;
    this.fallbacks = 0;
    this.bypassed = 0;
    this.invalidations = 0;
  }
}

/** Caché desactivada: todas las lecturas van a PostgreSQL. Permite medir el escenario base. */
export class DisabledCacheProvider implements CacheProvider {
  public readonly driverName = 'disabled' as const;
  public readonly enabled = false;
  public readonly ttlSeconds = 0;
  private bypassed = 0;
  private fallbacks = 0;

  public status(): CacheStatus {
    return 'disabled';
  }

  async readThrough<T>(_key: string, loader: () => Promise<T>): Promise<T> {
    this.bypassed += 1;
    this.fallbacks += 1;
    return loader();
  }

  async invalidate(): Promise<void> {
    /* sin caché no hay nada que invalidar */
  }

  metrics(): CacheMetricsSnapshot {
    return {
      hits: 0,
      misses: 0,
      hitRatio: null,
      coalesced: 0,
      errors: 0,
      fallbacks: this.fallbacks,
      bypassed: this.bypassed,
      invalidations: 0,
      circuitOpen: false,
      circuitState: 'closed',
    };
  }

  resetMetrics(): void {
    this.bypassed = 0;
    this.fallbacks = 0;
  }
}

/** Lee el TTL del entorno con límites razonables (1 s a 24 h). */
export function resolveCatalogCacheTtl(raw: string | undefined): number {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 86_400) return DEFAULT_CATALOG_CACHE_TTL_SECONDS;
  return value;
}

/** `CACHE_ENABLED=false` desactiva la caché; cualquier otro valor (o su ausencia) la activa. */
export function cacheEnabledFromEnv(env: Record<string, string | undefined>): boolean {
  return (env.CACHE_ENABLED ?? '').trim().toLowerCase() !== 'false';
}
