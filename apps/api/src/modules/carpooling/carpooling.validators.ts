import { z } from 'zod';

export const carpoolingRouteIdSchema = z.string().uuid({
  message: 'El identificador de ruta debe ser un UUID válido.',
});

export const carpoolingConfirmRequestSchema = z.object({
  passenger_id: z.string().uuid({ message: 'El identificador del pasajero debe ser un UUID válido.' }),
});

// Exige fecha/hora ISO-8601 con zona horaria explícita (Z o +/-HH:MM)
const isoWithTimezoneRegex = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

export const createCarpoolingTripSchema = z.object({
  origin_district: z.string().trim().min(2, 'Indica el distrito o punto de origen.').max(100),
  destination: z.string().trim().min(2, 'Indica el destino en el campus o ciudad.').max(150),
  destination_pavilion_code: z.string().trim().max(10).nullable().optional(),
  departure_time: z
    .string()
    .trim()
    .regex(isoWithTimezoneRegex, {
      message: 'La fecha y hora de salida debe incluir zona horaria explícita (formato ISO-8601, ej. 2026-12-10T07:30:00-05:00).',
    }),
  available_seats: z
    .number()
    .int()
    .min(1, 'Debes ofrecer al menos 1 asiento.')
    .max(6, 'El máximo permitido es de 6 asientos por viaje.'),
  price_soles: z
    .number()
    .min(0, 'El aporte económico no puede ser negativo.')
    .max(100, 'El aporte económico máximo permitido es S/. 100.00.')
    .default(0),
  driver_alias: z.string().trim().min(2, 'Indica un alias visible de conductor.').max(50),
  notes: z.string().trim().max(500).optional(),
});
