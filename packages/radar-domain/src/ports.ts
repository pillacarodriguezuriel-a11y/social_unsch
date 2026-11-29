import type { RadarStatusResponse } from '@social-unsch/contracts';

export type { RadarStatusResponse };

/**
 * Operaciones mínimas de pipeline Redis requeridas por el repositorio de Radar.
 * Permite satisfacer el contrato estructuralmente con `ioredis` sin acoplar el paquete al cliente.
 */
export interface RadarRedisPipeline {
  hgetall(key: string): RadarRedisPipeline;
  exec(): Promise<Array<[Error | null, unknown]> | null>;
}

/**
 * Puerto estructural mínimo de Redis para Campus Radar.
 */
export interface RadarRedisClient {
  pipeline(): RadarRedisPipeline;
  eval(
    script: string,
    numKeys: number,
    ...args: Array<string | number>
  ): Promise<unknown>;
}

/** Resultado de registrar un voto en Campus Radar. */
export interface RadarVoteResult {
  updated: boolean;
  votesCount: number;
  message: string;
}

/** Puerto de almacenamiento del radar. */
export interface RadarStore {
  getStatus(): Promise<RadarStatusResponse>;
  submitReport(
    node: string,
    statusValue: string,
    userId: string,
    fieldName: 'status' | 'occupancy',
    allSets: string[]
  ): Promise<RadarVoteResult>;
}
