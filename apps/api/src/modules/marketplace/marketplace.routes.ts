import { Router } from 'express';
import { requireAuth, requireTermsAccepted } from '../../middlewares/auth.middleware';
import { createRateLimitMiddleware } from '../../middlewares/rate-limit.middleware';
import { rateLimitKeyByUser } from '../../shared/utils/query';
import { MarketplaceController } from './marketplace.controller';

export function createMarketplaceRouter(options: { rateLimitEnabled?: boolean } = {}): Router {
  const router = Router();
  const controller = new MarketplaceController();
  const rateLimitEnabled = options.rateLimitEnabled ?? true;

  const writeLimit = createRateLimitMiddleware({
    name: 'marketplace_write',
    enabled: rateLimitEnabled,
    windowMs: 10 * 60_000,
    max: 25,
    keyGenerator: rateLimitKeyByUser('mp-write'),
    message: 'Demasiadas operaciones en Marketplace en poco tiempo.',
  });

  router.get('/', requireAuth, requireTermsAccepted, controller.list);
  router.get('/:item_id', requireAuth, requireTermsAccepted, controller.detail);
  router.post('/', requireAuth, requireTermsAccepted, writeLimit, controller.create);
  router.patch('/:item_id', requireAuth, requireTermsAccepted, writeLimit, controller.update);
  router.delete('/:item_id', requireAuth, requireTermsAccepted, controller.remove);
  router.post('/:item_id/report', requireAuth, requireTermsAccepted, writeLimit, controller.report);

  return router;
}
