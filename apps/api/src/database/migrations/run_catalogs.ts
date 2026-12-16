import { loadCatalogs } from './load_catalogs';
import { pool } from '../../config/database';
import { createRedisClient } from '../../config/redis';
import { CATALOG_CACHE_KEYS } from '../../modules/catalogs/catalogs.cache';
import { DEFAULT_LOCAL_REDIS_URL } from '../../config/redis';
import { cacheEnabledFromEnv, waitForRedisReady } from '../../shared/cache/cache.provider';

/**
 * Invalida la caché del catálogo institucional tras escribir los datos de referencia.
 *
 * Sin esto, un cambio de facultades o escuelas tardaría hasta un TTL completo en verse. La
 * invalidación es de mejor esfuerzo: si Redis no responde, el cargador no falla, porque el dato
 * autoritativo ya quedó escrito en PostgreSQL y la caché expira por sí sola.
 */
async function invalidateCatalogCacheBestEffort(): Promise<string> {
  if (!cacheEnabledFromEnv(process.env)) return 'omitida (CACHE_ENABLED=false)';
  const url = process.env.REDIS_URL || DEFAULT_LOCAL_REDIS_URL;
  const client = createRedisClient(url);
  try {
    const ready = await waitForRedisReady(client);
    if (!ready) {
      return 'no se pudo conectar a Redis a tiempo; las entradas expirarán por TTL';
    }
    await client.del(...CATALOG_CACHE_KEYS);
    return `claves invalidadas: ${CATALOG_CACHE_KEYS.join(', ')}`;
  } catch (error) {
    return `no se pudo invalidar (${(error as Error).message}); las entradas expirarán por TTL`;
  } finally {
    await client.quit().catch(() => client.disconnect());
  }
}

async function main() {
  console.log('=== SOCIAL-UNSCH: CARGA DE CATÁLOGOS OPERATIVOS ===');
  try {
    const result = await loadCatalogs();
    console.log('[Éxito] Catálogos cargados correctamente:', result);
    console.log('[Caché]', await invalidateCatalogCacheBestEffort());
  } catch (error) {
    console.error('[Fallo Crítico]: Error al cargar los catálogos.');
    process.exitCode = 1;
  } finally {
    await pool.end().catch(() => {});
  }
}

main();
