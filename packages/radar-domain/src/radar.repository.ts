import {
  RADAR_TTL_SECONDS,
  RADAR_UNDEFINED_VALUE,
  RADAR_VOTE_THRESHOLD,
  RadarStatusResponse,
} from '@social-unsch/contracts';
import { RadarRedisClient, RadarStore, RadarVoteResult } from './ports';

type LibraryOccupancy = RadarStatusResponse['biblioteca']['floor_1']['occupancy'];

/**
 * Repositorio Redis único del dominio Radar.
 * Garantiza paridad idéntica de claves, TTL, script Lua y formato de `last_updated`
 * entre `apps/api` (modo local) y `apps/radar` (servicio independiente).
 */
export class RedisRadarRepository implements RadarStore {
  constructor(private readonly redis: RadarRedisClient) {}

  private readonly luaVoteScript = `
    local already_voted = redis.call('SISMEMBER', KEYS[1], ARGV[1])
    if already_voted == 1 then
      return {0, -1, "Ya reportaste este estado en la ventana actual"}
    end

    redis.call('SADD', KEYS[1], ARGV[1])
    redis.call('EXPIRE', KEYS[1], ARGV[3])

    local vote_count = redis.call('SCARD', KEYS[1])

    if vote_count >= tonumber(ARGV[4]) then
      redis.call('HSET', KEYS[2], ARGV[6], ARGV[2], 'report_count', tostring(vote_count), 'last_updated', ARGV[5])
      redis.call('EXPIRE', KEYS[2], ARGV[3])

      local num_keys_to_delete = tonumber(ARGV[7])
      for i = 1, num_keys_to_delete do
        redis.call('DEL', ARGV[7 + i])
      end

      return {1, vote_count, "Estado actualizado"}
    end

    return {0, vote_count, "Reporte registrado, esperando más confirmaciones"}
  `;

  /** Lee simultáneamente el estado de los 7 nodos del Campus Radar vía pipeline Redis. */
  async getStatus(): Promise<RadarStatusResponse> {
    const pipeline = this.redis.pipeline();
    pipeline.hgetall('radar:comedor:status');
    pipeline.hgetall('radar:rectorado:status');
    pipeline.hgetall('radar:biblioteca:floor:1:occupancy');
    pipeline.hgetall('radar:biblioteca:floor:2:occupancy');
    pipeline.hgetall('radar:biblioteca:floor:3:occupancy');
    pipeline.hgetall('radar:biblioteca:floor:4:occupancy');
    pipeline.hgetall('radar:campus_alert:status');

    const results = await pipeline.exec();

    if (!results) {
      throw new Error('Error al ejecutar pipeline de Redis');
    }

    const failed = results.find(([error]) => error);
    if (failed) {
      throw failed[0];
    }

    const parseNodeStatus = (
      res: [Error | null, unknown],
      field: 'status' | 'occupancy'
    ) => {
      const data = res[1] as Record<string, string> | null;
      if (!data || Object.keys(data).length === 0) {
        return { value: RADAR_UNDEFINED_VALUE, isDefinite: false };
      }
      return {
        value: field === 'occupancy' ? Number(data.occupancy) : data.status,
        isDefinite: true,
      };
    };

    const comedorInfo = parseNodeStatus(results[0], 'status');
    const rectoradoInfo = parseNodeStatus(results[1], 'status');
    const b1Info = parseNodeStatus(results[2], 'occupancy');
    const b2Info = parseNodeStatus(results[3], 'occupancy');
    const b3Info = parseNodeStatus(results[4], 'occupancy');
    const b4Info = parseNodeStatus(results[5], 'occupancy');
    const campusAlertInfo = parseNodeStatus(results[6], 'status');

    return {
      comedor: {
        status: comedorInfo.value as string,
        is_definite: comedorInfo.isDefinite,
      },
      rectorado: {
        status: rectoradoInfo.value as string,
        is_definite: rectoradoInfo.isDefinite,
      },
      biblioteca: {
        floor_1: { occupancy: b1Info.value as LibraryOccupancy, is_definite: b1Info.isDefinite },
        floor_2: { occupancy: b2Info.value as LibraryOccupancy, is_definite: b2Info.isDefinite },
        floor_3: { occupancy: b3Info.value as LibraryOccupancy, is_definite: b3Info.isDefinite },
        floor_4: { occupancy: b4Info.value as LibraryOccupancy, is_definite: b4Info.isDefinite },
      },
      campus_alert: {
        status: campusAlertInfo.value as string,
        is_definite: campusAlertInfo.isDefinite,
      },
    };
  }

  /** Registra un reporte de tráfico atómicamente con script Lua en Redis. */
  async submitReport(
    node: string,
    statusValue: string,
    userId: string,
    fieldName: 'status' | 'occupancy',
    allSets: string[]
  ): Promise<RadarVoteResult> {
    const setKey = `radar:${node}:reports:${statusValue.replace(/\s+/g, '_')}`;
    let hashKey = `radar:${node}:status`;
    if (node.startsWith('biblioteca_floor_')) {
      const floor = node.replace('biblioteca_floor_', '');
      hashKey = `radar:biblioteca:floor:${floor}:occupancy`;
    }

    const currentTimestamp = Math.floor(Date.now() / 1000).toString();
    const ttl = String(RADAR_TTL_SECONDS);
    const threshold = String(RADAR_VOTE_THRESHOLD);

    const rawResult = await this.redis.eval(
      this.luaVoteScript,
      2,
      setKey,
      hashKey,
      userId,
      statusValue,
      ttl,
      threshold,
      currentTimestamp,
      fieldName,
      allSets.length.toString(),
      ...allSets
    );

    const [updated, votesCount, message] = rawResult as [number, number, string];

    if (votesCount === -1) {
      return {
        updated: false,
        votesCount: 0,
        message,
      };
    }

    return {
      updated: updated === 1,
      votesCount,
      message,
    };
  }
}
