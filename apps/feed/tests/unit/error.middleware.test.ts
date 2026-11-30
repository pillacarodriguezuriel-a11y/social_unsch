import { Request, Response, NextFunction } from 'express';
import { FeedError } from '@social-unsch/feed-domain';
import { errorMiddleware } from '../../src/middlewares/error.middleware';

function createMockRes(options: { withLocals?: boolean; headersSent?: boolean } = {}): Response {
  const res: Partial<Response> = {
    headersSent: options.headersSent ?? false,
    ...(options.withLocals === false ? {} : { locals: {} }),
  };
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res as Response;
}

describe('Feed errorMiddleware', () => {
  const req = { headers: { 'x-request-id': 'req-feed-1' } } as unknown as Request;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  it('delega a next(err) si headersSent ya es true', () => {
    const res = createMockRes({ headersSent: true });
    const next = jest.fn() as NextFunction;
    const err = new Error('Late failure');
    errorMiddleware(err, req, res, next);
    expect(next).toHaveBeenCalledWith(err);
    expect(res.status).not.toHaveBeenCalled();
  });

  it('mapea FeedError directamente y crea res.locals si falta', () => {
    const res = createMockRes({ withLocals: false });
    const next = jest.fn() as NextFunction;
    errorMiddleware(new FeedError('Contenido vacío', 400, 'ERR_FEED_INVALID'), req, res, next);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: true,
      message: 'Contenido vacío',
      code: 'ERR_FEED_INVALID',
    });
  });

  it('mapea SyntaxError JSON malformado a 400 ERR_VALIDATION_INVALID_FIELDS', () => {
    const res = createMockRes();
    const next = jest.fn() as NextFunction;
    const syntaxErr = Object.assign(new SyntaxError('Unexpected token'), { status: 400, body: '{bad' });
    errorMiddleware(syntaxErr, req, res, next);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: true,
      message: 'El cuerpo JSON de la solicitud está malformado.',
      code: 'ERR_VALIDATION_INVALID_FIELDS',
    });
  });

  it('enmascara errores desconocidos y usa fallbacks cuando faltan metadatos', () => {
    const res = createMockRes();
    const next = jest.fn() as NextFunction;
    errorMiddleware({} as Error, {} as Request, res, next);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      error: true,
      message: 'Ha ocurrido un error interno en el servidor. Inténtelo más tarde.',
      code: 'ERR_SERVER_INTERNAL_ERROR',
    });
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });
});
