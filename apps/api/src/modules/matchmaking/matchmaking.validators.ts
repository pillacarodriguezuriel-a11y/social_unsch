import { z } from 'zod';
import { MAX_SKILLS_PER_LIST, SKILL_NAME_MAX_LENGTH, SKILL_NAME_MIN_LENGTH } from '../../shared/utils/skills';

export const PROJECT_TYPE_VALUES = [
  'undergraduate_thesis',
  'course_project',
  'startup',
  'study_circle',
  'volunteering',
] as const;

export const matchmakingScoreRequestSchema = z.object({
  project_id: z.string().uuid({ message: 'El project_id debe ser un UUID válido.' }),
  user_skills: z.array(z.string().min(1)).min(1, { message: 'El arreglo de habilidades no debe estar vacío.' }),
});

export const matchmakingInteractRequestSchema = z.object({
  receiver_profile_id: z.string().uuid({ message: 'El receiver_profile_id debe ser un UUID válido.' }),
  action: z.enum(['like', 'dislike'], { message: 'La acción de interacción debe ser "like" o "dislike".' }),
});

const skillItemSchema = z
  .string()
  .trim()
  .min(SKILL_NAME_MIN_LENGTH, {
    message: `Cada habilidad debe tener al menos ${SKILL_NAME_MIN_LENGTH} caracteres.`,
  })
  .max(SKILL_NAME_MAX_LENGTH, {
    message: `Cada habilidad no puede exceder ${SKILL_NAME_MAX_LENGTH} caracteres.`,
  })
  .regex(/^[\p{L}\p{N}\s+#./-]+$/u, {
    message: 'La habilidad contiene caracteres no permitidos.',
  });

export const createSkillRequestSchema = z.object({
  name: skillItemSchema,
  category: z.string().trim().min(2).max(60).optional(),
});

export const upsertMatchmakingProfileSchema = z.object({
  title: z
    .string()
    .trim()
    .min(4, { message: 'El título del proyecto o colaboración debe tener al menos 4 caracteres.' })
    .max(200, { message: 'El título no puede superar los 200 caracteres.' }),
  description: z
    .string()
    .trim()
    .min(10, { message: 'La descripción debe tener al menos 10 caracteres.' })
    .max(1500, { message: 'La descripción no puede superar los 1500 caracteres.' }),
  project_type: z.enum(PROJECT_TYPE_VALUES, {
    message: 'El tipo de proyecto no es válido.',
  }),
  availability: z
    .string()
    .trim()
    .min(2, { message: 'Indica tu disponibilidad (ej. Tardes y fines de semana).' })
    .max(120, { message: 'La disponibilidad no puede superar los 120 caracteres.' }),
  school_id: z.number().int().positive().nullable().optional(),
  faculty_id: z.number().int().positive().nullable().optional(),
  skills_offered: z
    .array(skillItemSchema)
    .max(MAX_SKILLS_PER_LIST, { message: `Puedes declarar hasta ${MAX_SKILLS_PER_LIST} habilidades ofrecidas.` })
    .default([]),
  skills_needed: z
    .array(skillItemSchema)
    .max(MAX_SKILLS_PER_LIST, { message: `Puedes declarar hasta ${MAX_SKILLS_PER_LIST} habilidades requeridas.` })
    .default([]),
  is_visible: z.boolean().optional(),
  status: z.enum(['open', 'closed']).optional(),
});

export const updateProfileStatusSchema = z.object({
  status: z.enum(['open', 'closed'], {
    message: 'El estado del perfil debe ser "open" o "closed".',
  }),
});

export const matchIdParamSchema = z.string().uuid({
  message: 'El identificador del match debe ser un UUID válido.',
});
