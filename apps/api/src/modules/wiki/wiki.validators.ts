import { z } from 'zod';

export const WIKI_MATERIAL_TYPES = [
  'examen',
  'practica',
  'apuntes',
  'guia',
  'proyecto',
  'libro',
  'otro',
] as const;

export const wikiFileIdSchema = z.string().uuid({
  message: 'El identificador de archivo académico debe ser un UUID válido.',
});

export const createWikiFileSchema = z.object({
  media_object_id: z.string().uuid({ message: 'El media_object_id debe ser un UUID válido.' }),
  title: z.string().trim().min(4, 'El título debe tener al menos 4 caracteres.').max(200),
  description: z.string().trim().max(1500).optional().default(''),
  course_name: z.string().trim().min(2, 'Indica el nombre del curso.').max(150),
  school_id: z.number().int().positive({ message: 'Debes seleccionar una escuela profesional válida.' }),
  faculty_id: z.number().int().positive().nullable().optional(),
  academic_cycle: z.number().int().min(1).max(10),
  material_type: z.enum(WIKI_MATERIAL_TYPES, { message: 'Tipo de material no válido.' }).default('apuntes'),
  credit_cost: z.number().int().min(0).max(5).default(1),
  tags: z.string().trim().max(250).optional(),
});

export const updateWikiFileSchema = z.object({
  title: z.string().trim().min(4).max(200).optional(),
  description: z.string().trim().max(1500).optional(),
  course_name: z.string().trim().min(2).max(150).optional(),
  academic_cycle: z.number().int().min(1).max(10).optional(),
  material_type: z.enum(WIKI_MATERIAL_TYPES).optional(),
  credit_cost: z.number().int().min(0).max(5).optional(),
  tags: z.string().trim().max(250).optional(),
});

export const downloadWikiFileSchema = z.object({
  idempotency_key: z.string().trim().min(1).max(100).optional(),
});
