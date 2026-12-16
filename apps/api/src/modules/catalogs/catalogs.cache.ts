import { CacheProvider } from '../../shared/cache/cache.provider';

/**
 * Claves de la caché del catálogo institucional.
 *
 * El sufijo `v1` permite invalidar en bloque ante un cambio de forma de la respuesta: basta subir
 * la versión para que las entradas antiguas queden huérfanas y expiren por TTL.
 */
export const CATALOG_CACHE_KEY_ALL = 'cache:catalogs:v1:all';
export const CATALOG_CACHE_KEY_SCHOOLS = 'cache:catalogs:v1:schools';
export const CATALOG_CACHE_KEYS = [CATALOG_CACHE_KEY_ALL, CATALOG_CACHE_KEY_SCHOOLS] as const;

/**
 * Invalidación explícita. La ejecuta el cargador de catálogos (`npm run db:catalogs`) tras
 * escribir facultades, escuelas y pabellones, de modo que un cambio en los datos de referencia
 * se refleje en la siguiente lectura y no al cabo del TTL.
 */
export async function invalidateCatalogCache(cache: CacheProvider): Promise<void> {
  await cache.invalidate(...CATALOG_CACHE_KEYS);
}
