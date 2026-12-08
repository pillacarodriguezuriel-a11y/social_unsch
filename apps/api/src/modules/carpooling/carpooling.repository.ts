import { pool } from '../../config/database';

export interface RouteDetail {
  route_id: string;
  driver_id?: string;
  origin_district: string;
  destination: string;
  departure_time: Date;
  available_seats: number;
  total_seats?: number;
  price_soles: number;
  driver_alias: string;
  status?: 'active' | 'completed' | 'cancelled';
  notes?: string | null;
}

export interface CarpoolingRoute {
  id: string;
  driver_id: string;
  origin_district: string;
  destination: string;
  destination_pavilion_code: string | null;
  departure_time: Date;
  available_seats: number;
  total_seats?: number | null;
  price_soles: number;
  driver_alias: string;
  status?: 'active' | 'completed' | 'cancelled';
  notes?: string | null;
  created_at: Date;
}

export interface CarpoolingRequest {
  id: string;
  route_id: string;
  passenger_id: string;
  status: 'SEAT_REQUESTED' | 'SEAT_CONFIRMED' | 'SEAT_REJECTED' | 'SEAT_CANCELLED';
  created_at: Date;
}

export interface ContactInfo {
  full_name: string;
  email: string;
  phone_number: string | null;
  whatsapp_link: string | null;
}

export class CarpoolingRepository {
  /**
   * Recupera las rutas activas y vigentes filtradas por distrito de origen y destino opcional.
   * Ley N° 29733: No expone campos de contacto directo en consultas públicas.
   */
  async findActiveRoutes(originDistrict?: string, destination?: string): Promise<RouteDetail[]> {
    let queryText = `
      SELECT id as route_id, driver_id, origin_district, destination, departure_time,
             available_seats, COALESCE(total_seats, available_seats) as total_seats,
             price_soles, driver_alias, COALESCE(status, 'active') as status, notes
      FROM carpooling_routes
      WHERE available_seats > 0
        AND COALESCE(status, 'active') = 'active'
        AND departure_time > NOW()
    `;

    const values: any[] = [];
    if (originDistrict) {
      values.push(originDistrict);
      queryText += ` AND origin_district = $${values.length}`;
    }
    if (destination) {
      values.push(`%${destination}%`);
      queryText += ` AND destination ILIKE $${values.length}`;
    }

    queryText += ` ORDER BY departure_time ASC`;

    const result = await pool.query<RouteDetail>(queryText, values);
    return result.rows;
  }

  /**
   * Publica un nuevo viaje compartido.
   */
  async createRoute(params: {
    driverId: string;
    originDistrict: string;
    destination: string;
    destinationPavilionCode: string | null;
    departureTimeIso: string;
    availableSeats: number;
    priceSoles: number;
    driverAlias: string;
    notes: string | null;
  }): Promise<CarpoolingRoute> {
    const res = await pool.query<CarpoolingRoute>(
      `INSERT INTO carpooling_routes (
         driver_id, origin_district, destination, destination_pavilion_code,
         departure_time, available_seats, total_seats, price_soles, driver_alias, status, notes
       )
       VALUES ($1, $2, $3, $4, $5::timestamptz, $6, $6, $7, $8, 'active', $9)
       RETURNING *`,
      [
        params.driverId,
        params.originDistrict,
        params.destination,
        params.destinationPavilionCode,
        params.departureTimeIso,
        params.availableSeats,
        params.priceSoles,
        params.driverAlias,
        params.notes,
      ]
    );
    return res.rows[0];
  }

  /**
   * Lista los viajes publicados por un conductor junto con sus solicitudes de pasajeros.
   */
  async findDriverTripsWithRequests(driverId: string) {
    const routesRes = await pool.query<CarpoolingRoute>(
      `SELECT * FROM carpooling_routes WHERE driver_id = $1 ORDER BY departure_time DESC`,
      [driverId]
    );
    if (routesRes.rows.length === 0) return [];

    const routeIds = routesRes.rows.map((r) => r.id);
    const reqsRes = await pool.query<any>(
      `SELECT cr.id, cr.route_id, cr.passenger_id, cr.status, cr.created_at,
              u.full_name AS passenger_name,
              COALESCE(u.current_academic_cycle, u.academic_cycle) AS academic_cycle,
              ps.name AS school_name
       FROM carpooling_requests cr
       INNER JOIN users u ON u.id = cr.passenger_id
       LEFT JOIN professional_schools ps ON ps.id = u.professional_school_id
       WHERE cr.route_id = ANY($1::uuid[])
       ORDER BY cr.created_at ASC`,
      [routeIds]
    );

    const reqByRoute = new Map<string, any[]>();
    for (const r of reqsRes.rows) {
      const list = reqByRoute.get(r.route_id) || [];
      list.push(r);
      reqByRoute.set(r.route_id, list);
    }

    return routesRes.rows.map((route) => ({
      ...route,
      route_id: route.id,
      price_soles: Number(route.price_soles),
      requests: reqByRoute.get(route.id) || [],
    }));
  }

  /**
   * Lista las reservas y solicitudes realizadas por un pasajero.
   */
  async findPassengerBookings(passengerId: string) {
    const res = await pool.query<any>(
      `SELECT cr.id AS request_id, cr.route_id, cr.status AS request_status, cr.created_at AS requested_at,
              r.driver_id, r.origin_district, r.destination, r.departure_time,
              r.available_seats, r.price_soles, r.driver_alias,
              COALESCE(r.status, 'active') AS route_status, r.notes
       FROM carpooling_requests cr
       INNER JOIN carpooling_routes r ON r.id = cr.route_id
       WHERE cr.passenger_id = $1
       ORDER BY r.departure_time DESC`,
      [passengerId]
    );
    return res.rows.map((row) => ({
      ...row,
      price_soles: Number(row.price_soles),
    }));
  }

  async findRouteById(routeId: string): Promise<CarpoolingRoute | null> {
    const query = {
      name: 'fetch-carpooling-route-by-id',
      text: 'SELECT * FROM carpooling_routes WHERE id = $1',
      values: [routeId],
    };
    const result = await pool.query<CarpoolingRoute>(query);
    return result.rows[0] || null;
  }

  async findRequest(routeId: string, passengerId: string): Promise<CarpoolingRequest | null> {
    const query = {
      name: 'fetch-carpooling-request',
      text: `SELECT * FROM carpooling_requests
             WHERE route_id = $1 AND passenger_id = $2
             ORDER BY created_at DESC LIMIT 1`,
      values: [routeId, passengerId],
    };
    const result = await pool.query<CarpoolingRequest>(query);
    return result.rows[0] || null;
  }

  async getPassengerMeta(passengerId: string) {
    const query = {
      name: 'fetch-passenger-metadata',
      text: `
        SELECT u.full_name,
               COALESCE(u.current_academic_cycle, u.academic_cycle) as academic_cycle,
               ps.name as school_name
        FROM users u
        LEFT JOIN professional_schools ps ON u.professional_school_id = ps.id
        WHERE u.id = $1
      `,
      values: [passengerId],
    };
    const result = await pool.query(query);
    return result.rows[0] || null;
  }

  async createRequest(routeId: string, passengerId: string): Promise<CarpoolingRequest> {
    const query = {
      name: 'insert-carpooling-request',
      text: `
        INSERT INTO carpooling_requests (route_id, passenger_id, status)
        VALUES ($1, $2, 'SEAT_REQUESTED')
        RETURNING id, route_id, passenger_id, status, created_at
      `,
      values: [routeId, passengerId],
    };
    const result = await pool.query<CarpoolingRequest>(query);
    return result.rows[0];
  }

  async createRequestTransaction(
    routeId: string,
    passengerId: string,
    options?: { injectedFailure?: boolean }
  ): Promise<{
    request: CarpoolingRequest;
    passengerMeta: {
      full_name: string | null;
      academic_cycle: number | null;
      school_name: string | null;
    } | null;
  }> {
    const rawClient = await pool.connect?.();
    const client = rawClient || {
      query: (...args: any[]) => {
        const sql = typeof args[0] === 'string' ? args[0] : (args[0] as any)?.text || '';
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
          return Promise.resolve({ rows: [], rowCount: 0 });
        }
        return (pool as any).query(...args);
      },
      release: () => {},
    };

    try {
      await client.query('BEGIN');

      const metaRes = await client.query(
        `SELECT u.full_name,
                COALESCE(u.current_academic_cycle, u.academic_cycle) as academic_cycle,
                ps.name as school_name
         FROM users u
         LEFT JOIN professional_schools ps ON u.professional_school_id = ps.id
         WHERE u.id = $1`,
        [passengerId]
      );
      const passengerMeta = metaRes.rows[0] || null;

      if (options?.injectedFailure) {
        throw new Error('INJECTED_TRANSACTION_FAILURE');
      }

      const insertRes = await client.query(
        `INSERT INTO carpooling_requests (route_id, passenger_id, status)
         VALUES ($1, $2, 'SEAT_REQUESTED')
         RETURNING id, route_id, passenger_id, status, created_at`,
        [routeId, passengerId]
      );

      await client.query('COMMIT');

      return {
        request: insertRes.rows[0],
        passengerMeta,
      };
    } catch (error: any) {
      await client.query('ROLLBACK');
      if (error.code === '23505' || error.constraint === 'uq_active_carpooling_request') {
        const dupErr = new Error('ERR_CARPOOLING_DUPLICATE_REQUEST');
        (dupErr as any).code = 'ERR_CARPOOLING_DUPLICATE_REQUEST';
        throw dupErr;
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async deleteRequest(requestId: string): Promise<boolean> {
    const query = {
      name: 'delete-carpooling-request',
      text: 'DELETE FROM carpooling_requests WHERE id = $1',
      values: [requestId],
    };
    const result = await pool.query(query);
    return (result.rowCount ?? 0) > 0;
  }

  /**
   * Transacción aislada para confirmación de asiento con bloqueo FOR UPDATE (UNSCH-502).
   * Impide sobreventa incluso bajo peticiones concurrentes sobre el último asiento.
   */
  async confirmBookingTransaction(
    routeId: string,
    driverId: string,
    passengerId: string
  ): Promise<{ driverContact: ContactInfo; passengerContact: ContactInfo }> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const routeRes = await client.query<CarpoolingRoute>(
        'SELECT id, driver_id, available_seats, driver_alias, status, departure_time FROM carpooling_routes WHERE id = $1 FOR UPDATE',
        [routeId]
      );
      const route = routeRes.rows[0];
      if (!route) {
        throw new Error('ROUTE_NOT_FOUND');
      }
      if (route.driver_id !== driverId) {
        throw new Error('NOT_ROUTE_DRIVER');
      }
      if (route.status && route.status !== 'active') {
        throw new Error('TRIP_CLOSED');
      }
      if (route.status === 'active' && route.departure_time && new Date(route.departure_time).getTime() <= Date.now()) {
        throw new Error('TRIP_EXPIRED');
      }
      if (route.available_seats <= 0) {
        throw new Error('NO_SEATS_AVAILABLE');
      }

      const requestRes = await client.query<CarpoolingRequest>(
        `SELECT id, passenger_id, status
         FROM carpooling_requests
         WHERE route_id = $1 AND passenger_id = $2
         ORDER BY created_at DESC LIMIT 1
         FOR UPDATE`,
        [routeId, passengerId]
      );
      const request = requestRes.rows[0];
      if (!request) {
        throw new Error('REQUEST_NOT_FOUND');
      }
      if (request.status !== 'SEAT_REQUESTED') {
        throw new Error('INVALID_REQUEST_STATUS');
      }

      await client.query(
        "UPDATE carpooling_requests SET status = 'SEAT_CONFIRMED', updated_at = NOW() WHERE id = $1",
        [request.id]
      );

      await client.query(
        'UPDATE carpooling_routes SET available_seats = available_seats - 1, updated_at = NOW() WHERE id = $1',
        [routeId]
      );

      const driverContactRes = await client.query<ContactInfo>(
        'SELECT full_name, email, phone_number, whatsapp_link FROM users WHERE id = $1',
        [driverId]
      );
      const passengerContactRes = await client.query<ContactInfo>(
        'SELECT full_name, email, phone_number, whatsapp_link FROM users WHERE id = $1',
        [passengerId]
      );

      await client.query('COMMIT');

      return {
        driverContact: driverContactRes.rows[0],
        passengerContact: passengerContactRes.rows[0],
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Rechaza una solicitud pendiente por parte del conductor.
   */
  async rejectRequestTransaction(routeId: string, driverId: string, passengerId: string): Promise<void> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const routeRes = await client.query<{ id: string; driver_id: string }>(
        'SELECT id, driver_id FROM carpooling_routes WHERE id = $1 FOR UPDATE',
        [routeId]
      );
      const route = routeRes.rows[0];
      if (!route) throw new Error('ROUTE_NOT_FOUND');
      if (route.driver_id !== driverId) throw new Error('NOT_ROUTE_DRIVER');

      const reqRes = await client.query<{ id: string; status: string }>(
        `SELECT id, status FROM carpooling_requests
         WHERE route_id = $1 AND passenger_id = $2 AND status = 'SEAT_REQUESTED'
         FOR UPDATE`,
        [routeId, passengerId]
      );
      if (!reqRes.rows[0]) throw new Error('REQUEST_NOT_FOUND');

      await client.query(
        `UPDATE carpooling_requests SET status = 'SEAT_REJECTED', updated_at = NOW() WHERE id = $1`,
        [reqRes.rows[0].id]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Cancela una solicitud o reserva confirmada del pasajero devolviendo el asiento atómicamente.
   */
  async cancelPassengerBookingTransaction(
    routeId: string,
    passengerId: string
  ): Promise<{ previousStatus: string; restoredSeat: boolean }> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const routeRes = await client.query<{ id: string; status: string }>(
        'SELECT id, COALESCE(status, \'active\') AS status FROM carpooling_routes WHERE id = $1 FOR UPDATE',
        [routeId]
      );
      const route = routeRes.rows[0];
      if (!route) throw new Error('ROUTE_NOT_FOUND');
      if (route.status === 'completed') throw new Error('TRIP_CLOSED');

      const reqRes = await client.query<{ id: string; status: string }>(
        `SELECT id, status FROM carpooling_requests
         WHERE route_id = $1 AND passenger_id = $2 AND status IN ('SEAT_REQUESTED', 'SEAT_CONFIRMED')
         FOR UPDATE`,
        [routeId, passengerId]
      );
      const req = reqRes.rows[0];
      if (!req) throw new Error('REQUEST_NOT_FOUND');

      await client.query(
        `UPDATE carpooling_requests SET status = 'SEAT_CANCELLED', updated_at = NOW() WHERE id = $1`,
        [req.id]
      );

      let restoredSeat = false;
      if (req.status === 'SEAT_CONFIRMED') {
        await client.query(
          `UPDATE carpooling_routes
           SET available_seats = available_seats + 1, updated_at = NOW()
           WHERE id = $1`,
          [routeId]
        );
        restoredSeat = true;
      }

      await client.query('COMMIT');
      return { previousStatus: req.status, restoredSeat };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Cancela o completa un viaje por parte del conductor.
   */
  async updateTripStatusTransaction(
    routeId: string,
    driverId: string,
    nextStatus: 'cancelled' | 'completed'
  ): Promise<{ id: string; status: 'cancelled' | 'completed' }> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const routeRes = await client.query<{ id: string; driver_id: string; status: string }>(
        `SELECT id, driver_id, COALESCE(status, 'active') AS status
         FROM carpooling_routes WHERE id = $1 FOR UPDATE`,
        [routeId]
      );
      const route = routeRes.rows[0];
      if (!route) throw new Error('ROUTE_NOT_FOUND');
      if (route.driver_id !== driverId) throw new Error('NOT_ROUTE_DRIVER');
      if (route.status !== 'active') throw new Error('TRIP_CLOSED');

      await client.query(
        `UPDATE carpooling_routes
         SET status = $2,
             available_seats = CASE WHEN $2 = 'cancelled' THEN 0 ELSE available_seats END,
             updated_at = NOW()
         WHERE id = $1`,
        [routeId, nextStatus]
      );

      if (nextStatus === 'cancelled') {
        await client.query(
          `UPDATE carpooling_requests
           SET status = 'SEAT_CANCELLED', updated_at = NOW()
           WHERE route_id = $1 AND status IN ('SEAT_REQUESTED', 'SEAT_CONFIRMED')`,
          [routeId]
        );
      }

      await client.query('COMMIT');
      return { id: routeId, status: nextStatus };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
