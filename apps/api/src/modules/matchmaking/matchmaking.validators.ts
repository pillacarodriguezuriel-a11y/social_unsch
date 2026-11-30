import { z } from 'zod';

export const matchmakingScoreRequestSchema = z.object({
  project_id: z.string().uuid({ message: 'El project_id debe ser un UUID válido.' }),
  user_skills: z.array(z.string().min(1)).min(1, { message: 'El arreglo de habilidades no debe estar vacío.' }),
});

export const matchmakingInteractRequestSchema = z.object({
  receiver_profile_id: z.string().uuid({ message: 'El receiver_profile_id debe ser un UUID válido.' }),
  action: z.enum(['like', 'dislike'], { message: 'La acción de interacción debe ser "like" o "dislike".' }),
});
