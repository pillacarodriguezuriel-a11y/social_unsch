import { RADAR_VOTE_THRESHOLD } from '@social-unsch/contracts';
import { RadarHttpHandlers, RadarService } from '../src';

describe('packages/radar-domain - RadarHttpHandlers', () => {
  const mockStore = {
    getStatus: jest.fn(),
    submitReport: jest.fn(),
  };
  const service = new RadarService(mockStore);
  const handlers = new RadarHttpHandlers(service);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('getStatus() devuelve 200 con el estado del servicio', async () => {
    const payload = {
      comedor: { status: 'fluid', is_definite: true },
      rectorado: { status: 'indefinido', is_definite: false },
      biblioteca: {
        floor_1: { occupancy: 'indefinido', is_definite: false },
        floor_2: { occupancy: 'indefinido', is_definite: false },
        floor_3: { occupancy: 'indefinido', is_definite: false },
        floor_4: { occupancy: 'indefinido', is_definite: false },
      },
      campus_alert: { status: 'indefinido', is_definite: false },
    };
    mockStore.getStatus.mockResolvedValue(payload);

    const res = await handlers.getStatus();
    expect(res).toEqual({ status: 200, body: payload });
  });

  it('submitReport() devuelve 401 si falta userId', async () => {
    const res = await handlers.submitReport({ body: { node: 'comedor', status: 'fluid' } });
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ error: true, code: 'ERR_AUTH_UNAUTHORIZED' });
  });

  it('submitReport() devuelve 400 ante cuerpo faltante, campos vacíos o no textuales', async () => {
    for (const body of [
      undefined,
      null,
      {},
      { node: 'comedor' },
      { node: 'comedor', status: '' },
      { node: 'comedor', status: 50 },
      { node: 123, status: 'fluid' },
    ]) {
      const res = await handlers.submitReport({ body, userId: 'u-1' });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ error: true, code: 'ERR_VALIDATION_INVALID_FIELDS' });
    }
  });

  it('submitReport() devuelve 200 con current_status cuando alcanza consenso', async () => {
    mockStore.submitReport.mockResolvedValue({ updated: true, votesCount: 3, message: 'ok' });

    const res = await handlers.submitReport({
      body: { node: 'comedor', status: 'fluid' },
      userId: 'u-1',
    });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      message: 'Reporte registrado. Estado actualizado a: fluid.',
      updated: true,
      current_status: 'fluid',
    });
  });

  it('submitReport() devuelve 200 con votes_current y votes_required cuando faltan votos', async () => {
    mockStore.submitReport.mockResolvedValue({ updated: false, votesCount: 1, message: 'pending' });

    const res = await handlers.submitReport({
      body: { node: 'biblioteca_floor_1', status: '40' },
      userId: 'u-1',
    });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      message: 'Reporte registrado. Se necesitan más confirmaciones para actualizar el estado.',
      updated: false,
      votes_current: 1,
      votes_required: RADAR_VOTE_THRESHOLD,
    });
  });
});
