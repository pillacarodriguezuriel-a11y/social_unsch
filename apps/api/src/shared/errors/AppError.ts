import { z, ZodTypeAny } from 'zod';

/**
 * Clase base para errores personalizados de la aplicación.
 * Permite capturar errores de negocio y validación de forma uniforme.
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly errorCode: string;

  constructor(message: string, statusCode: number, errorCode: string) {
    super(message);
    this.statusCode = statusCode;
    this.errorCode = errorCode;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * Valida una entrada contra un esquema Zod y lanza AppError 400 si falla.
 */
export function parseOrThrow<S extends ZodTypeAny>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new AppError(parsed.error.issues[0].message, 400, 'ERR_VALIDATION_INVALID_FIELDS');
  }
  return parsed.data;
}
