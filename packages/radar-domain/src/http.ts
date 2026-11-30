import { RADAR_VOTE_THRESHOLD } from '@social-unsch/contracts';
import type { RadarService } from './radar.service';

export interface RadarHttpResult {
  status: number;
  body: unknown;
}

export interface SubmitReportInput {
  body: unknown;
  userId?: string;
}

const unauthenticated: RadarHttpResult = {
  status: 401,
  body: {
    error: true,
    message: 'Usuario no autenticado en el contexto.',
    code: 'ERR_AUTH_UNAUTHORIZED',
  },
};

const invalidFields: RadarHttpResult = {
  status: 400,
  body: {
    error: true,
    message: 'Faltan parámetros requeridos: node y status (deben ser cadenas de texto no vacías).',
    code: 'ERR_VALIDATION_INVALID_FIELDS',
  },
};

/**
 * Manejadores HTTP del dominio Radar, sin framework.
 * Compartidos entre `apps/api` (modo local) y `apps/radar` (servicio independiente).
 */
export class RadarHttpHandlers {
  constructor(private readonly radarService: RadarService) {}

  async getStatus(): Promise<RadarHttpResult> {
    const status = await this.radarService.getStatus();
    return { status: 200, body: status };
  }

  async submitReport({ body, userId }: SubmitReportInput): Promise<RadarHttpResult> {
    if (!userId) {
      return unauthenticated;
    }

    const payload = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const node = payload.node;
    const status = payload.status;

    if (
      typeof node !== 'string' ||
      typeof status !== 'string' ||
      node.trim().length === 0 ||
      status.trim().length === 0
    ) {
      return invalidFields;
    }

    const result = await this.radarService.submitReport(node, status, userId);

    if (result.updated) {
      return {
        status: 200,
        body: {
          message: `Reporte registrado. Estado actualizado a: ${status.trim()}.`,
          updated: true,
          current_status: status.trim(),
        },
      };
    }

    return {
      status: 200,
      body: {
        message: 'Reporte registrado. Se necesitan más confirmaciones para actualizar el estado.',
        updated: false,
        votes_current: result.votesCount,
        votes_required: RADAR_VOTE_THRESHOLD,
      },
    };
  }
}
