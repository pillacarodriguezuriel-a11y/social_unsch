import { Request, Response, NextFunction } from 'express';
import { RadarError } from '@social-unsch/radar-domain';

export class RadarAppError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: string
  ) {
    super(message);
    this.name = 'RadarAppError';
  }
}

/**
 * Middleware centralizado de errores para Radar.
 * Garantiza respuestas JSON con el formato canónico ErrorResponseSchema sin filtrar datos sensibles.
 */
export function errorMiddleware(
  err: any,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (!res.locals) res.locals = {};

  if (err instanceof RadarError) {
    res.locals.errorCode = err.errorCode;
    res.status(err.statusCode).json({
      error: true,
      message: err.message,
      code: err.errorCode,
    });
    return;
  }

  if (err instanceof SyntaxError && (err as { status?: unknown }).status === 400 && 'body' in err) {
    res.locals.errorCode = 'ERR_VALIDATION_INVALID_FIELDS';
    res.status(400).json({
      error: true,
      message: 'El cuerpo JSON de la solicitud está malformado.',
      code: 'ERR_VALIDATION_INVALID_FIELDS',
    });
    return;
  }

  const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
  const code = typeof err?.code === 'string' ? err.code : 'ERR_SERVER_INTERNAL_ERROR';
  const message = err?.message || 'Error no controlado en el servicio Radar.';

  res.locals.errorCode = code;

  if (statusCode >= 500) {
    console.error(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        service: 'social-unsch-radar',
        level: 'error',
        requestId: req?.headers?.['x-request-id'],
        code,
        message,
      })
    );
  }

  res.status(statusCode).json({
    error: true,
    message: statusCode >= 500 ? 'Error interno del servidor. Por favor, intente más tarde.' : message,
    code,
  });
}
