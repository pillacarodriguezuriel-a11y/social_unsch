import { Request, Response, NextFunction } from 'express';
import { CarpoolingService } from './carpooling.service';
import {
  carpoolingConfirmRequestSchema,
  carpoolingRouteIdSchema,
  createCarpoolingTripSchema,
} from './carpooling.validators';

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

  getRoutes = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const originDistrictQuery = req.query.origin_district
        ? escapeXSS(String(req.query.origin_district))
        : undefined;
      const destinationQuery = req.query.destination
        ? String(req.query.destination).trim()
        : undefined;

      const routes = await this.carpoolingService.getActiveRoutes(originDistrictQuery, destinationQuery);
      res.status(200).json({ data: routes });
    } catch (error) {
      next(error);
    }
  };

  createTrip = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const driverId = req.user?.user_id;
      if (!driverId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const parsed = createCarpoolingTripSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: true,
          message: parsed.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const trip = await this.carpoolingService.createTrip(driverId, parsed.data);
      res.status(201).json({ success: true, message: 'Viaje publicado correctamente.', data: trip });
    } catch (error) {
      next(error);
    }
  };

  getMyTrips = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const driverId = req.user?.user_id;
      if (!driverId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const data = await this.carpoolingService.getDriverTrips(driverId);
      res.status(200).json({ data });
    } catch (error) {
      next(error);
    }
  };

  getMyBookings = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const passengerId = req.user?.user_id;
      if (!passengerId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const data = await this.carpoolingService.getPassengerBookings(passengerId);
      res.status(200).json({ data });
    } catch (error) {
      next(error);
    }
  };

  getTripDetail = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const routeValidation = carpoolingRouteIdSchema.safeParse(req.params.route_id);
      if (!routeValidation.success) {
        res.status(400).json({
          error: true,
          message: 'El identificador de ruta debe ser un UUID válido.',
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const detail = await this.carpoolingService.getTripDetail(routeValidation.data, userId);
      res.status(200).json({ data: detail });
    } catch (error) {
      next(error);
    }
  };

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

  rejectSeat = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const routeValidation = carpoolingRouteIdSchema.safeParse(req.params.route_id);
      const passengerValidation = carpoolingConfirmRequestSchema.safeParse({ passenger_id: req.body?.passenger_id });
      const driverId = req.user?.user_id;
      if (!driverId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      if (!routeValidation.success || !passengerValidation.success) {
        res.status(400).json({
          error: true,
          message: 'route_id y passenger_id deben ser UUID válidos.',
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const data = await this.carpoolingService.rejectSeat(
        routeValidation.data,
        driverId,
        passengerValidation.data.passenger_id
      );
      res.status(200).json({ success: true, message: 'Solicitud rechazada.', data });
    } catch (error) {
      next(error);
    }
  };

  cancelBooking = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const passengerId = req.user?.user_id;
      if (!passengerId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const routeValidation = carpoolingRouteIdSchema.safeParse(req.params.route_id);
      if (!routeValidation.success) {
        res.status(400).json({
          error: true,
          message: 'El identificador de ruta debe ser un UUID válido.',
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const data = await this.carpoolingService.cancelPassengerBooking(routeValidation.data, passengerId);
      res.status(200).json({ success: true, message: 'Reserva cancelada correctamente.', data });
    } catch (error) {
      next(error);
    }
  };

  cancelTrip = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const driverId = req.user?.user_id;
      if (!driverId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const routeValidation = carpoolingRouteIdSchema.safeParse(req.params.route_id);
      if (!routeValidation.success) {
        res.status(400).json({
          error: true,
          message: 'El identificador de ruta debe ser un UUID válido.',
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const data = await this.carpoolingService.updateTripStatus(routeValidation.data, driverId, 'cancelled');
      res.status(200).json({ success: true, message: 'Viaje cancelado correctamente.', data });
    } catch (error) {
      next(error);
    }
  };

  completeTrip = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const driverId = req.user?.user_id;
      if (!driverId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const routeValidation = carpoolingRouteIdSchema.safeParse(req.params.route_id);
      if (!routeValidation.success) {
        res.status(400).json({
          error: true,
          message: 'El identificador de ruta debe ser un UUID válido.',
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const data = await this.carpoolingService.updateTripStatus(routeValidation.data, driverId, 'completed');
      res.status(200).json({ success: true, message: 'Viaje marcado como completado.', data });
    } catch (error) {
      next(error);
    }
  };
}
