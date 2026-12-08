import { Router } from 'express';
import { requireAuth, requireTermsAccepted } from '../../middlewares/auth.middleware';
import { createRateLimitMiddleware } from '../../middlewares/rate-limit.middleware';
import { WikiController } from './wiki.controller';

export function createWikiRouter(options: { rateLimitEnabled?: boolean } = {}): Router {
  const router = Router();
  const controller = new WikiController();
  const rateLimitEnabled = options.rateLimitEnabled ?? true;

  const writeLimit = createRateLimitMiddleware({
    enabled: rateLimitEnabled,
    windowMs: 10 * 60_000,
    maxRequests: 30,
    keyGenerator: (req) => `wiki-write:${req.user?.user_id ?? req.ip}`,
    message: 'Demasiadas operaciones en Wiki-Files en poco tiempo.',
  });

  router.get('/credits', requireAuth, requireTermsAccepted, controller.getCredits);
  router.get('/files', requireAuth, requireTermsAccepted, controller.listFiles);
  router.post('/files', requireAuth, requireTermsAccepted, writeLimit, controller.createFile);
  router.post('/files/:file_id/download', requireAuth, requireTermsAccepted, writeLimit, controller.downloadFile);
  router.patch('/files/:file_id', requireAuth, requireTermsAccepted, writeLimit, controller.updateFile);
  router.delete('/files/:file_id', requireAuth, requireTermsAccepted, controller.deleteFile);
  router.post('/files/:file_id/vote', requireAuth, requireTermsAccepted, controller.toggleVote);

  return router;
}
