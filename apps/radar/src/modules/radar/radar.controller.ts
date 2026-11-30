import { Request, Response, NextFunction } from 'express';
import { RadarHttpHandlers, RadarService } from '@social-unsch/radar-domain';

/**
 * Adaptador Express del servicio Radar independiente.
 * Comparte toda la validación, consenso y respuestas con `apps/api` vía `@social-unsch/radar-domain`.
 */
export class RadarController {
  private readonly handlers: RadarHttpHandlers;

  constructor(radarService: RadarService) {
    this.handlers = new RadarHttpHandlers(radarService);
  }

  getStatus = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.handlers.getStatus();
      res.status(result.status).json(result.body);
    } catch (error) {
      next(error);
    }
  };

  submitReport = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.handlers.submitReport({
        body: req.body,
        userId: req.user?.userId,
      });
      if (result.status >= 400 && (result.body as any)?.code) {
        res.locals.errorCode = (result.body as any).code;
      }
      res.status(result.status).json(result.body);
    } catch (error) {
      next(error);
    }
  };
}
