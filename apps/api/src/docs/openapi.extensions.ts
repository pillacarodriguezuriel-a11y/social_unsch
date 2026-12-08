import { z } from 'zod';
import { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import {
  createSkillRequestSchema,
  matchIdParamSchema,
  updateProfileStatusSchema,
  upsertMatchmakingProfileSchema,
} from '../modules/matchmaking/matchmaking.validators';
import {
  blockUserSchema,
  reportChatSchema,
  respondContextSchema,
  sendMessageSchema,
  startConversationSchema,
  uuidParamSchema,
} from '../modules/chat/chat.validators';
import { mediaIdParamSchema, reserveMediaSchema } from '../modules/media/media.validators';
import {
  createCommentSchema,
  feedCommentIdParamSchema,
  feedPostIdParamSchema,
  updatePostSchema,
} from '../modules/feed/feed.extras';
import {
  createMarketplaceItemSchema,
  marketplaceItemIdSchema,
  reportMarketplaceItemSchema,
  updateMarketplaceItemSchema,
} from '../modules/marketplace/marketplace.validators';
import {
  createWikiFileSchema,
  downloadWikiFileSchema,
  updateWikiFileSchema,
  wikiFileIdSchema,
} from '../modules/wiki/wiki.validators';
import {
  carpoolingConfirmRequestSchema,
  carpoolingRouteIdSchema,
  createCarpoolingTripSchema,
} from '../modules/carpooling/carpooling.validators';

export function registerExtendedOpenApiPaths(
  registry: OpenAPIRegistry,
  errResp: (description: string) => any,
  authResponses: Record<number, any>
): void {
  const genericOk = z.object({ success: z.boolean().optional(), message: z.string().optional(), data: z.any().optional() });
  const paginatedOk = z.object({
    data: z.array(z.any()),
    pagination: z
      .object({
        page: z.number().int(),
        limit: z.number().int(),
        total: z.number().int(),
        has_more: z.boolean(),
      })
      .optional(),
  });

  // ── Matchmaking extendido ───────────────────────────────────────────────────
  registry.registerPath({
    method: 'get',
    path: '/api/v1/matchmaking/skills',
    operationId: 'listMatchmakingSkills',
    tags: ['Matchmaking'],
    security: [{ bearerAuth: [] }],
    summary: 'Lista y autocompleta habilidades persistentes del catálogo',
    request: { query: z.object({ q: z.string().optional(), limit: z.string().optional() }) },
    responses: {
      200: { description: 'Catálogo de habilidades.', content: { 'application/json': { schema: genericOk } } },
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/matchmaking/skills',
    operationId: 'createMatchmakingSkill',
    tags: ['Matchmaking'],
    security: [{ bearerAuth: [] }],
    summary: 'Agrega una habilidad nueva con normalización y prevención de duplicados',
    request: { body: { required: true, content: { 'application/json': { schema: createSkillRequestSchema } } } },
    responses: {
      201: { description: 'Habilidad creada.', content: { 'application/json': { schema: genericOk } } },
      200: { description: 'Habilidad existente devuelta (deduplicada).', content: { 'application/json': { schema: genericOk } } },
      400: errResp('Habilidad inválida.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/matchmaking/profile/me',
    operationId: 'getOwnMatchmakingProfile',
    tags: ['Matchmaking'],
    security: [{ bearerAuth: [] }],
    summary: 'Obtiene el perfil o proyecto propio de Matchmaking',
    responses: {
      200: { description: 'Perfil propio o null.', content: { 'application/json': { schema: genericOk } } },
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'put',
    path: '/api/v1/matchmaking/profile/me',
    operationId: 'upsertOwnMatchmakingProfile',
    tags: ['Matchmaking'],
    security: [{ bearerAuth: [] }],
    summary: 'Crea o actualiza el perfil de colaboración con habilidades reales',
    request: { body: { required: true, content: { 'application/json': { schema: upsertMatchmakingProfileSchema } } } },
    responses: {
      200: { description: 'Perfil guardado.', content: { 'application/json': { schema: genericOk } } },
      400: errResp('Campos o escuela/facultad inválidos.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'patch',
    path: '/api/v1/matchmaking/profile/me/status',
    operationId: 'updateOwnMatchmakingProfileStatus',
    tags: ['Matchmaking'],
    security: [{ bearerAuth: [] }],
    summary: 'Cierra o reabre el perfil propio de Matchmaking',
    request: { body: { required: true, content: { 'application/json': { schema: updateProfileStatusSchema } } } },
    responses: {
      200: { description: 'Estado actualizado.', content: { 'application/json': { schema: genericOk } } },
      404: errResp('Perfil no creado aún.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/matchmaking/matches',
    operationId: 'listMatchmakingMatches',
    tags: ['Matchmaking'],
    security: [{ bearerAuth: [] }],
    summary: 'Lista matches mutuos vigentes del usuario autenticado',
    responses: {
      200: { description: 'Matches activos.', content: { 'application/json': { schema: genericOk } } },
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'delete',
    path: '/api/v1/matchmaking/matches/{match_id}',
    operationId: 'unmatchMatchmakingMatch',
    tags: ['Matchmaking'],
    security: [{ bearerAuth: [] }],
    summary: 'Retira un match mutuo y revoca acceso de Matchmaking',
    request: { params: z.object({ match_id: matchIdParamSchema }) },
    responses: {
      200: { description: 'Match retirado.', content: { 'application/json': { schema: genericOk } } },
      403: errResp('No autorizado.'),
      404: errResp('Match no encontrado.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/matchmaking/matches/{match_id}/block',
    operationId: 'blockMatchmakingMatch',
    tags: ['Matchmaking'],
    security: [{ bearerAuth: [] }],
    summary: 'Bloquea a la contraparte desde Matchmaking',
    request: { params: z.object({ match_id: matchIdParamSchema }) },
    responses: {
      200: { description: 'Bloqueado en Matchmaking.', content: { 'application/json': { schema: genericOk } } },
      403: errResp('No autorizado.'),
      404: errResp('Match no encontrado.'),
      ...authResponses,
    },
  });

  // ── Chat Privado ────────────────────────────────────────────────────────────
  registry.registerPath({
    method: 'get',
    path: '/api/v1/chat/users',
    operationId: 'searchChatUsers',
    tags: ['Chat'],
    security: [{ bearerAuth: [] }],
    summary: 'Busca integrantes UNSCH para iniciar una solicitud de conversación',
    request: { query: z.object({ q: z.string().optional() }) },
    responses: {
      200: { description: 'Resultados sin datos privados.', content: { 'application/json': { schema: genericOk } } },
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/chat/conversations',
    operationId: 'listChatConversations',
    tags: ['Chat'],
    security: [{ bearerAuth: [] }],
    summary: 'Lista la bandeja de conversaciones 1 a 1 con no leídos y contextos',
    request: { query: z.object({ limit: z.string().optional() }) },
    responses: {
      200: { description: 'Listado de conversaciones.', content: { 'application/json': { schema: genericOk } } },
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/chat/conversations',
    operationId: 'startChatConversation',
    tags: ['Chat'],
    security: [{ bearerAuth: [] }],
    summary: 'Crea o reutiliza una conversación 1 a 1 validando reglas por origen',
    request: { body: { required: true, content: { 'application/json': { schema: startConversationSchema } } } },
    responses: {
      201: { description: 'Conversación y contexto registrados.', content: { 'application/json': { schema: genericOk } } },
      400: errResp('Datos inválidos o autoconversación.'),
      403: errResp('Permiso de origen no cumplido o usuario bloqueado.'),
      429: errResp('Límite de solicitudes pendientes excedido.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'patch',
    path: '/api/v1/chat/contexts/{context_id}',
    operationId: 'respondChatContext',
    tags: ['Chat'],
    security: [{ bearerAuth: [] }],
    summary: 'Acepta o rechaza una solicitud pendiente de conversación (destinatario)',
    request: {
      params: z.object({ context_id: uuidParamSchema }),
      body: { required: true, content: { 'application/json': { schema: respondContextSchema } } },
    },
    responses: {
      200: { description: 'Solicitud actualizada.', content: { 'application/json': { schema: genericOk } } },
      403: errResp('Solo el destinatario puede responder.'),
      404: errResp('Contexto no encontrado.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/chat/conversations/{conversation_id}/messages',
    operationId: 'listChatMessages',
    tags: ['Chat'],
    security: [{ bearerAuth: [] }],
    summary: 'Obtiene historial paginado por cursor (hacia atrás o recuperación tras reconexión)',
    request: {
      params: z.object({ conversation_id: uuidParamSchema }),
      query: z.object({
        limit: z.string().optional(),
        before_created_at: z.string().optional(),
        before_id: z.string().optional(),
        after_created_at: z.string().optional(),
        after_id: z.string().optional(),
      }),
    },
    responses: {
      200: { description: 'Mensajes y siguiente cursor.', content: { 'application/json': { schema: genericOk } } },
      403: errResp('No participante de la conversación.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/chat/conversations/{conversation_id}/messages',
    operationId: 'sendChatMessage',
    tags: ['Chat'],
    security: [{ bearerAuth: [] }],
    summary: 'Envía un mensaje de texto persistente con idempotencia por client_message_id',
    request: {
      params: z.object({ conversation_id: uuidParamSchema }),
      body: { required: true, content: { 'application/json': { schema: sendMessageSchema } } },
    },
    responses: {
      201: { description: 'Mensaje persistido.', content: { 'application/json': { schema: genericOk } } },
      200: { description: 'Mensaje deduplicado por reintento idempotente.', content: { 'application/json': { schema: genericOk } } },
      403: errResp('No participante, bloqueado o solicitud pendiente.'),
      429: errResp('Límite de tasa excedido.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/chat/conversations/{conversation_id}/read',
    operationId: 'markChatConversationRead',
    tags: ['Chat'],
    security: [{ bearerAuth: [] }],
    summary: 'Marca como leídos los mensajes de una conversación',
    request: { params: z.object({ conversation_id: uuidParamSchema }) },
    responses: {
      200: { description: 'Lectura registrada.', content: { 'application/json': { schema: genericOk } } },
      403: errResp('No participante.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/chat/blocks',
    operationId: 'listBlockedChatUsers',
    tags: ['Chat'],
    security: [{ bearerAuth: [] }],
    summary: 'Lista los usuarios bloqueados por la cuenta autenticada',
    responses: {
      200: { description: 'Usuarios bloqueados.', content: { 'application/json': { schema: genericOk } } },
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/chat/blocks',
    operationId: 'blockChatUser',
    tags: ['Chat'],
    security: [{ bearerAuth: [] }],
    summary: 'Bloquea a un usuario impidiendo nuevos envíos en ambas direcciones',
    request: { body: { required: true, content: { 'application/json': { schema: blockUserSchema } } } },
    responses: {
      201: { description: 'Usuario bloqueado.', content: { 'application/json': { schema: genericOk } } },
      400: errResp('Autobloqueo no permitido.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'delete',
    path: '/api/v1/chat/blocks/{user_id}',
    operationId: 'unblockChatUser',
    tags: ['Chat'],
    security: [{ bearerAuth: [] }],
    summary: 'Levanta un bloqueo previamente registrado',
    request: { params: z.object({ user_id: uuidParamSchema }) },
    responses: {
      200: { description: 'Usuario desbloqueado.', content: { 'application/json': { schema: genericOk } } },
      404: errResp('Bloqueo no encontrado.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/chat/reports',
    operationId: 'reportChatContent',
    tags: ['Chat'],
    security: [{ bearerAuth: [] }],
    summary: 'Registra un reporte sobre una conversación, mensaje o usuario',
    request: { body: { required: true, content: { 'application/json': { schema: reportChatSchema } } } },
    responses: {
      201: { description: 'Reporte registrado.', content: { 'application/json': { schema: genericOk } } },
      400: errResp('Datos inválidos o autorreporte.'),
      ...authResponses,
    },
  });

  // ── Media / Almacenamiento Compartido ───────────────────────────────────────
  registry.registerPath({
    method: 'get',
    path: '/api/v1/media/quota',
    operationId: 'getMediaQuota',
    tags: ['Media'],
    security: [{ bearerAuth: [] }],
    summary: 'Consulta consumo y cuotas vigentes del usuario y del sistema',
    responses: {
      200: { description: 'Resumen de cuotas.', content: { 'application/json': { schema: genericOk } } },
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/media/reserve',
    operationId: 'reserveMediaUpload',
    tags: ['Media'],
    security: [{ bearerAuth: [] }],
    summary: 'Reserva atómicamente una subida verificando cuotas bajo concurrencia',
    request: { body: { required: true, content: { 'application/json': { schema: reserveMediaSchema } } } },
    responses: {
      201: { description: 'Reserva creada en estado pending.', content: { 'application/json': { schema: genericOk } } },
      413: errResp('Tamaño o cuota excedida.'),
      507: errResp('Cuota global preventiva alcanzada.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'put',
    path: '/api/v1/media/{media_id}/content',
    operationId: 'uploadMediaContent',
    tags: ['Media'],
    security: [{ bearerAuth: [] }],
    summary: 'Sube el binario, inspecciona magic bytes/dimensiones/tamaño y finaliza a ready',
    request: {
      params: z.object({ media_id: mediaIdParamSchema }),
      body: {
        required: true,
        content: {
          'application/octet-stream': {
            schema: z.string(),
          },
        },
      },
    },
    responses: {
      200: { description: 'Archivo validado y almacenado.', content: { 'application/json': { schema: genericOk } } },
      409: errResp('Archivo ya finalizado o estado inválido.'),
      413: errResp('Archivo excede límite final.'),
      415: errResp('Formato falsificado o no permitido.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/media/{media_id}/url',
    operationId: 'getMediaSignedUrl',
    tags: ['Media'],
    security: [{ bearerAuth: [] }],
    summary: 'Obtiene URL temporal firmada de descarga/visualización',
    request: { params: z.object({ media_id: mediaIdParamSchema }) },
    responses: {
      200: { description: 'URL temporal firmada.', content: { 'application/json': { schema: genericOk } } },
      404: errResp('Archivo no encontrado o pendiente.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/media/{media_id}/content',
    operationId: 'downloadMediaContent',
    tags: ['Media'],
    summary: 'Descarga o visualiza el contenido validado (requiere Bearer token o firma ?sig=)',
    request: {
      params: z.object({ media_id: mediaIdParamSchema }),
      query: z.object({ sig: z.string().optional() }),
    },
    responses: {
      200: { description: 'Binario del archivo con X-Content-Type-Options: nosniff.' },
      401: errResp('Firma temporal o Bearer token requerido.'),
      404: errResp('Archivo no disponible.'),
    },
  });

  registry.registerPath({
    method: 'delete',
    path: '/api/v1/media/{media_id}',
    operationId: 'deleteMediaObject',
    tags: ['Media'],
    security: [{ bearerAuth: [] }],
    summary: 'Elimina de forma segura un archivo propio sin referencias activas',
    request: { params: z.object({ media_id: mediaIdParamSchema }) },
    responses: {
      200: { description: 'Archivo eliminado.', content: { 'application/json': { schema: genericOk } } },
      403: errResp('No propietario.'),
      409: errResp('Archivo aún referenciado por una publicación o recurso activo.'),
      ...authResponses,
    },
  });

  // ── Feed extendido ──────────────────────────────────────────────────────────
  registry.registerPath({
    method: 'patch',
    path: '/api/v1/feed/{post_id}',
    operationId: 'updateFeedPost',
    tags: ['Feed'],
    security: [{ bearerAuth: [] }],
    summary: 'Edita el texto de una publicación (solo propietario)',
    request: {
      params: z.object({ post_id: feedPostIdParamSchema }),
      body: { required: true, content: { 'application/json': { schema: updatePostSchema } } },
    },
    responses: {
      200: { description: 'Publicación actualizada.', content: { 'application/json': { schema: genericOk } } },
      403: errResp('Solo el propietario puede editar.'),
      404: errResp('Publicación no encontrada.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'delete',
    path: '/api/v1/feed/{post_id}',
    operationId: 'deleteFeedPost',
    tags: ['Feed'],
    security: [{ bearerAuth: [] }],
    summary: 'Elimina una publicación (solo propietario) liberando referencias de adjuntos',
    request: { params: z.object({ post_id: feedPostIdParamSchema }) },
    responses: {
      200: { description: 'Publicación eliminada.', content: { 'application/json': { schema: genericOk } } },
      403: errResp('Solo el propietario puede eliminar.'),
      404: errResp('Publicación no encontrada.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/feed/{post_id}/reactions',
    operationId: 'toggleFeedPostReaction',
    tags: ['Feed'],
    security: [{ bearerAuth: [] }],
    summary: 'Alterna reacción persistente (Me gusta) en una publicación',
    request: { params: z.object({ post_id: feedPostIdParamSchema }) },
    responses: {
      200: { description: 'Estado de reacción y conteo real.', content: { 'application/json': { schema: genericOk } } },
      404: errResp('Publicación no encontrada.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/feed/{post_id}/comments',
    operationId: 'listFeedPostComments',
    tags: ['Feed'],
    security: [{ bearerAuth: [] }],
    summary: 'Lista comentarios persistentes de una publicación',
    request: {
      params: z.object({ post_id: feedPostIdParamSchema }),
      query: z.object({ page: z.string().optional(), limit: z.string().optional() }),
    },
    responses: {
      200: { description: 'Listado de comentarios.', content: { 'application/json': { schema: genericOk } } },
      404: errResp('Publicación no encontrada.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/feed/{post_id}/comments',
    operationId: 'createFeedPostComment',
    tags: ['Feed'],
    security: [{ bearerAuth: [] }],
    summary: 'Agrega un comentario persistente a una publicación',
    request: {
      params: z.object({ post_id: feedPostIdParamSchema }),
      body: { required: true, content: { 'application/json': { schema: createCommentSchema } } },
    },
    responses: {
      201: { description: 'Comentario creado.', content: { 'application/json': { schema: genericOk } } },
      404: errResp('Publicación no encontrada.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'delete',
    path: '/api/v1/feed/{post_id}/comments/{comment_id}',
    operationId: 'deleteFeedPostComment',
    tags: ['Feed'],
    security: [{ bearerAuth: [] }],
    summary: 'Elimina un comentario propio',
    request: {
      params: z.object({
        post_id: feedPostIdParamSchema,
        comment_id: feedCommentIdParamSchema,
      }),
    },
    responses: {
      200: { description: 'Comentario eliminado.', content: { 'application/json': { schema: genericOk } } },
      403: errResp('Solo el autor puede eliminar su comentario.'),
      ...authResponses,
    },
  });

  // ── Marketplace ─────────────────────────────────────────────────────────────
  registry.registerPath({
    method: 'get',
    path: '/api/v1/marketplace',
    operationId: 'listMarketplaceItems',
    tags: ['Marketplace'],
    security: [{ bearerAuth: [] }],
    summary: 'Lista y filtra artículos del Marketplace con paginación',
    request: {
      query: z.object({
        category: z.string().optional(),
        status: z.string().optional(),
        condition: z.string().optional(),
        q: z.string().optional(),
        mine: z.string().optional(),
        page: z.string().optional(),
        limit: z.string().optional(),
      }),
    },
    responses: {
      200: { description: 'Listado paginado.', content: { 'application/json': { schema: paginatedOk } } },
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/marketplace/{item_id}',
    operationId: 'getMarketplaceItemDetail',
    tags: ['Marketplace'],
    security: [{ bearerAuth: [] }],
    summary: 'Obtiene el detalle de un artículo con sus fotografías',
    request: { params: z.object({ item_id: marketplaceItemIdSchema }) },
    responses: {
      200: { description: 'Detalle del artículo.', content: { 'application/json': { schema: genericOk } } },
      404: errResp('Artículo no encontrado.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/marketplace',
    operationId: 'createMarketplaceItem',
    tags: ['Marketplace'],
    security: [{ bearerAuth: [] }],
    summary: 'Publica un artículo con precio seguro en centavos o intercambio y fotografías',
    request: { body: { required: true, content: { 'application/json': { schema: createMarketplaceItemSchema } } } },
    responses: {
      201: { description: 'Artículo creado.', content: { 'application/json': { schema: genericOk } } },
      400: errResp('Campos o adjuntos inválidos.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'patch',
    path: '/api/v1/marketplace/{item_id}',
    operationId: 'updateMarketplaceItem',
    tags: ['Marketplace'],
    security: [{ bearerAuth: [] }],
    summary: 'Edita un artículo o cambia su estado (available/reserved/sold, solo propietario)',
    request: {
      params: z.object({ item_id: marketplaceItemIdSchema }),
      body: { required: true, content: { 'application/json': { schema: updateMarketplaceItemSchema } } },
    },
    responses: {
      200: { description: 'Artículo actualizado.', content: { 'application/json': { schema: genericOk } } },
      403: errResp('Solo el propietario puede modificar.'),
      404: errResp('Artículo no encontrado.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'delete',
    path: '/api/v1/marketplace/{item_id}',
    operationId: 'deleteMarketplaceItem',
    tags: ['Marketplace'],
    security: [{ bearerAuth: [] }],
    summary: 'Elimina un artículo propio y libera referencias de fotografías',
    request: { params: z.object({ item_id: marketplaceItemIdSchema }) },
    responses: {
      200: { description: 'Artículo eliminado.', content: { 'application/json': { schema: genericOk } } },
      403: errResp('Solo el propietario puede eliminar.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/marketplace/{item_id}/report',
    operationId: 'reportMarketplaceItem',
    tags: ['Marketplace'],
    security: [{ bearerAuth: [] }],
    summary: 'Reporta una publicación del Marketplace',
    request: {
      params: z.object({ item_id: marketplaceItemIdSchema }),
      body: { required: true, content: { 'application/json': { schema: reportMarketplaceItemSchema } } },
    },
    responses: {
      201: { description: 'Reporte registrado.', content: { 'application/json': { schema: genericOk } } },
      400: errResp('Autorreporte o motivo inválido.'),
      ...authResponses,
    },
  });

  // ── Wiki-Files ──────────────────────────────────────────────────────────────
  registry.registerPath({
    method: 'get',
    path: '/api/v1/wiki/credits',
    operationId: 'getWikiCredits',
    tags: ['Wiki-Files'],
    security: [{ bearerAuth: [] }],
    summary: 'Consulta saldo real de créditos y bitácora en PostgreSQL',
    responses: {
      200: { description: 'Saldo y movimientos.', content: { 'application/json': { schema: genericOk } } },
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/wiki/files',
    operationId: 'listWikiFiles',
    tags: ['Wiki-Files'],
    security: [{ bearerAuth: [] }],
    summary: 'Lista y filtra documentos académicos persistentes con paginación',
    request: {
      query: z.object({
        faculty_id: z.string().optional(),
        school_id: z.string().optional(),
        academic_cycle: z.string().optional(),
        material_type: z.string().optional(),
        q: z.string().optional(),
        mine: z.string().optional(),
        page: z.string().optional(),
        limit: z.string().optional(),
      }),
    },
    responses: {
      200: { description: 'Documentos y saldo real del usuario.', content: { 'application/json': { schema: paginatedOk } } },
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/wiki/files',
    operationId: 'createWikiFile',
    tags: ['Wiki-Files'],
    security: [{ bearerAuth: [] }],
    summary: 'Publica un archivo académico previamente validado en Media',
    request: { body: { required: true, content: { 'application/json': { schema: createWikiFileSchema } } } },
    responses: {
      201: { description: 'Documento publicado y créditos actualizados si aplica.', content: { 'application/json': { schema: genericOk } } },
      409: errResp('Auto-duplicado detectado por SHA-256.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/wiki/files/{file_id}/download',
    operationId: 'downloadWikiFile',
    tags: ['Wiki-Files'],
    security: [{ bearerAuth: [] }],
    summary: 'Autoriza descarga transaccional e idempotente preservando integridad binaria',
    request: {
      params: z.object({ file_id: wikiFileIdSchema }),
      body: { required: false, content: { 'application/json': { schema: downloadWikiFileSchema } } },
    },
    responses: {
      200: { description: 'URL firmada de descarga y saldo actualizado.', content: { 'application/json': { schema: genericOk } } },
      402: errResp('Saldo insuficiente de créditos.'),
      404: errResp('Archivo no encontrado.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'patch',
    path: '/api/v1/wiki/files/{file_id}',
    operationId: 'updateWikiFile',
    tags: ['Wiki-Files'],
    security: [{ bearerAuth: [] }],
    summary: 'Actualiza metadatos de un documento académico (solo propietario)',
    request: {
      params: z.object({ file_id: wikiFileIdSchema }),
      body: { required: true, content: { 'application/json': { schema: updateWikiFileSchema } } },
    },
    responses: {
      200: { description: 'Metadatos actualizados.', content: { 'application/json': { schema: genericOk } } },
      403: errResp('Solo el propietario puede editar.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'delete',
    path: '/api/v1/wiki/files/{file_id}',
    operationId: 'deleteWikiFile',
    tags: ['Wiki-Files'],
    security: [{ bearerAuth: [] }],
    summary: 'Elimina un documento académico propio',
    request: { params: z.object({ file_id: wikiFileIdSchema }) },
    responses: {
      200: { description: 'Documento eliminado.', content: { 'application/json': { schema: genericOk } } },
      403: errResp('Solo el propietario puede eliminar.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/wiki/files/{file_id}/vote',
    operationId: 'toggleWikiFileVote',
    tags: ['Wiki-Files'],
    security: [{ bearerAuth: [] }],
    summary: 'Alterna voto positivo persistente en un documento',
    request: { params: z.object({ file_id: wikiFileIdSchema }) },
    responses: {
      200: { description: 'Conteo de votos actualizado.', content: { 'application/json': { schema: genericOk } } },
      ...authResponses,
    },
  });

  // ── Carpooling extendido ────────────────────────────────────────────────────
  registry.registerPath({
    method: 'post',
    path: '/api/v1/carpooling',
    operationId: 'createCarpoolingTrip',
    tags: ['Carpooling'],
    security: [{ bearerAuth: [] }],
    summary: 'Publica un nuevo viaje compartido con validación de fecha y zona horaria',
    request: { body: { required: true, content: { 'application/json': { schema: createCarpoolingTripSchema } } } },
    responses: {
      201: { description: 'Viaje publicado.', content: { 'application/json': { schema: genericOk } } },
      400: errResp('Fecha vencida, sin zona horaria o datos inválidos.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/carpooling/my/trips',
    operationId: 'listMyCarpoolingTrips',
    tags: ['Carpooling'],
    security: [{ bearerAuth: [] }],
    summary: 'Lista viajes publicados por el usuario autenticado y sus solicitudes',
    responses: {
      200: { description: 'Mis viajes como conductor.', content: { 'application/json': { schema: genericOk } } },
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/carpooling/my/bookings',
    operationId: 'listMyCarpoolingBookings',
    tags: ['Carpooling'],
    security: [{ bearerAuth: [] }],
    summary: 'Lista solicitudes y reservas del usuario como pasajero',
    responses: {
      200: { description: 'Mis reservas.', content: { 'application/json': { schema: genericOk } } },
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/carpooling/{route_id}',
    operationId: 'getCarpoolingTripDetail',
    tags: ['Carpooling'],
    security: [{ bearerAuth: [] }],
    summary: 'Obtiene el detalle de un viaje y el estado de la solicitud del usuario',
    request: { params: z.object({ route_id: carpoolingRouteIdSchema }) },
    responses: {
      200: { description: 'Detalle del viaje.', content: { 'application/json': { schema: genericOk } } },
      404: errResp('Ruta no encontrada.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'patch',
    path: '/api/v1/carpooling/{route_id}/reject',
    operationId: 'rejectCarpoolingSeat',
    tags: ['Carpooling'],
    security: [{ bearerAuth: [] }],
    summary: 'Rechaza una solicitud pendiente de pasajero (solo conductor)',
    request: {
      params: z.object({ route_id: carpoolingRouteIdSchema }),
      body: { required: true, content: { 'application/json': { schema: carpoolingConfirmRequestSchema } } },
    },
    responses: {
      200: { description: 'Solicitud rechazada.', content: { 'application/json': { schema: genericOk } } },
      403: errResp('Solo el conductor puede rechazar.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'patch',
    path: '/api/v1/carpooling/{route_id}/cancel-booking',
    operationId: 'cancelCarpoolingBooking',
    tags: ['Carpooling'],
    security: [{ bearerAuth: [] }],
    summary: 'Cancela la solicitud o reserva propia devolviendo el asiento atómicamente',
    request: { params: z.object({ route_id: carpoolingRouteIdSchema }) },
    responses: {
      200: { description: 'Reserva cancelada.', content: { 'application/json': { schema: genericOk } } },
      404: errResp('Reserva no encontrada.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'patch',
    path: '/api/v1/carpooling/{route_id}/cancel',
    operationId: 'cancelCarpoolingTrip',
    tags: ['Carpooling'],
    security: [{ bearerAuth: [] }],
    summary: 'Cancela un viaje activo y sus reservas (solo conductor)',
    request: { params: z.object({ route_id: carpoolingRouteIdSchema }) },
    responses: {
      200: { description: 'Viaje cancelado.', content: { 'application/json': { schema: genericOk } } },
      403: errResp('Solo el conductor puede cancelar.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'patch',
    path: '/api/v1/carpooling/{route_id}/complete',
    operationId: 'completeCarpoolingTrip',
    tags: ['Carpooling'],
    security: [{ bearerAuth: [] }],
    summary: 'Marca un viaje activo como completado (solo conductor)',
    request: { params: z.object({ route_id: carpoolingRouteIdSchema }) },
    responses: {
      200: { description: 'Viaje completado.', content: { 'application/json': { schema: genericOk } } },
      403: errResp('Solo el conductor puede completar.'),
      ...authResponses,
    },
  });
}
