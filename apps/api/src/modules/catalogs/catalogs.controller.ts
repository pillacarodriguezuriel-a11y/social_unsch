import { Request, Response, NextFunction } from 'express';
import { pool } from '../../config/database';
import { CacheProvider, DisabledCacheProvider } from '../../shared/cache/cache.provider';
import { CATALOG_CACHE_KEY_ALL, CATALOG_CACHE_KEY_SCHOOLS } from './catalogs.cache';

const FACULTIES_QUERY = 'SELECT id, name, abbreviation FROM faculties ORDER BY id ASC';
const SCHOOLS_QUERY = 'SELECT id, faculty_id, name, code FROM professional_schools ORDER BY name ASC';
const PAVILIONS_QUERY = 'SELECT code, name FROM campus_pavilions ORDER BY code ASC';

export interface CatalogsControllerOptions {
  cache?: CacheProvider;
  /** Permite inyectar un doble de pool en pruebas sin tocar la conexión real. */
  db?: Pick<typeof pool, 'query'>;
}

/**
 * Catálogo institucional: facultades, escuelas profesionales y pabellones.
 *
 * Es el candidato natural a caché convencional del sistema: datos de referencia de muy baja
 * tasa de cambio (se actualizan al ejecutar `db:catalogs`), leídos en cada carga de /register
 * y /settings, y reconstruibles por completo desde PostgreSQL. La caché es siempre opcional:
 * si Redis no responde, estas rutas siguen sirviendo desde PostgreSQL.
 */
export class CatalogsController {
  private readonly cache: CacheProvider;
  private readonly db: Pick<typeof pool, 'query'>;

  constructor(options: CatalogsControllerOptions = {}) {
    this.cache = options.cache ?? new DisabledCacheProvider();
    this.db = options.db ?? pool;
  }

  /**
   * GET /api/v1/catalogs
   * Retorna el catálogo unificado de facultades, escuelas profesionales y pabellones
   * persistidos en la base de datos con sus identificadores reales.
   */
  getCatalogs = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.cache.readThrough(CATALOG_CACHE_KEY_ALL, async () => {
        const [facultiesRes, schoolsRes, pavilionsRes] = await Promise.all([
          this.db.query(FACULTIES_QUERY),
          this.db.query(SCHOOLS_QUERY),
          this.db.query(PAVILIONS_QUERY),
        ]);
        return {
          faculties: facultiesRes.rows,
          schools: schoolsRes.rows,
          pavilions: pavilionsRes.rows,
        };
      });

      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };

  /**
   * GET /api/v1/catalogs/schools
   * Retorna exclusivamente las escuelas profesionales con sus IDs reales.
   */
  getSchools = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.cache.readThrough(CATALOG_CACHE_KEY_SCHOOLS, async () => {
        const schoolsRes = await this.db.query(SCHOOLS_QUERY);
        return schoolsRes.rows;
      });

      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };
}
