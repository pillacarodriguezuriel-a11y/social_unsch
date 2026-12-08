import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken } from '../../config/jwt';
import { getAuthenticatedUserId } from '../../middlewares/auth.middleware';
import { parseOrThrow } from '../../shared/errors/AppError';
import { MediaService } from './media.service';
import { mediaIdParamSchema, reserveMediaSchema } from './media.validators';

function sanitizeDownloadFilename(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120) || 'archivo';
}

export class MediaController {
  constructor(private readonly mediaService: MediaService = new MediaService()) {}

  getQuota = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const data = await this.mediaService.getQuotaSummary(userId);
      res.status(200).json({ data });
    } catch (error) {
      next(error);
    }
  };

  reserve = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const parsed = parseOrThrow(reserveMediaSchema, req.body);
      const data = await this.mediaService.reserveUpload({
        ownerId: userId,
        purpose: parsed.purpose,
        originalFilename: parsed.original_filename,
        declaredSizeBytes: parsed.declared_size_bytes,
      });
      res.status(201).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };

  uploadContent = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const mediaId = parseOrThrow(mediaIdParamSchema, req.params.media_id);
      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const data = await this.mediaService.uploadAndFinalize({ mediaId, ownerId: userId, buffer });
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  };

  getUrl = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const mediaId = parseOrThrow(mediaIdParamSchema, req.params.media_id);
      const data = await this.mediaService.resolveSignedUrlById(mediaId);
      res.status(200).json({ data });
    } catch (error) {
      next(error);
    }
  };

  getContent = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const mediaId = parseOrThrow(mediaIdParamSchema, req.params.media_id);
      let authenticatedUserId: string | undefined;
      const authHeader = req.headers.authorization;
      if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
        try {
          const payload = verifyAccessToken(authHeader.slice(7).trim());
          if (payload?.user_id && payload.has_accepted_terms === true) {
            authenticatedUserId = payload.user_id;
          }
        } catch {
          // Intentar validar con firma temporal ?sig=
        }
      }

      const sig = typeof req.query.sig === 'string' ? req.query.sig : undefined;
      const content = await this.mediaService.readContent({ mediaId, authenticatedUserId, sig });

      res.setHeader('Content-Type', content.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      // Permitir incrustación de imágenes firmadas desde el frontend en Vercel (otro origen)
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader(
        'Content-Disposition',
        `${content.disposition}; filename="${sanitizeDownloadFilename(content.originalFilename)}"`
      );
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.status(200).send(content.buffer);
    } catch (error) {
      next(error);
    }
  };

  deleteMedia = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const mediaId = parseOrThrow(mediaIdParamSchema, req.params.media_id);
      const result = await this.mediaService.deleteMedia(mediaId, userId);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  };
}
