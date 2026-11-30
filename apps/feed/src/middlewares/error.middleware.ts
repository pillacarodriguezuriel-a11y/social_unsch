import { Request, Response, NextFunction } from 'express';
import { FeedError } from '@social-unsch/feed-domain';

export function errorMiddleware(err: Error, req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) {
    next(err);
    return;
  }

  if (!res.locals) res.locals = {};

  if (err instanceof FeedError) {
    res.locals.errorCode = err.errorCode;
    res.status(err.statusCode).json({
      error: true,
      message: err.message,
      code: err.errorCode,
    });
    return;
  }

  if (err instanceof SyntaxError && (err as any).status === 400 && 'body' in err) {
    res.locals.errorCode = 'ERR_VALIDATION_INVALID_FIELDS';
    res.status(400).json({
      error: true,
      message: 'El cuerpo JSON de la solicitud está malformado.',
      code: 'ERR_VALIDATION_INVALID_FIELDS',
    });
    return;
  }

  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      service: 'social-unsch-feed',
      level: 'error',
      requestId: req?.headers?.['x-request-id'],
      errorName: err?.name || 'Error',
      message: err?.message || 'Error inesperado',
    })
  );
  res.locals.errorCode = 'ERR_SERVER_INTERNAL_ERROR';
  res.status(500).json({
    error: true,
    message: 'Ha ocurrido un error interno en el servidor. Inténtelo más tarde.',
    code: 'ERR_SERVER_INTERNAL_ERROR',
  });
}
