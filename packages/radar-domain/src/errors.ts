/**
 * Error de dominio para Campus Radar, agnóstico del framework HTTP.
 * Expone tanto `errorCode` como `code` para compatibilidad con middlewares de API y Radar.
 */
export class RadarError extends Error {
  public readonly statusCode: number;
  public readonly errorCode: string;
  public readonly code: string;

  constructor(message: string, statusCode: number, errorCode: string) {
    super(message);
    this.name = 'RadarError';
    this.statusCode = statusCode;
    this.errorCode = errorCode;
    this.code = errorCode;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
