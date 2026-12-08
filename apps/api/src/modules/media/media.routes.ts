import express, { Router } from 'express';
import { requireAuth, requireTermsAccepted } from '../../middlewares/auth.middleware';
import { createRateLimitMiddleware } from '../../middlewares/rate-limit.middleware';
import { rateLimitKeyByUser } from '../../shared/utils/query';
import { StorageProvider } from '../../shared/storage/storage.provider';
import { MediaController } from './media.controller';
import { MediaRepository } from './media.repository';
import { MediaService } from './media.service';

export interface MediaRouterOptions {
  storage?: StorageProvider;
  rateLimitEnabled?: boolean;
}

export function createMediaRouter(options: MediaRouterOptions = {}): Router {
  const router = Router();
  const service = new MediaService(new MediaRepository(), options.storage);
  const controller = new MediaController(service);
  const rateLimitEnabled = options.rateLimitEnabled ?? true;

  const uploadRateLimit = createRateLimitMiddleware({
    name: 'media_upload',
    enabled: rateLimitEnabled,
    windowMs: 5 * 60_000,
    max: 30,
    keyGenerator: rateLimitKeyByUser('media-up'),
    message: 'Demasiadas subidas de archivos en poco tiempo. Espera unos minutos.',
  });

  router.get('/quota', requireAuth, requireTermsAccepted, controller.getQuota);
  router.post('/reserve', requireAuth, requireTermsAccepted, uploadRateLimit, controller.reserve);
  router.put(
    '/:media_id/content',
    requireAuth,
    requireTermsAccepted,
    uploadRateLimit,
    express.raw({ type: () => true, limit: '11mb' }),
    controller.uploadContent
  );
  router.get('/:media_id/url', requireAuth, requireTermsAccepted, controller.getUrl);
  // Acepta Bearer token o firma HMAC temporal ?sig= para renderizado seguro en <img> y descargas
  router.get('/:media_id/content', controller.getContent);
  router.delete('/:media_id', requireAuth, requireTermsAccepted, controller.deleteMedia);

  return router;
}
