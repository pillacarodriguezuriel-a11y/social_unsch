jest.mock('../../src/config/database', () => ({
  pool: {
    query: jest.fn(),
    connect: jest.fn(),
  },
}));

jest.mock('../../src/config/jwt', () => ({
  signAccessToken: jest.fn(),
  verifyAccessToken: jest.fn(),
}));

import request from 'supertest';
import { pool } from '../../src/config/database';
import { verifyAccessToken, TokenPayload } from '../../src/config/jwt';
import { createTestApp } from '../helpers/test-app';

const app = createTestApp({ rateLimitEnabled: false });
const mockQuery = pool.query as jest.Mock;
const mockConnect = pool.connect as jest.Mock;
const mockVerify = verifyAccessToken as jest.Mock;

const driverId = '11111111-1111-4111-8111-111111111111';
const passengerId = '22222222-2222-4222-8222-222222222222';
const routeId = '33333333-3333-4333-8333-333333333333';

const tokenFor = (userId: string): TokenPayload => ({
  jti: `jti-${userId}`,
  user_id: userId,
  role: 'student',
  school_id: 20,
  has_accepted_terms: true,
  facultad_id: 5,
  escuela_id: 20,
  ciclo: 6,
});

describe('Carpooling Extended Lifecycle (Publish, Reject, Cancel Booking, Cancel/Complete Trip)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('publishes a future trip with explicit timezone and rejects past or timezone-less timestamps', async () => {
    mockVerify.mockReturnValue(tokenFor(driverId));

    // Missing timezone -> 400
    const noTz = await request(app)
      .post('/api/v1/carpooling')
      .set('Authorization', 'Bearer tok')
      .send({
        origin_district: 'Ayacucho',
        destination: 'Pabellón W',
        departure_time: '2026-12-20T07:30:00',
        available_seats: 3,
        price_soles: 1.5,
        driver_alias: 'Ruta UNSCH',
      });
    expect(noTz.status).toBe(400);

    // Past departure -> 400 ERR_CARPOOLING_PAST_DEPARTURE
    const pastDate = new Date(Date.now() - 3600_000).toISOString();
    const pastRes = await request(app)
      .post('/api/v1/carpooling')
      .set('Authorization', 'Bearer tok')
      .send({
        origin_district: 'Ayacucho',
        destination: 'Pabellón W',
        departure_time: pastDate,
        available_seats: 3,
        price_soles: 1.5,
        driver_alias: 'Ruta UNSCH',
      });
    expect(pastRes.status).toBe(400);
    expect(pastRes.body.code).toBe('ERR_CARPOOLING_PAST_DEPARTURE');

    // Valid future departure -> 201
    const futureDate = new Date(Date.now() + 2 * 3600_000).toISOString();
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: routeId,
          driver_id: driverId,
          origin_district: 'Ayacucho',
          destination: 'Pabellón W',
          departure_time: futureDate,
          available_seats: 3,
          total_seats: 3,
          price_soles: 1.5,
          driver_alias: 'Ruta UNSCH',
          status: 'active',
        },
      ],
    });
    const okRes = await request(app)
      .post('/api/v1/carpooling')
      .set('Authorization', 'Bearer tok')
      .send({
        origin_district: 'Ayacucho',
        destination: 'Pabellón W',
        departure_time: futureDate,
        available_seats: 3,
        price_soles: 1.5,
        driver_alias: 'Ruta UNSCH',
      });
    expect(okRes.status).toBe(201);
    expect(okRes.body.data.route_id).toBe(routeId);
  });

  it('rejects booking on cancelled or expired trips', async () => {
    mockVerify.mockReturnValue(tokenFor(passengerId));

    // Cancelled trip -> 400 ERR_CARPOOLING_TRIP_CLOSED
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: routeId,
          driver_id: driverId,
          departure_time: new Date(Date.now() + 3600_000),
          available_seats: 2,
          status: 'cancelled',
        },
      ],
    });
    const closedRes = await request(app)
      .post(`/api/v1/carpooling/${routeId}/request`)
      .set('Authorization', 'Bearer tok');
    expect(closedRes.status).toBe(400);
    expect(closedRes.body.code).toBe('ERR_CARPOOLING_TRIP_CLOSED');

    // Expired trip -> 400 ERR_CARPOOLING_TRIP_EXPIRED
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: routeId,
          driver_id: driverId,
          departure_time: new Date(Date.now() - 3600_000),
          available_seats: 2,
          status: 'active',
        },
      ],
    });
    const expRes = await request(app)
      .post(`/api/v1/carpooling/${routeId}/request`)
      .set('Authorization', 'Bearer tok');
    expect(expRes.status).toBe(400);
    expect(expRes.body.code).toBe('ERR_CARPOOLING_TRIP_EXPIRED');
  });

  it('handles passenger cancel-booking restoring seat, driver reject, cancel, complete, and my/trips + my/bookings', async () => {
    // Passenger cancels confirmed booking -> seat restored atomically
    mockVerify.mockReturnValue(tokenFor(passengerId));
    const clientCancelBk = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clientCancelBk);
    clientCancelBk.query
      .mockResolvedValueOnce(undefined) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id: routeId, status: 'active' }] })
      .mockResolvedValueOnce({ rows: [{ id: 'req-1', status: 'SEAT_CONFIRMED' }] })
      .mockResolvedValueOnce(undefined) // UPDATE SEAT_CANCELLED
      .mockResolvedValueOnce(undefined) // UPDATE available_seats + 1
      .mockResolvedValueOnce(undefined); // COMMIT

    const cancelBk = await request(app)
      .patch(`/api/v1/carpooling/${routeId}/cancel-booking`)
      .set('Authorization', 'Bearer tok');
    expect(cancelBk.status).toBe(200);
    expect(cancelBk.body.data.restored_seat).toBe(true);

    // Driver rejects request
    mockVerify.mockReturnValue(tokenFor(driverId));
    const clientRej = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clientRej);
    clientRej.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: routeId, driver_id: driverId }] })
      .mockResolvedValueOnce({ rows: [{ id: 'req-2', status: 'SEAT_REQUESTED' }] })
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined);

    const rejRes = await request(app)
      .patch(`/api/v1/carpooling/${routeId}/reject`)
      .set('Authorization', 'Bearer tok')
      .send({ passenger_id: passengerId });
    expect(rejRes.status).toBe(200);

    // Driver completes trip
    const clientComp = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clientComp);
    clientComp.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: routeId, driver_id: driverId, status: 'active' }] })
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined);

    const compRes = await request(app)
      .patch(`/api/v1/carpooling/${routeId}/complete`)
      .set('Authorization', 'Bearer tok');
    expect(compRes.status).toBe(200);
    expect(compRes.body.data.status).toBe('completed');

    // Driver cancels another active trip
    const clientCancelTrip = { query: jest.fn(), release: jest.fn() };
    mockConnect.mockResolvedValueOnce(clientCancelTrip);
    clientCancelTrip.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [{ id: routeId, driver_id: driverId, status: 'active' }] })
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined);

    const cancelTripRes = await request(app)
      .patch(`/api/v1/carpooling/${routeId}/cancel`)
      .set('Authorization', 'Bearer tok');
    expect(cancelTripRes.status).toBe(200);
    expect(cancelTripRes.body.data.status).toBe('cancelled');

    // Detail, my/trips, my/bookings
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: routeId, driver_id: driverId, origin_district: 'Ayacucho', destination: 'UNSCH', departure_time: new Date(), available_seats: 2, price_soles: 1.5, driver_alias: 'Alias', status: 'active' }],
    });
    const detailRes = await request(app).get(`/api/v1/carpooling/${routeId}`).set('Authorization', 'Bearer tok');
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.is_driver).toBe(true);

    mockQuery.mockResolvedValueOnce({ rows: [] });
    const myTripsRes = await request(app).get('/api/v1/carpooling/my/trips').set('Authorization', 'Bearer tok');
    expect(myTripsRes.status).toBe(200);

    mockQuery.mockResolvedValueOnce({ rows: [] });
    const myBookingsRes = await request(app).get('/api/v1/carpooling/my/bookings').set('Authorization', 'Bearer tok');
    expect(myBookingsRes.status).toBe(200);
  });
});
