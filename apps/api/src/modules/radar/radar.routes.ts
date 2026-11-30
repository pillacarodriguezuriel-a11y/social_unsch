import { RequestHandler, Router } from 'express';
import { RadarController } from './radar.controller';
import { requireAuth, requireTermsAccepted } from '../../middlewares/auth.middleware';
import { createRateLimitMiddleware, resolveRateLimitMax } from '../../middlewares/rate-limit.middleware';

export interface RadarRouterOptions {
  rateLimitEnabled?: boolean;
  reportMax?: number;
  reportWindowMs?: number;
}

/**
 * Rutas locales del Campus Radar. Exigen autenticación, aceptación de términos
 * y limitación de tasa en el envío de reportes.
 */
export function createRadarRouter(
  controller: RadarController,
  authGuard: RequestHandler = requireAuth,
  options: RadarRouterOptions = {}
): Router {
  const router = Router();
  const reportLimiter = createRateLimitMiddleware({
    name: 'radar-report',
    windowMs: options.reportWindowMs ?? 5 * 60 * 1000,
    max: options.reportMax ?? resolveRateLimitMax(process.env.RATE_LIMIT_RADAR_MAX, 30),
    message: 'Has enviado demasiados reportes al Campus Radar en poco tiempo. Espera unos minutos.',
    enabled: options.rateLimitEnabled ?? process.env.RATE_LIMIT_ENABLED !== 'false',
    keyGenerator: (req) => (req.user?.user_id ? `user:${req.user.user_id}` : `ip:${req.ip || 'unknown'}`),
  });

  router.get('/status', authGuard, requireTermsAccepted, controller.getStatus);
  router.post('/report', authGuard, requireTermsAccepted, reportLimiter, controller.submitReport);
  return router;
}
