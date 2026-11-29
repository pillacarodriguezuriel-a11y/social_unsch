import { Router } from 'express';
import { AuthController } from './auth.controller';
import { requireAuth } from '../../middlewares/auth.middleware';
import { createRateLimitMiddleware, resolveRateLimitMax } from '../../middlewares/rate-limit.middleware';

export interface AuthRouterOptions {
  rateLimitEnabled?: boolean;
  loginMax?: number;
  registerMax?: number;
  windowMs?: number;
}

export function createAuthRouter(options: AuthRouterOptions = {}): Router {
  const router = Router();
  const authController = new AuthController();
  const enabled = options.rateLimitEnabled ?? process.env.RATE_LIMIT_ENABLED !== 'false';
  const windowMs = options.windowMs ?? 15 * 60 * 1000;

  const registerLimiter = createRateLimitMiddleware({
    name: 'auth-register',
    windowMs,
    max: options.registerMax ?? resolveRateLimitMax(process.env.RATE_LIMIT_REGISTER_MAX, 15),
    message: 'Demasiados intentos de registro desde esta dirección IP. Inténtelo nuevamente más tarde.',
    enabled,
  });

  const loginLimiter = createRateLimitMiddleware({
    name: 'auth-login',
    windowMs,
    max: options.loginMax ?? resolveRateLimitMax(process.env.RATE_LIMIT_LOGIN_MAX, 15),
    message: 'Demasiados intentos de inicio de sesión. Inténtelo nuevamente en unos minutos.',
    enabled,
  });

  // Ruta pública para registrar un nuevo usuario
  router.post('/register', registerLimiter, authController.register);

  // Ruta pública para iniciar sesión
  router.post('/login', loginLimiter, authController.login);

  // Ruta protegida para validar el AuthGuard sin bloquear usuarios que aún no aceptan términos
  router.get('/profile-me', requireAuth, (req, res) => {
    res.status(200).json({
      success: true,
      message: 'Token de acceso válido. Perfil recuperado del contexto de forma segura.',
      user: req.user,
    });
  });

  return router;
}

export default createAuthRouter();
