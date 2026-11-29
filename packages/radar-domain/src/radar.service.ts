import {
  RADAR_CAMPUS_ALERT_STATUSES,
  RADAR_COMEDOR_STATUSES,
  RADAR_LIBRARY_OCCUPANCY_MAX,
  RADAR_LIBRARY_OCCUPANCY_MIN,
  RADAR_NODES,
  RADAR_RECTORADO_STATUSES,
} from '@social-unsch/contracts';
import { RadarError } from './errors';
import { RadarStatusResponse, RadarStore, RadarVoteResult } from './ports';

const COMMON_OCCUPANCY_VALUES = [
  '0', '10', '20', '25', '30', '40', '50', '60', '70', '75', '80', '90', '100',
];

/**
 * Servicio de dominio único para Campus Radar, compartido por `apps/api` (modo local)
 * y `apps/radar` (servicio independiente).
 */
export class RadarService {
  private readonly allowedNodes: readonly string[] = RADAR_NODES;
  private readonly allowedComedorStatuses: readonly string[] = RADAR_COMEDOR_STATUSES;
  private readonly allowedRectoradoStatuses: readonly string[] = RADAR_RECTORADO_STATUSES;
  private readonly allowedAlertStatuses: readonly string[] = RADAR_CAMPUS_ALERT_STATUSES;

  constructor(private readonly radarRepository: RadarStore) {}

  /** Obtiene el estado consolidado del Campus Radar. */
  async getStatus(): Promise<RadarStatusResponse> {
    return this.radarRepository.getStatus();
  }

  /**
   * Valida nodo y estado/aforo según el contrato canónico y registra el reporte de forma atómica.
   */
  async submitReport(
    node: string,
    status: string,
    userId: string
  ): Promise<RadarVoteResult> {
    if (typeof node !== 'string' || !this.allowedNodes.includes(node)) {
      throw new RadarError(
        'El nodo del radar especificado no es válido.',
        400,
        'ERR_RADAR_INVALID_NODE'
      );
    }

    if (typeof status !== 'string') {
      throw new RadarError(
        'El estado reportado debe ser una cadena de texto válida.',
        400,
        'ERR_VALIDATION_INVALID_FIELDS'
      );
    }

    let fieldName: 'status' | 'occupancy' = 'status';
    let allPossibleSets: string[] = [];
    let normalizedStatus = status;

    if (node === 'comedor') {
      if (!this.allowedComedorStatuses.includes(status)) {
        throw new RadarError(
          'El estado reportado para el comedor no es válido.',
          400,
          'ERR_RADAR_INVALID_STATUS'
        );
      }
      fieldName = 'status';
      allPossibleSets = this.allowedComedorStatuses.map(
        (s) => `radar:comedor:reports:${s.replace(/\s+/g, '_')}`
      );
    } else if (node === 'rectorado') {
      if (!this.allowedRectoradoStatuses.includes(status)) {
        throw new RadarError(
          'El estado reportado para el rectorado no es válido.',
          400,
          'ERR_RADAR_INVALID_STATUS'
        );
      }
      fieldName = 'status';
      allPossibleSets = this.allowedRectoradoStatuses.map(
        (s) => `radar:rectorado:reports:${s.replace(/\s+/g, '_')}`
      );
    } else if (node.startsWith('biblioteca_floor_')) {
      const trimmed = status.trim();
      const occupancyVal = /^-?\d+$/.test(trimmed) ? Number(trimmed) : NaN;
      if (
        !Number.isInteger(occupancyVal) ||
        occupancyVal < RADAR_LIBRARY_OCCUPANCY_MIN ||
        occupancyVal > RADAR_LIBRARY_OCCUPANCY_MAX
      ) {
        throw new RadarError(
          'El aforo de la biblioteca debe ser un porcentaje entero entre 0 y 100.',
          400,
          'ERR_RADAR_INVALID_STATUS'
        );
      }
      normalizedStatus = String(occupancyVal);
      fieldName = 'occupancy';
      allPossibleSets = Array.from(new Set([...COMMON_OCCUPANCY_VALUES, normalizedStatus])).map(
        (val) => `radar:${node}:reports:${val}`
      );
    } else {
      // campus_alert (último miembro posible de RADAR_NODES)
      if (!this.allowedAlertStatuses.includes(status)) {
        throw new RadarError(
          'El estado reportado para la alerta de campus no es válido.',
          400,
          'ERR_RADAR_INVALID_STATUS'
        );
      }
      fieldName = 'status';
      allPossibleSets = this.allowedAlertStatuses.map(
        (s) => `radar:campus_alert:reports:${s.replace(/\s+/g, '_')}`
      );
    }

    return this.radarRepository.submitReport(
      node,
      normalizedStatus,
      userId,
      fieldName,
      allPossibleSets
    );
  }
}
