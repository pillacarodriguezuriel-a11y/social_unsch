import { z } from 'zod';

export const CHAT_ORIGINS = ['profile', 'matchmaking', 'marketplace', 'carpooling'] as const;
export type ChatOrigin = (typeof CHAT_ORIGINS)[number];

export const CHAT_MESSAGE_MAX_LENGTH = 2000;
export const CHAT_INTRO_MAX_LENGTH = 300;
export const CHAT_MAX_PENDING_REQUESTS = 10;

export const uuidParamSchema = z.string().uuid({
  message: 'El identificador debe ser un UUID válido.',
});

export const startConversationSchema = z.object({
  peer_user_id: z.string().uuid({ message: 'El identificador del destinatario debe ser un UUID válido.' }),
  origin: z.enum(CHAT_ORIGINS, {
    message: 'El origen debe ser profile, matchmaking, marketplace o carpooling.',
  }),
  reference_id: z.string().trim().max(100).optional(),
  intro_message: z
    .string()
    .trim()
    .min(1, { message: 'El mensaje inicial no puede estar vacío.' })
    .max(CHAT_INTRO_MAX_LENGTH, {
      message: `La introducción inicial no puede superar los ${CHAT_INTRO_MAX_LENGTH} caracteres.`,
    })
    .optional(),
  client_message_id: z.string().trim().min(1).max(100).optional(),
});

export const respondContextSchema = z.object({
  action: z.enum(['accept', 'reject'], {
    message: 'La acción debe ser "accept" o "reject".',
  }),
});

export const sendMessageSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, { message: 'El mensaje no puede estar vacío.' })
    .max(CHAT_MESSAGE_MAX_LENGTH, {
      message: `El mensaje no puede superar los ${CHAT_MESSAGE_MAX_LENGTH} caracteres.`,
    }),
  client_message_id: z.string().trim().min(1).max(100).optional(),
  origin: z.enum(CHAT_ORIGINS).optional(),
  reference_id: z.string().trim().max(100).optional(),
});

export const blockUserSchema = z.object({
  blocked_user_id: z.string().uuid({ message: 'El identificador de usuario a bloquear debe ser un UUID válido.' }),
  reason: z.string().trim().max(200).optional(),
});

export const reportChatSchema = z.object({
  target_type: z.enum(['conversation', 'chat_message', 'user'], {
    message: 'El tipo de reporte debe ser conversation, chat_message o user.',
  }),
  target_id: z.string().uuid({ message: 'El identificador del elemento reportado debe ser un UUID válido.' }),
  reason: z.enum(['harassment', 'spam', 'scam', 'inappropriate_content', 'impersonation', 'academic_fraud', 'other'], {
    message: 'El motivo del reporte no es válido.',
  }),
  details: z.string().trim().max(1000).optional(),
});
