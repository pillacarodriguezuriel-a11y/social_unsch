import { Request, Response, NextFunction } from 'express';
import { AppError } from '../shared/errors/AppError';
import { FeedError } from '@social-unsch/feed-domain';
import { RadarError } from '@social-unsch/radar-domain';
import { ZodError } from 'zod';

/**
 * Middleware centralizado de manejo de errores.
 * Captura AppError, FeedError, RadarError, ZodError, JSON malformado y fallos internos,
 * evitando filtrar secretos o cadenas de conexión en respuestas y registros.
 */
export function errorMiddleware(
  err: Error,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (!res.locals) res.locals = {};

  if (err instanceof AppError || err instanceof FeedError || err instanceof RadarError) {
    res.locals.errorCode = err.errorCode;
    res.status(err.statusCode).json({
      error: true,
      message: err.message,
      code: err.errorCode,
    });
    return;
  }

  // JSON malformado emitido por express.json()
  if (err instanceof SyntaxError && (err as any).status === 400 && 'body' in err) {
    res.locals.errorCode = 'ERR_VALIDATION_INVALID_FIELDS';
    res.status(400).json({
      error: true,
      message: 'El cuerpo JSON de la solicitud está malformado.',
      code: 'ERR_VALIDATION_INVALID_FIELDS',
    });
    return;
  }

  // Manejo de errores de validación de esquemas (ZodError)
  if (err instanceof ZodError) {
    const firstIssue = err.issues[0];
    const message = firstIssue
      ? `${firstIssue.path.join('.')}: ${firstIssue.message}`
      : 'Error de validación en los datos provistos.';

    res.locals.errorCode = 'ERR_VALIDATION_INVALID_FIELDS';
    res.status(400).json({
      error: true,
      message,
      code: 'ERR_VALIDATION_INVALID_FIELDS',
    });
    return;
  }

  // Registrar solo metadatos seguros (sin headers, body, ni objetos de conexión completos)
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      service: 'social-unsch-api',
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
