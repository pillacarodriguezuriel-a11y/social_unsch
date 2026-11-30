import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { UsersService } from './users.service';
import { signAccessToken } from '../../config/jwt';

export class UsersController {
  private usersService = new UsersService();

  /**
   * Controlador para actualizar el estado de aceptación de términos del usuario autenticado
   * y emitir un token JWT actualizado con `has_accepted_terms: true`.
   */
  acceptTerms = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      // El userId se extrae de forma segura del token JWT verificado en req.user
      const userId = req.user?.user_id;

      if (!userId) {
        res.status(401).json({
          error: true,
          message: 'Usuario no autenticado en el contexto.',
          code: 'ERR_AUTH_UNAUTHORIZED',
        });
        return;
      }

      await this.usersService.acceptTerms(userId);

      const refreshedToken = signAccessToken(
        {
          jti: crypto.randomUUID(),
          user_id: userId,
          role: req.user!.role,
          school_id: req.user!.school_id ?? null,
          has_accepted_terms: true,
          facultad_id: req.user!.facultad_id ?? null,
          escuela_id: req.user!.escuela_id ?? null,
          ciclo: req.user!.ciclo ?? null,
        },
        { expiresIn: '24h' }
      );

      res.status(200).json({
        success: true,
        message: 'Políticas y condiciones aceptadas correctamente.',
        ...(typeof refreshedToken === 'string' && refreshedToken.length > 0
          ? {
              access_token: refreshedToken,
              token_type: 'Bearer',
              expires_in: 86400,
            }
          : {}),
      });
    } catch (error) {
      next(error);
    }
  };
}
