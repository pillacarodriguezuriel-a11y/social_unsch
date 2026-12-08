import { z } from 'zod';

export const MARKETPLACE_CATEGORIES = [
  'Libros / Copias',
  'Útiles de Escritorio',
  'Herramientas / Equipos',
  'Snacks / Comida',
  'Otros',
] as const;

export const MARKETPLACE_CONDITIONS = ['new', 'like_new', 'used'] as const;
export const MARKETPLACE_STATUSES = ['available', 'reserved', 'sold'] as const;
export const MARKETPLACE_CURRENCIES = ['PEN', 'USD'] as const;

export const marketplaceItemIdSchema = z.string().uuid({
  message: 'El identificador del artículo debe ser un UUID válido.',
});

export const createMarketplaceItemSchema = z
  .object({
    title: z.string().trim().min(3, 'El título debe tener al menos 3 caracteres.').max(180),
    description: z.string().trim().min(10, 'La descripción debe tener al menos 10 caracteres.').max(2000),
    category: z.enum(MARKETPLACE_CATEGORIES, { message: 'Categoría no válida.' }),
    condition: z.enum(MARKETPLACE_CONDITIONS, { message: 'Estado de conservación no válido.' }),
    is_barter: z.boolean().default(false),
    price_cents: z.number().int().positive().max(100_000_00).nullable().optional(),
    currency: z.enum(MARKETPLACE_CURRENCIES).default('PEN'),
    delivery_location: z
      .string()
      .trim()
      .min(3, 'Indica un punto de entrega seguro en el campus o zona pública.')
      .max(140),
    delivery_pavilion_code: z.string().trim().max(10).nullable().optional(),
    media_ids: z
      .array(z.string().uuid({ message: 'Cada media_id debe ser un UUID válido.' }))
      .max(4, 'Solo se permiten hasta 4 fotografías por artículo.')
      .optional()
      .default([]),
  })
  .superRefine((data, ctx) => {
    if (data.is_barter) {
      if (data.price_cents !== null && data.price_cents !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'En modalidad de intercambio (trueque), el precio debe omitirse o ser nulo.',
          path: ['price_cents'],
        });
      }
    } else if (!data.price_cents || data.price_cents <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Debes indicar un precio válido en centavos (mayor a 0) o elegir modalidad de intercambio.',
        path: ['price_cents'],
      });
    }
  });

export const updateMarketplaceItemSchema = z.object({
  title: z.string().trim().min(3).max(180).optional(),
  description: z.string().trim().min(10).max(2000).optional(),
  category: z.enum(MARKETPLACE_CATEGORIES).optional(),
  condition: z.enum(MARKETPLACE_CONDITIONS).optional(),
  is_barter: z.boolean().optional(),
  price_cents: z.number().int().positive().max(100_000_00).nullable().optional(),
  currency: z.enum(MARKETPLACE_CURRENCIES).optional(),
  delivery_location: z.string().trim().min(3).max(140).optional(),
  delivery_pavilion_code: z.string().trim().max(10).nullable().optional(),
  status: z.enum(MARKETPLACE_STATUSES).optional(),
});

export const reportMarketplaceItemSchema = z.object({
  reason: z.enum(['harassment', 'spam', 'scam', 'inappropriate_content', 'impersonation', 'academic_fraud', 'other']),
  details: z.string().trim().max(1000).optional(),
});
