import { Request, Response, NextFunction } from 'express';
import { RadarError } from '@social-unsch/radar-domain';
import { errorMiddleware, RadarAppError } from '../../src/middlewares/error.middleware';

function createMockRes(withLocals = true): Response {
  const res: Partial<Response> = withLocals ? { locals: {} } : {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res as Response;
}

describe('Radar errorMiddleware', () => {
  const req = { headers: { 'x-request-id': 'req-radar-1' } } as unknown as Request;
  const next = jest.fn() as NextFunction;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  it('mapea RadarError directamente sin filtrar detalles', () => {
    const res = createMockRes(false);
    errorMiddleware(new RadarError('Nodo inválido', 400, 'ERR_RADAR_INVALID_NODE'), req, res, next);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: true,
      message: 'Nodo inválido',
      code: 'ERR_RADAR_INVALID_NODE',
    });
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('mapea SyntaxError JSON malformado a 400 ERR_VALIDATION_INVALID_FIELDS', () => {
    const res = createMockRes();
    const err = Object.assign(new SyntaxError('Unexpected token'), { status: 400, body: '{bad' });
    errorMiddleware(err, req, res, next);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: true,
      message: 'El cuerpo JSON de la solicitud está malformado.',
      code: 'ERR_VALIDATION_INVALID_FIELDS',
    });
  });

  it('maneja RadarAppError con status < 500 sin registrar error interno', () => {
    const res = createMockRes();
    const err = new RadarAppError('No autorizado en nodo', 403, 'ERR_RADAR_FORBIDDEN');
    expect(err.name).toBe('RadarAppError');
    errorMiddleware(err, req, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      error: true,
      message: 'No autorizado en nodo',
      code: 'ERR_RADAR_FORBIDDEN',
    });
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('enmascara errores 500+ y usa fallbacks seguros cuando faltan propiedades', () => {
    const res = createMockRes();
    errorMiddleware({}, {} as Request, res, next);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      error: true,
      message: 'Error interno del servidor. Por favor, intente más tarde.',
      code: 'ERR_SERVER_INTERNAL_ERROR',
    });
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });
});
