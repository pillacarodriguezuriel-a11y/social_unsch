import { Request, Response, NextFunction } from 'express';
import { CarpoolingService } from './carpooling.service';
import {
  carpoolingConfirmRequestSchema,
  carpoolingRouteIdSchema,
} from './carpooling.validators';

/**
 * Función auxiliar para sanitizar strings contra ataques XSS.
 * Convierte caracteres especiales de HTML a sus equivalentes seguros.
 */
function escapeXSS(value: string): string {
  if (!value || typeof value !== 'string') return '';
  return value.replace(/[&<>"']/g, (match) => {
    switch (match) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      case "'": return '&#x27;';
      default: return match;
    }
  });
}

export class CarpoolingController {
  private carpoolingService = new CarpoolingService();

  /**
   * GET /api/v1/carpooling
   * Recupera las rutas activas aplicando filtros y sanitización XSS.
   */
  getRoutes = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const originDistrictQuery = req.query.origin_district 
        ? escapeXSS(String(req.query.origin_district)) 
        : undefined;

      const routes = await this.carpoolingService.getActiveRoutes(originDistrictQuery);
      
      res.status(200).json({
        data: routes,
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * POST /api/v1/carpooling/:route_id/request
   * Registra una solicitud de reserva para un asiento.
   */
  requestSeat = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawRouteId = req.params.route_id;
      const routeValidation = carpoolingRouteIdSchema.safeParse(rawRouteId);
      if (!routeValidation.success) {
        res.status(400).json({
          error: true,
          message: 'El identificador de ruta debe ser un UUID válido.',
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }

      const routeId = escapeXSS(routeValidation.data);
      const passengerId = req.user?.user_id;

      if (!passengerId) {
        res.status(401).json({
          error: true,
          message: 'Usuario no autenticado en el contexto de seguridad.',
          code: 'ERR_AUTH_UNAUTHORIZED',
        });
        return;
      }

      const requestDetails = await this.carpoolingService.requestSeat(routeId, passengerId);

      res.status(201).json({
        success: true,
        message: 'Solicitud de asiento registrada exitosamente.',
        data: requestDetails,
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * PATCH /api/v1/carpooling/:route_id/confirm
   * Aprueba la reserva desvelando los datos de contacto a ambas partes.
   */
  confirmSeat = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const routeValidation = carpoolingRouteIdSchema.safeParse(req.params.route_id);
      if (!routeValidation.success) {
        res.status(400).json({
          error: true,
          message: 'El identificador de ruta debe ser un UUID válido.',
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }

      const routeId = escapeXSS(routeValidation.data);
      const driverId = req.user?.user_id;
      const rawPassengerId = req.body?.passenger_id;

      if (!driverId) {
        res.status(401).json({
          error: true,
          message: 'Usuario no autenticado en el contexto de seguridad.',
          code: 'ERR_AUTH_UNAUTHORIZED',
        });
        return;
      }

      if (rawPassengerId === undefined || rawPassengerId === null || rawPassengerId === '') {
        res.status(400).json({
          error: true,
          message: 'Falta especificar el identificador del pasajero (passenger_id) en el cuerpo.',
          code: 'ERR_VALIDATION_MISSING_FIELDS',
        });
        return;
      }

      const passengerValidation = carpoolingConfirmRequestSchema.safeParse({ passenger_id: rawPassengerId });
      if (!passengerValidation.success) {
        res.status(400).json({
          error: true,
          message: 'El identificador del pasajero debe ser un UUID válido.',
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }

      const passengerId = escapeXSS(passengerValidation.data.passenger_id);
      const connectionDetails = await this.carpoolingService.confirmSeat(routeId, driverId, passengerId);

      res.status(200).json({
        success: true,
        message: 'Solicitud de asiento confirmada exitosamente. Se ha establecido la conexión.',
        data: connectionDetails,
      });
    } catch (error) {
      next(error);
    }
  };
}
