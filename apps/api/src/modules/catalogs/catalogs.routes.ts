import { Router } from 'express';
import { CatalogsController, CatalogsControllerOptions } from './catalogs.controller';

/**
 * Router de catálogos. Recibe la caché por inyección desde la composición del proceso
 * (`composition.ts`); sin ella se comporta exactamente como antes, consultando PostgreSQL.
 */
export function createCatalogsRouter(options: CatalogsControllerOptions = {}): Router {
  const router = Router();
  const catalogsController = new CatalogsController(options);

  // Rutas públicas de consulta de catálogos persistidos
  router.get('/', catalogsController.getCatalogs);
  router.get('/schools', catalogsController.getSchools);

  return router;
}

export default createCatalogsRouter();
