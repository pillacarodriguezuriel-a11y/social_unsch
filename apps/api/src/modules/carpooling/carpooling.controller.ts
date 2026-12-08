import { Request, Response, NextFunction } from 'express';
import { getAuthenticatedUserId } from '../../middlewares/auth.middleware';
import { AppError, parseOrThrow } from '../../shared/errors/AppError';
import { CarpoolingService } from './carpooling.service';
import {
  carpoolingConfirmRequestSchema,
  carpoolingRouteIdSchema,
  createCarpoolingTripSchema,
} from './carpooling.validators';

function escapeXSS(value: string): string {
  return value.replace(/[&<>"']/g, (match) => {
    const map: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#x27;',
    };
    return map[match] || match;
  });
}

export class CarpoolingController {
  private carpoolingService = new CarpoolingService();

  getRoutes = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const originDistrictQuery = req.query.origin_district
        ? escapeXSS(String(req.query.origin_district))
        : undefined;
      const destinationQuery = req.query.destination ? String(req.query.destination).trim() : undefined;
      const routes = await this.carpoolingService.getActiveRoutes(originDistrictQuery, destinationQuery);
      res.status(200).json({ data: routes });
    } catch (error) {
      next(error);
    }
  };

  createTrip = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const driverId = getAuthenticatedUserId(req);
      const parsed = parseOrThrow(createCarpoolingTripSchema, req.body);
      const trip = await this.carpoolingService.createTrip(driverId, parsed);
      res.status(201).json({ success: true, message: 'Viaje publicado correctamente.', data: trip });
    } catch (error) {
      next(error);
    }
  };

  getMyTrips = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.carpoolingService.getDriverTrips(getAuthenticatedUserId(req));
      res.status(200).json({ data });
    } catch (error) {
      next(error);
    }
  };

  getMyBookings = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.carpoolingService.getPassengerBookings(getAuthenticatedUserId(req));
      res.status(200).json({ data });
    } catch (error) {
      next(error);
    }
  };

  getTripDetail = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const routeId = parseOrThrow(carpoolingRouteIdSchema, req.params.route_id);
      const detail = await this.carpoolingService.getTripDetail(routeId, userId);
      res.status(200).json({ data: detail });
    } catch (error) {
      next(error);
    }
  };

  requestSeat = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const routeId = escapeXSS(parseOrThrow(carpoolingRouteIdSchema, req.params.route_id));
      const passengerId = getAuthenticatedUserId(req);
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

  confirmSeat = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const routeId = escapeXSS(parseOrThrow(carpoolingRouteIdSchema, req.params.route_id));
      const driverId = getAuthenticatedUserId(req);
      const rawPassengerId = req.body?.passenger_id;
      if (rawPassengerId === undefined || rawPassengerId === null || rawPassengerId === '') {
        throw new AppError(
          'Falta especificar el identificador del pasajero (passenger_id) en el cuerpo.',
          400,
          'ERR_VALIDATION_MISSING_FIELDS'
        );
      }
      const { passenger_id } = parseOrThrow(carpoolingConfirmRequestSchema, { passenger_id: rawPassengerId });
      const connectionDetails = await this.carpoolingService.confirmSeat(routeId, driverId, escapeXSS(passenger_id));
      res.status(200).json({
        success: true,
        message: 'Solicitud de asiento confirmada exitosamente. Se ha establecido la conexión.',
        data: connectionDetails,
      });
    } catch (error) {
      next(error);
    }
  };

  rejectSeat = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const driverId = getAuthenticatedUserId(req);
      const routeId = parseOrThrow(carpoolingRouteIdSchema, req.params.route_id);
      const { passenger_id } = parseOrThrow(carpoolingConfirmRequestSchema, { passenger_id: req.body?.passenger_id });
      const data = await this.carpoolingService.rejectSeat(routeId, driverId, passenger_id);
      res.status(200).json({ success: true, message: 'Solicitud rechazada.', data });
    } catch (error) {
      next(error);
    }
  };

  cancelBooking = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const passengerId = getAuthenticatedUserId(req);
      const routeId = parseOrThrow(carpoolingRouteIdSchema, req.params.route_id);
      const data = await this.carpoolingService.cancelPassengerBooking(routeId, passengerId);
      res.status(200).json({ success: true, message: 'Reserva cancelada correctamente.', data });
    } catch (error) {
      next(error);
    }
  };

  cancelTrip = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const driverId = getAuthenticatedUserId(req);
      const routeId = parseOrThrow(carpoolingRouteIdSchema, req.params.route_id);
      const data = await this.carpoolingService.updateTripStatus(routeId, driverId, 'cancelled');
      res.status(200).json({ success: true, message: 'Viaje cancelado correctamente.', data });
    } catch (error) {
      next(error);
    }
  };

  completeTrip = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const driverId = getAuthenticatedUserId(req);
      const routeId = parseOrThrow(carpoolingRouteIdSchema, req.params.route_id);
      const data = await this.carpoolingService.updateTripStatus(routeId, driverId, 'completed');
      res.status(200).json({ success: true, message: 'Viaje marcado como completado.', data });
    } catch (error) {
      next(error);
    }
  };
}
