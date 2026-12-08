import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken, TokenPayload } from '../config/jwt';
import { AppError } from '../shared/errors/AppError';

// Extender la interfaz Request de Express de forma global o local para soportar req.user
declare global {
  namespace Express {
    interface Request {
      user?: TokenPayload;
    }
  }
}

/**
 * Middleware de seguridad (AuthGuard) que protege rutas autenticadas.
 * Verifica la existencia y firma del Bearer token en el header Authorization.
 */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader) {
      throw new AppError(
        'Acceso denegado. No se proporcionó un token de autorización.',
        401,
        'ERR_AUTH_TOKEN_MISSING'
      );
    }

    // Verificar formato 'Bearer <token>'
    const parts = authHeader.split(' ');
    if (parts.length !== 2 || parts[0] !== 'Bearer') {
      throw new AppError(
        'El formato del token de autorización no es válido. Utilice Bearer [token].',
        401,
        'ERR_AUTH_INVALID_TOKEN'
      );
    }

    const token = parts[1];

    try {
      // Verificar firma del token JWT utilizando la llave pública (algoritmo RS256)
      const decodedPayload = verifyAccessToken(token);

      if (!decodedPayload || typeof decodedPayload !== 'object' || typeof decodedPayload.user_id !== 'string') {
        throw new AppError(
          'El token provisto es inválido o no contiene una identidad de usuario válida.',
          401,
          'ERR_AUTH_INVALID_TOKEN'
        );
      }

      // Adjuntar el payload decodificado directamente al contexto de la solicitud
      req.user = decodedPayload;

      next();
    } catch (jwtError: any) {
      if (jwtError instanceof AppError) {
        throw jwtError;
      }
      // Manejar de forma explícita los errores generados por la librería jsonwebtoken
      if (jwtError.name === 'TokenExpiredError') {
        throw new AppError(
          'Su sesión ha expirado. Por favor, vuelva a iniciar sesión.',
          401,
          'ERR_AUTH_TOKEN_EXPIRED'
        );
      }
      
      throw new AppError(
        'El token provisto es inválido o ha sido alterado.',
        401,
        'ERR_AUTH_INVALID_TOKEN'
      );
    }
  } catch (error) {
    next(error);
  }
}

/**
 * Exige que el usuario autenticado haya aceptado los términos y condiciones vigentes.
 * Debe aplicarse después de `requireAuth` en los endpoints de negocio.
 */
export function requireTermsAccepted(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user || req.user.has_accepted_terms !== true) {
    next(
      new AppError(
        'Debe aceptar los términos y condiciones de la comunidad antes de acceder a este servicio.',
        403,
        'ERR_TERMS_NOT_ACCEPTED'
      )
    );
    return;
  }
  next();
}

/**
 * Extrae el identificador del usuario autenticado después de `requireAuth`.
 */
export function getAuthenticatedUserId(req: Request): string {
  const userId = req.user?.user_id;
  if (!userId) {
    throw new AppError('Usuario no autenticado en el contexto.', 401, 'ERR_AUTH_UNAUTHORIZED');
  }
  return userId;
}
