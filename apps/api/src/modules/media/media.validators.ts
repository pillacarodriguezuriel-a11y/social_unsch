import { z } from 'zod';

export const mediaIdParamSchema = z.string().uuid({
  message: 'El identificador de archivo debe ser un UUID válido.',
});

export const reserveMediaSchema = z.object({
  purpose: z.enum(['feed_image', 'marketplace_image', 'wiki_document'], {
    message: 'El propósito debe ser feed_image, marketplace_image o wiki_document.',
  }),
  original_filename: z
    .string()
    .trim()
    .min(1, { message: 'El nombre original del archivo es obligatorio.' })
    .max(255, { message: 'El nombre del archivo no puede exceder 255 caracteres.' }),
  declared_size_bytes: z
    .number()
    .int()
    .positive({ message: 'El tamaño declarado debe ser un entero positivo.' })
    .max(10 * 1024 * 1024, { message: 'El tamaño declarado excede el límite máximo permitido (10 MB).' }),
});
