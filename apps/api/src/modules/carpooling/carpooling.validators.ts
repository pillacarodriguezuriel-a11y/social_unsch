import { z } from 'zod';

export const carpoolingRouteIdSchema = z.string().uuid();

export const carpoolingConfirmRequestSchema = z.object({
  passenger_id: z.string().uuid({ message: 'El identificador del pasajero debe ser un UUID válido.' }),
});
