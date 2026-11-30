import {
  RADAR_CAMPUS_ALERT_STATUSES,
  RADAR_COMEDOR_STATUSES,
  RADAR_RECTORADO_STATUSES,
  RADAR_TTL_SECONDS,
  RADAR_UNDEFINED_VALUE,
  RADAR_VOTE_THRESHOLD,
} from '@social-unsch/contracts';
import { RadarError, RadarService, RedisRadarRepository } from '../src';

const buildPipeline = (results: Array<[Error | null, Record<string, string> | null]> | null) => ({
  hgetall: jest.fn().mockReturnThis(),
  exec: jest.fn().mockResolvedValue(results),
});

describe('packages/radar-domain - RedisRadarRepository & RadarService', () => {
  let mockRedis: { pipeline: jest.Mock; eval: jest.Mock };
  let repo: RedisRadarRepository;
  let service: RadarService;

  beforeEach(() => {
    mockRedis = {
      pipeline: jest.fn(),
      eval: jest.fn(),
    };
    repo = new RedisRadarRepository(mockRedis);
    service = new RadarService(repo);
  });

  describe('getStatus()', () => {
    it('devuelve indefinido cuando no hay hashes en Redis', async () => {
      mockRedis.pipeline.mockReturnValue(buildPipeline(Array(7).fill([null, null])));
      const status = await service.getStatus();
      expect(status.comedor).toEqual({ status: RADAR_UNDEFINED_VALUE, is_definite: false });
      expect(status.biblioteca.floor_1).toEqual({ occupancy: RADAR_UNDEFINED_VALUE, is_definite: false });
    });

    it('mapea hashes existentes a texto y aforos numéricos', async () => {
      mockRedis.pipeline.mockReturnValue(
        buildPipeline([
          [null, { status: 'fluid', report_count: '3', last_updated: '1760000000' }],
          [null, { status: 'waiting_15', report_count: '3', last_updated: '1760000000' }],
          [null, { occupancy: '25', report_count: '3', last_updated: '1760000000' }],
          [null, { occupancy: '50', report_count: '3', last_updated: '1760000000' }],
          [null, { occupancy: '75', report_count: '3', last_updated: '1760000000' }],
          [null, {}],
          [null, { status: 'cultural_event', report_count: '3', last_updated: '1760000000' }],
        ])
      );

      const status = await service.getStatus();
      expect(status.comedor).toEqual({ status: 'fluid', is_definite: true });
      expect(status.rectorado).toEqual({ status: 'waiting_15', is_definite: true });
      expect(status.biblioteca.floor_1).toEqual({ occupancy: 25, is_definite: true });
      expect(status.biblioteca.floor_4).toEqual({ occupancy: RADAR_UNDEFINED_VALUE, is_definite: false });
      expect(status.campus_alert).toEqual({ status: 'cultural_event', is_definite: true });
    });

    it('propaga error si pipeline.exec devuelve null o falla un comando', async () => {
      mockRedis.pipeline.mockReturnValueOnce(buildPipeline(null));
      await expect(service.getStatus()).rejects.toThrow('Error al ejecutar pipeline de Redis');

      const partial: Array<[Error | null, Record<string, string> | null]> = Array(7).fill([null, {}]);
      partial[2] = [new Error('Redis timeout'), null];
      mockRedis.pipeline.mockReturnValueOnce(buildPipeline(partial));
      await expect(service.getStatus()).rejects.toThrow('Redis timeout');
    });
  });

  describe('submitReport()', () => {
    it('rechaza nodos desconocidos o no textuales', async () => {
      await expect(service.submitReport('piscina', 'fluid', 'u1')).rejects.toMatchObject({
        statusCode: 400,
        errorCode: 'ERR_RADAR_INVALID_NODE',
      });
      await expect(service.submitReport(123 as unknown as string, 'fluid', 'u1')).rejects.toBeInstanceOf(RadarError);
    });

    it('rechaza status no textual', async () => {
      await expect(service.submitReport('comedor', 50 as unknown as string, 'u1')).rejects.toMatchObject({
        statusCode: 400,
        errorCode: 'ERR_VALIDATION_INVALID_FIELDS',
      });
    });

    it('acepta todos los estados bilingües de comedor, rectorado y campus_alert', async () => {
      mockRedis.eval.mockResolvedValue([0, 1, 'ok']);

      for (const s of RADAR_COMEDOR_STATUSES) {
        await expect(service.submitReport('comedor', s, 'u1')).resolves.toMatchObject({ updated: false, votesCount: 1 });
      }
      for (const s of RADAR_RECTORADO_STATUSES) {
        await expect(service.submitReport('rectorado', s, 'u1')).resolves.toMatchObject({ updated: false, votesCount: 1 });
      }
      for (const s of RADAR_CAMPUS_ALERT_STATUSES) {
        await expect(service.submitReport('campus_alert', s, 'u1')).resolves.toMatchObject({ updated: false, votesCount: 1 });
      }
    });

    it('rechaza estados inválidos en comedor, rectorado y campus_alert', async () => {
      await expect(service.submitReport('comedor', 'invalido', 'u1')).rejects.toMatchObject({
        errorCode: 'ERR_RADAR_INVALID_STATUS',
      });
      await expect(service.submitReport('rectorado', 'invalido', 'u1')).rejects.toMatchObject({
        errorCode: 'ERR_RADAR_INVALID_STATUS',
      });
      await expect(service.submitReport('campus_alert', 'invalido', 'u1')).rejects.toMatchObject({
        errorCode: 'ERR_RADAR_INVALID_STATUS',
      });
    });

    it('valida enteros estrictos 0..100 para biblioteca_floor_1..4 (rechaza decimales)', async () => {
      mockRedis.eval.mockResolvedValue([1, 3, 'Estado actualizado']);
      const ok = await service.submitReport('biblioteca_floor_2', ' 50 ', 'u1');
      expect(ok).toEqual({ updated: true, votesCount: 3, message: 'Estado actualizado' });
      const evalArgs = mockRedis.eval.mock.calls[0];
      expect(evalArgs.slice(0, 10)).toEqual([
        expect.any(String),
        2,
        'radar:biblioteca_floor_2:reports:50',
        'radar:biblioteca:floor:2:occupancy',
        'u1',
        '50',
        String(RADAR_TTL_SECONDS),
        String(RADAR_VOTE_THRESHOLD),
        expect.stringMatching(/^\d+$/),
        'occupancy',
      ]);
      expect(Number(evalArgs[10])).toBeGreaterThanOrEqual(1);
      expect(evalArgs.slice(11)).toContain('radar:biblioteca_floor_2:reports:50');

      for (const invalid of ['50.5', '-1', '101', 'alta', '1e2', '']) {
        await expect(service.submitReport('biblioteca_floor_1', invalid, 'u1')).rejects.toMatchObject({
          statusCode: 400,
          errorCode: 'ERR_RADAR_INVALID_STATUS',
        });
      }
    });

    it('normaliza votesCount = -1 (voto repetido) a votesCount = 0', async () => {
      mockRedis.eval.mockResolvedValue([0, -1, 'Ya reportaste este estado en la ventana actual']);
      const res = await service.submitReport('comedor', 'fluid', 'u1');
      expect(res).toEqual({
        updated: false,
        votesCount: 0,
        message: 'Ya reportaste este estado en la ventana actual',
      });
    });
  });
});
