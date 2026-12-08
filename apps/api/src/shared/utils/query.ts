import { Request } from 'express';

/**
 * Extrae una cadena no vacía de un parámetro query opcional.
 */
export function parseOptionalString(raw: unknown): string | undefined {
  return typeof raw === 'string' && raw.length > 0 ? raw : undefined;
}

/**
 * Extrae un entero positivo de un parámetro query opcional o retorna el valor por defecto.
 */
export function parseOptionalPositiveInt(raw: unknown): number | undefined;
export function parseOptionalPositiveInt(raw: unknown, fallback: number): number;
export function parseOptionalPositiveInt(raw: unknown, fallback?: number): number | undefined {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/**
 * Genera clave estable de rate limiting por usuario autenticado (con respaldo en IP).
 */
export function rateLimitKeyByUser(prefix: string): (req: Request) => string {
  return (req: Request) => `${prefix}:${req.user?.user_id ?? req.ip}`;
}
