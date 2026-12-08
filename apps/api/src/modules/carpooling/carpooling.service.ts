import { CarpoolingRepository, RouteDetail } from './carpooling.repository';
import { AppError } from '../../shared/errors/AppError';

const MAX_ADVANCE_DAYS = 30;

export class CarpoolingService {
  private carpoolingRepository = new CarpoolingRepository();

  async getActiveRoutes(originDistrict?: string, destination?: string): Promise<RouteDetail[]> {
    return this.carpoolingRepository.findActiveRoutes(originDistrict, destination);
  }

  async createTrip(
    driverId: string,
    input: {
      origin_district: string;
      destination: string;
      destination_pavilion_code?: string | null;
      departure_time: string;
      available_seats: number;
      price_soles: number;
      driver_alias: string;
      notes?: string;
    }
  ) {
    const depDate = new Date(input.departure_time);
    if (Number.isNaN(depDate.getTime())) {
      throw new AppError(
        'La fecha y hora de salida no es válida.',
        400,
        'ERR_VALIDATION_INVALID_FIELDS'
      );
    }

    const nowMs = Date.now();
    if (depDate.getTime() <= nowMs) {
      throw new AppError(
        'La fecha y hora de salida debe estar en el futuro.',
        400,
        'ERR_CARPOOLING_PAST_DEPARTURE'
      );
    }

    if (depDate.getTime() > nowMs + MAX_ADVANCE_DAYS * 24 * 60 * 60 * 1000) {
      throw new AppError(
        `Solo puedes publicar viajes con hasta ${MAX_ADVANCE_DAYS} días de anticipación.`,
        400,
        'ERR_VALIDATION_INVALID_FIELDS'
      );
    }

    const created = await this.carpoolingRepository.createRoute({
      driverId,
      originDistrict: input.origin_district,
      destination: input.destination,
      destinationPavilionCode: input.destination_pavilion_code ?? null,
      departureTimeIso: depDate.toISOString(),
      availableSeats: input.available_seats,
      priceSoles: Number(input.price_soles.toFixed(2)),
      driverAlias: input.driver_alias,
      notes: input.notes ?? null,
    });

    return {
      ...created,
      route_id: created.id,
      price_soles: Number(created.price_soles),
    };
  }

  async getTripDetail(routeId: string, viewerUserId: string) {
    const route = await this.carpoolingRepository.findRouteById(routeId);
    if (!route) {
      throw new AppError('Ruta académica no encontrada.', 404, 'ERR_CARPOOLING_ROUTE_NOT_FOUND');
    }
    const myRequest =
      route.driver_id === viewerUserId
        ? null
        : await this.carpoolingRepository.findRequest(routeId, viewerUserId);

    return {
      route_id: route.id,
      driver_id: route.driver_id,
      is_driver: route.driver_id === viewerUserId,
      origin_district: route.origin_district,
      destination: route.destination,
      departure_time: route.departure_time,
      available_seats: route.available_seats,
      total_seats: route.total_seats ?? route.available_seats,
      price_soles: Number(route.price_soles),
      driver_alias: route.driver_alias,
      status: route.status ?? 'active',
      notes: route.notes ?? null,
      my_request: myRequest
        ? { id: myRequest.id, status: myRequest.status, created_at: myRequest.created_at }
        : null,
    };
  }

  async getDriverTrips(driverId: string) {
    return this.carpoolingRepository.findDriverTripsWithRequests(driverId);
  }

  async getPassengerBookings(passengerId: string) {
    return this.carpoolingRepository.findPassengerBookings(passengerId);
  }

  async requestSeat(
    routeId: string,
    passengerId: string,
    options?: { injectedFailure?: boolean }
  ) {
    const route = await this.carpoolingRepository.findRouteById(routeId);
    if (!route) {
      throw new AppError('Ruta no encontrada.', 404, 'ERR_CARPOOLING_ROUTE_NOT_FOUND');
    }

    if (route.status && route.status !== 'active') {
      throw new AppError(
        'No se pueden solicitar asientos en un viaje cancelado o completado.',
        400,
        'ERR_CARPOOLING_TRIP_CLOSED'
      );
    }

    if (route.status === 'active' && route.departure_time && new Date(route.departure_time).getTime() <= Date.now()) {
      throw new AppError(
        'No se pueden solicitar asientos en un viaje cuya hora de salida ya venció.',
        400,
        'ERR_CARPOOLING_TRIP_EXPIRED'
      );
    }

    if (route.driver_id === passengerId) {
      throw new AppError(
        'No puedes solicitar un asiento en tu propia ruta.',
        400,
        'ERR_CARPOOLING_SELF_BOOKING'
      );
    }

    if (route.available_seats <= 0) {
      throw new AppError(
        'No hay asientos disponibles en esta ruta académica.',
        400,
        'ERR_CARPOOLING_NO_SEATS'
      );
    }

    const existingRequest = await this.carpoolingRepository.findRequest(routeId, passengerId);
    if (
      existingRequest &&
      (existingRequest.status === 'SEAT_REQUESTED' || existingRequest.status === 'SEAT_CONFIRMED')
    ) {
      throw new AppError(
        'Ya cuentas con una solicitud activa o confirmada para esta ruta.',
        400,
        'ERR_CARPOOLING_DUPLICATE_REQUEST'
      );
    }

    try {
      const { request, passengerMeta } =
        await this.carpoolingRepository.createRequestTransaction(routeId, passengerId, options);

      const firstName = passengerMeta?.full_name
        ? passengerMeta.full_name.split(' ')[0]
        : 'Estudiante';
      const school = passengerMeta?.school_name || 'Comunidad';
      const cycle = passengerMeta?.academic_cycle ?? null;

      return {
        request_id: request.id,
        route_id: request.route_id,
        status: request.status,
        driver_alias: route.driver_alias,
        available_seats: route.available_seats,
        passenger_meta: {
          first_name: firstName,
          school: school,
          cycle: cycle,
        },
      };
    } catch (error: any) {
      if (
        error.message === 'ERR_CARPOOLING_DUPLICATE_REQUEST' ||
        error.code === 'ERR_CARPOOLING_DUPLICATE_REQUEST' ||
        error.code === '23505'
      ) {
        throw new AppError(
          'Ya cuentas con una solicitud activa o confirmada para esta ruta.',
          400,
          'ERR_CARPOOLING_DUPLICATE_REQUEST'
        );
      }
      if (error.message === 'INJECTED_TRANSACTION_FAILURE') {
        throw new AppError(
          'Fallo transaccional provocado para prueba de rollback.',
          500,
          'ERR_INJECTED_FAILURE'
        );
      }
      throw error;
    }
  }

  async confirmSeat(routeId: string, driverId: string, passengerId: string) {
    try {
      const contacts = await this.carpoolingRepository.confirmBookingTransaction(
        routeId,
        driverId,
        passengerId
      );

      return {
        route_id: routeId,
        status: 'SEAT_CONFIRMED' as const,
        driver_contact: {
          full_name: contacts.driverContact.full_name,
          email: contacts.driverContact.email,
          phone_number: contacts.driverContact.phone_number,
          whatsapp_link: contacts.driverContact.whatsapp_link,
        },
        passenger_contact: {
          full_name: contacts.passengerContact.full_name,
          email: contacts.passengerContact.email,
          phone_number: contacts.passengerContact.phone_number,
          whatsapp_link: contacts.passengerContact.whatsapp_link,
        },
      };
    } catch (error: any) {
      if (error.message === 'ROUTE_NOT_FOUND') {
        throw new AppError('Ruta académica no encontrada.', 404, 'ERR_CARPOOLING_ROUTE_NOT_FOUND');
      }
      if (error.message === 'NOT_ROUTE_DRIVER') {
        throw new AppError(
          'No estás autorizado para confirmar reservaciones en esta ruta.',
          403,
          'ERR_CARPOOLING_FORBIDDEN'
        );
      }
      if (error.message === 'TRIP_CLOSED') {
        throw new AppError(
          'No se pueden confirmar asientos en un viaje cancelado o completado.',
          400,
          'ERR_CARPOOLING_TRIP_CLOSED'
        );
      }
      if (error.message === 'TRIP_EXPIRED') {
        throw new AppError(
          'No se pueden confirmar asientos en un viaje vencido.',
          400,
          'ERR_CARPOOLING_TRIP_EXPIRED'
        );
      }
      if (error.message === 'NO_SEATS_AVAILABLE') {
        throw new AppError(
          'No quedan asientos libres en este trayecto.',
          400,
          'ERR_CARPOOLING_NO_SEATS'
        );
      }
      if (error.message === 'REQUEST_NOT_FOUND') {
        throw new AppError(
          'La solicitud de asiento seleccionada no existe.',
          404,
          'ERR_CARPOOLING_REQUEST_NOT_FOUND'
        );
      }
      if (error.message === 'INVALID_REQUEST_STATUS') {
        throw new AppError(
          'La solicitud ya no se encuentra activa o en espera.',
          400,
          'ERR_CARPOOLING_INVALID_STATE'
        );
      }
      throw error;
    }
  }

  async rejectSeat(routeId: string, driverId: string, passengerId: string) {
    try {
      await this.carpoolingRepository.rejectRequestTransaction(routeId, driverId, passengerId);
      return { route_id: routeId, passenger_id: passengerId, status: 'SEAT_REJECTED' as const };
    } catch (error: any) {
      if (error.message === 'ROUTE_NOT_FOUND') {
        throw new AppError('Ruta académica no encontrada.', 404, 'ERR_CARPOOLING_ROUTE_NOT_FOUND');
      }
      if (error.message === 'NOT_ROUTE_DRIVER') {
        throw new AppError('Solo el conductor puede rechazar solicitudes.', 403, 'ERR_CARPOOLING_FORBIDDEN');
      }
      if (error.message === 'REQUEST_NOT_FOUND') {
        throw new AppError('No existe una solicitud pendiente para ese pasajero.', 404, 'ERR_CARPOOLING_REQUEST_NOT_FOUND');
      }
      throw error;
    }
  }

  async cancelPassengerBooking(routeId: string, passengerId: string) {
    try {
      const res = await this.carpoolingRepository.cancelPassengerBookingTransaction(routeId, passengerId);
      return {
        route_id: routeId,
        status: 'SEAT_CANCELLED' as const,
        restored_seat: res.restoredSeat,
      };
    } catch (error: any) {
      if (error.message === 'ROUTE_NOT_FOUND') {
        throw new AppError('Ruta académica no encontrada.', 404, 'ERR_CARPOOLING_ROUTE_NOT_FOUND');
      }
      if (error.message === 'TRIP_CLOSED') {
        throw new AppError('No puedes cancelar una reserva en un viaje ya completado.', 400, 'ERR_CARPOOLING_TRIP_CLOSED');
      }
      if (error.message === 'REQUEST_NOT_FOUND') {
        throw new AppError('No cuentas con una solicitud o reserva activa en esta ruta.', 404, 'ERR_CARPOOLING_REQUEST_NOT_FOUND');
      }
      throw error;
    }
  }

  async updateTripStatus(routeId: string, driverId: string, nextStatus: 'cancelled' | 'completed') {
    try {
      return await this.carpoolingRepository.updateTripStatusTransaction(routeId, driverId, nextStatus);
    } catch (error: any) {
      if (error.message === 'ROUTE_NOT_FOUND') {
        throw new AppError('Ruta académica no encontrada.', 404, 'ERR_CARPOOLING_ROUTE_NOT_FOUND');
      }
      if (error.message === 'NOT_ROUTE_DRIVER') {
        throw new AppError('Solo el conductor puede cambiar el estado del viaje.', 403, 'ERR_CARPOOLING_FORBIDDEN');
      }
      if (error.message === 'TRIP_CLOSED') {
        throw new AppError('El viaje ya fue cerrado o cancelado previamente.', 400, 'ERR_CARPOOLING_TRIP_CLOSED');
      }
      throw error;
    }
  }
}
