import { z } from 'zod';
import {
  OpenAPIRegistry,
  OpenApiGeneratorV3,
  extendZodWithOpenApi,
} from '@asteasolutions/zod-to-openapi';
import {
  ErrorResponseSchema,
  FEED_CONTENT_MAX_LENGTH,
  FeedCreateRequestSchema,
  FeedCreateResponseSchema,
  FeedListResponseSchema,
  RADAR_NODES,
  RadarReportRequestSchema,
  RadarReportResponseSchema,
  RadarStatusResponseSchema,
} from '@social-unsch/contracts';
import { registerSchema, loginSchema } from '../modules/auth/auth.validators';
import {
  matchmakingScoreRequestSchema,
  matchmakingInteractRequestSchema,
} from '../modules/matchmaking/matchmaking.validators';
import {
  carpoolingRouteIdSchema,
  carpoolingConfirmRequestSchema,
} from '../modules/carpooling/carpooling.validators';
import { registerExtendedOpenApiPaths } from './openapi.extensions';

extendZodWithOpenApi(z);

/**
 * Genera de forma determinista el documento OpenAPI 3.0.3 de la API pública
 * reutilizando los esquemas autoritativos de `@social-unsch/contracts` y los
 * validadores Zod reales de cada módulo.
 */
export function buildOpenApiDocument() {
  const registry = new OpenAPIRegistry();

  registry.registerComponent('securitySchemes', 'bearerAuth', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
    description:
      'Token JWT firmado con RS256 emitido por POST /api/v1/auth/login o renovado en PATCH /api/v1/users/accept-terms.',
  });

  // ── Esquemas compartidos y respuestas de dominio ────────────────────────────

  const ErrorResponse = registry.register('ErrorResponse', ErrorResponseSchema);

  const HealthLiveResponse = registry.register(
    'HealthLiveResponse',
    z.object({
      status: z.literal('ok'),
    })
  );

  const HealthReadyResponse = registry.register(
    'HealthReadyResponse',
    z.object({
      status: z.enum(['ready', 'degraded', 'unavailable']),
      checks: z.record(z.enum(['up', 'down'])),
    })
  );

  const HealthCacheResponse = registry.register(
    'HealthCacheResponse',
    z.object({
      status: z.enum(['active', 'degraded', 'disabled']),
      driver: z.enum(['redis', 'disabled']),
      enabled: z.boolean(),
      ttlSeconds: z.number().int().nonnegative(),
      metrics: z.object({
        hits: z.number().int().nonnegative(),
        misses: z.number().int().nonnegative(),
        hitRatio: z.number().min(0).max(1).nullable(),
        coalesced: z.number().int().nonnegative(),
        errors: z.number().int().nonnegative(),
        fallbacks: z.number().int().nonnegative(),
        bypassed: z.number().int().nonnegative(),
        invalidations: z.number().int().nonnegative(),
        circuitOpen: z.boolean(),
        circuitState: z.enum(['closed', 'open']),
      }),
    })
  );

  const RegisterRequest = registry.register('RegisterRequest', registerSchema);

  const RegisterResponse = registry.register(
    'RegisterResponse',
    z.object({
      success: z.literal(true),
      message: z.string(),
      user_id: z.string().uuid(),
    })
  );

  const LoginRequest = registry.register('LoginRequest', loginSchema);

  const AuthUserSummary = registry.register(
    'AuthUserSummary',
    z.object({
      id: z.string().uuid(),
      full_name: z.string(),
      email: z.string().email(),
      role: z.enum(['student', 'alumnus', 'professor', 'administrator']),
      school_id: z.number().int().nullable(),
      current_academic_cycle: z.number().int().nullable(),
      credits_balance: z.number(),
      has_accepted_terms: z.boolean(),
    })
  );

  const LoginResponse = registry.register(
    'LoginResponse',
    z.object({
      access_token: z.string(),
      token_type: z.literal('Bearer'),
      expires_in: z.number().int().positive(),
      user: AuthUserSummary,
    })
  );

  const JwtUserContext = registry.register(
    'JwtUserContext',
    z.object({
      jti: z.string().optional(),
      user_id: z.string().uuid(),
      role: z.enum(['student', 'alumnus', 'professor', 'administrator']),
      school_id: z.number().int().nullable(),
      has_accepted_terms: z.boolean(),
      facultad_id: z.number().int().nullable(),
      escuela_id: z.number().int().nullable(),
      ciclo: z.number().int().nullable(),
      iat: z.number().optional(),
      exp: z.number().optional(),
    })
  );

  const ProfileMeResponse = registry.register(
    'ProfileMeResponse',
    z.object({
      success: z.literal(true),
      message: z.string(),
      user: JwtUserContext,
    })
  );

  const AcceptTermsResponse = registry.register(
    'AcceptTermsResponse',
    z.object({
      success: z.literal(true),
      message: z.string(),
      access_token: z.string().optional(),
      token_type: z.literal('Bearer').optional(),
      expires_in: z.number().int().positive().optional(),
    })
  );

  const FacultyCatalogItem = registry.register(
    'FacultyCatalogItem',
    z.object({
      id: z.number().int(),
      name: z.string(),
      abbreviation: z.string(),
    })
  );

  const SchoolCatalogItem = registry.register(
    'SchoolCatalogItem',
    z.object({
      id: z.number().int(),
      faculty_id: z.number().int(),
      name: z.string(),
      code: z.string(),
    })
  );

  const PavilionCatalogItem = registry.register(
    'PavilionCatalogItem',
    z.object({
      code: z.string(),
      name: z.string(),
    })
  );

  const CatalogsResponse = registry.register(
    'CatalogsResponse',
    z.object({
      success: z.literal(true),
      data: z.object({
        faculties: z.array(FacultyCatalogItem),
        schools: z.array(SchoolCatalogItem),
        pavilions: z.array(PavilionCatalogItem),
      }),
    })
  );

  const SchoolsResponse = registry.register(
    'SchoolsResponse',
    z.object({
      success: z.literal(true),
      data: z.array(SchoolCatalogItem),
    })
  );

  const RadarStatusResponse = registry.register('RadarStatusResponse', RadarStatusResponseSchema);
  const RadarReportRequest = registry.register('RadarReportRequest', RadarReportRequestSchema);
  const RadarReportResponse = registry.register('RadarReportResponse', RadarReportResponseSchema);

  const FeedListResponse = registry.register('FeedListResponse', FeedListResponseSchema);
  const FeedCreateRequest = registry.register('FeedCreateRequest', FeedCreateRequestSchema);
  const FeedCreateResponse = registry.register('FeedCreateResponse', FeedCreateResponseSchema);

  const MatchmakingScoreRequest = registry.register(
    'MatchmakingScoreRequest',
    matchmakingScoreRequestSchema
  );

  const MatchmakingScoreResponse = registry.register(
    'MatchmakingScoreResponse',
    z.object({
      project_id: z.string().uuid(),
      affinity_score: z.number().min(0).max(100),
      affinity_level: z.enum(['Alta', 'Media', 'Baja']),
      matched_skills: z.array(z.string()),
      missing_skills: z.array(z.string()),
    })
  );

  const MatchmakingProfile = registry.register(
    'MatchmakingProfile',
    z.object({
      id: z.string().uuid(),
      user_id: z.string().uuid(),
      project_type: z.string(),
      description: z.string(),
      is_visible: z.boolean(),
      created_at: z.string(),
      full_name: z.string().optional(),
      role: z.string().optional(),
      email: z.string().email().optional(),
      phone: z.string().nullable().optional(),
    })
  );

  const MatchmakingProfilesResponse = registry.register(
    'MatchmakingProfilesResponse',
    z.object({
      data: z.array(MatchmakingProfile),
    })
  );

  const MatchmakingInteractRequest = registry.register(
    'MatchmakingInteractRequest',
    matchmakingInteractRequestSchema
  );

  const MatchmakingInteractResponse = registry.register(
    'MatchmakingInteractResponse',
    z.object({
      message: z.string(),
      match: z.boolean(),
      status: z.string(),
      chat_channel_id: z.string().nullable().optional(),
      contact_info: MatchmakingProfile.optional(),
    })
  );

  const CarpoolingRouteItem = registry.register(
    'CarpoolingRouteItem',
    z.object({
      route_id: z.string().uuid(),
      origin_district: z.string(),
      destination: z.string(),
      departure_time: z.string(),
      available_seats: z.number().int().min(0),
      price_soles: z.number(),
      driver_alias: z.string(),
    })
  );

  const CarpoolingListResponse = registry.register(
    'CarpoolingListResponse',
    z.object({
      data: z.array(CarpoolingRouteItem),
    })
  );

  const CarpoolingRequestSeatResponse = registry.register(
    'CarpoolingRequestSeatResponse',
    z.object({
      success: z.literal(true),
      message: z.string(),
      data: z.object({
        request_id: z.string().uuid(),
        route_id: z.string().uuid(),
        status: z.enum(['SEAT_REQUESTED', 'SEAT_CONFIRMED', 'SEAT_REJECTED']),
        driver_alias: z.string(),
        available_seats: z.number().int().min(0),
        passenger_meta: z.object({
          first_name: z.string(),
          school: z.string(),
          cycle: z.number().int().nullable(),
        }),
      }),
    })
  );

  const CarpoolingConfirmRequest = registry.register(
    'CarpoolingConfirmRequest',
    carpoolingConfirmRequestSchema
  );

  const CarpoolingContactInfo = registry.register(
    'CarpoolingContactInfo',
    z.object({
      full_name: z.string(),
      email: z.string().email(),
      phone_number: z.string().nullable(),
      whatsapp_link: z.string().nullable(),
    })
  );

  const CarpoolingConfirmResponse = registry.register(
    'CarpoolingConfirmResponse',
    z.object({
      success: z.literal(true),
      message: z.string(),
      data: z.object({
        route_id: z.string().uuid(),
        status: z.literal('SEAT_CONFIRMED'),
        driver_contact: CarpoolingContactInfo,
        passenger_contact: CarpoolingContactInfo,
      }),
    })
  );

  const errResp = (description: string) => ({
    description,
    content: { 'application/json': { schema: ErrorResponse } },
  });

  const authResponses = {
    401: errResp('Token ausente, expirado o inválido.'),
    403: errResp('Términos y condiciones aún no aceptados (ERR_TERMS_NOT_ACCEPTED).'),
    500: errResp('Error interno del servidor.'),
  };

  // ── Health ──────────────────────────────────────────────────────────────────

  registry.registerPath({
    method: 'get',
    path: '/health/live',
    operationId: 'healthLive',
    tags: ['Health'],
    summary: 'Liveness probe del proceso API',
    description:
      'Responde 200 inmediatamente sin consultar dependencias externas. Usado por Render para verificar que el proceso Express atiende HTTP.',
    responses: {
      200: {
        description: 'Proceso vivo.',
        content: {
          'application/json': {
            schema: HealthLiveResponse,
            example: { status: 'ok' },
          },
        },
      },
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/health/ready',
    operationId: 'healthReady',
    tags: ['Health'],
    summary: 'Readiness probe de dependencias',
    description:
      'Evalúa PostgreSQL (crítica) y Radar/Feed según el modo configurado. Devuelve 200 ready, 200 degraded si cae una dependencia no crítica (ej. Redis), o 503 unavailable si cae PostgreSQL.',
    responses: {
      200: {
        description: 'API lista o degradada en dependencia no crítica.',
        content: {
          'application/json': {
            schema: HealthReadyResponse,
            example: { status: 'ready', checks: { database: 'up', radar: 'up' } },
          },
        },
      },
      503: {
        description: 'Dependencia crítica (PostgreSQL) no disponible.',
        content: {
          'application/json': {
            schema: HealthReadyResponse,
            example: { status: 'unavailable', checks: { database: 'down', radar: 'up' } },
          },
        },
      },
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/health/cache',
    operationId: 'healthCache',
    tags: ['Health'],
    summary: 'Contadores de la caché de datos de referencia',
    description:
      'Expone aciertos, fallos, errores, omisiones por cortacircuitos e invalidaciones de la caché del catálogo institucional, junto al controlador activo y el TTL configurado. No devuelve claves ni valores cacheados. Permite medir la tasa de aciertos durante una prueba de carga.',
    responses: {
      200: {
        description: 'Estado y contadores de la caché.',
        content: {
          'application/json': {
            schema: HealthCacheResponse,
            example: {
              status: 'active',
              driver: 'redis',
              enabled: true,
              ttlSeconds: 300,
              metrics: {
                hits: 1187,
                misses: 1,
                hitRatio: 0.999158,
                coalesced: 0,
                errors: 0,
                fallbacks: 0,
                bypassed: 0,
                invalidations: 0,
                circuitOpen: false,
                circuitState: 'closed',
              },
            },
          },
        },
      },
    },
  });

  // ── Documentation ───────────────────────────────────────────────────────────

  registry.registerPath({
    method: 'get',
    path: '/api/openapi.json',
    operationId: 'getOpenApiSpec',
    tags: ['Documentation'],
    summary: 'Especificación OpenAPI 3.0.3 en formato JSON',
    description: 'Devuelve el contrato OpenAPI autogenerado de los endpoints públicos implementados.',
    responses: {
      200: {
        description: 'Documento JSON OpenAPI 3.0.3.',
        content: {
          'application/json': {
            schema: z.record(z.unknown()),
          },
        },
      },
    },
  });

  // ── Auth ────────────────────────────────────────────────────────────────────

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/register',
    operationId: 'registerUser',
    tags: ['Auth'],
    summary: 'Registro público de usuario institucional',
    description:
      'Valida correo @unsch.edu.pe (normalizado a minúsculas), complejidad de contraseña y rol permitido (student, alumnus o professor). Limitado por IP en memoria.',
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: RegisterRequest,
            example: {
              full_name: 'Estrella Quispe Flores',
              email: 'estrella.quispe@unsch.edu.pe',
              password: 'ClaveEjemplo2026!',
              role: 'student',
              professional_school_id: 20,
              current_academic_cycle: 6,
            },
          },
        },
      },
    },
    responses: {
      201: {
        description: 'Usuario creado exitosamente.',
        content: {
          'application/json': {
            schema: RegisterResponse,
            example: {
              success: true,
              message: 'Usuario registrado exitosamente.',
              user_id: '11111111-1111-4111-8111-111111111111',
            },
          },
        },
      },
      400: errResp('Campos inválidos, correo repetido (ERR_AUTH_EMAIL_EXISTS) o rol desconocido.'),
      403: errResp('Intento de autoasignar rol privilegiado (ERR_AUTH_FORBIDDEN_ROLE).'),
      429: errResp('Demasiados intentos de registro desde la IP (ERR_RATE_LIMIT_EXCEEDED).'),
      500: errResp('Error interno del servidor.'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/auth/login',
    operationId: 'loginUser',
    tags: ['Auth'],
    summary: 'Inicio de sesión institucional',
    description:
      'Autentica con correo @unsch.edu.pe normalizado y emite un token JWT RS256 de 24 horas. Limitado por IP en memoria.',
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: LoginRequest,
            example: {
              email: 'estrella.quispe@unsch.edu.pe',
              password: 'ClaveEjemplo2026!',
            },
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Autenticación correcta.',
        content: {
          'application/json': {
            schema: LoginResponse,
            example: {
              access_token: '<jwt-rs256>',
              token_type: 'Bearer',
              expires_in: 86400,
              user: {
                id: '11111111-1111-4111-8111-111111111111',
                full_name: 'Estrella Quispe Flores',
                email: 'estrella.quispe@unsch.edu.pe',
                role: 'student',
                school_id: 20,
                current_academic_cycle: 6,
                credits_balance: 0,
                has_accepted_terms: false,
              },
            },
          },
        },
      },
      400: errResp('Solicitud o formato de correo inválido.'),
      401: errResp('Credenciales inválidas (ERR_AUTH_INVALID_CREDENTIALS).'),
      429: errResp('Demasiados intentos de inicio de sesión (ERR_RATE_LIMIT_EXCEEDED).'),
      500: errResp('Error interno del servidor.'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/auth/profile-me',
    operationId: 'getProfileMe',
    tags: ['Auth'],
    security: [{ bearerAuth: [] }],
    summary: 'Devuelve el contexto JWT autenticado',
    description: 'Accesible incluso antes de aceptar los términos y condiciones.',
    responses: {
      200: {
        description: 'Contexto del token válido.',
        content: { 'application/json': { schema: ProfileMeResponse } },
      },
      401: errResp('Token ausente, expirado o inválido.'),
    },
  });

  // ── Users ───────────────────────────────────────────────────────────────────

  registry.registerPath({
    method: 'patch',
    path: '/api/v1/users/accept-terms',
    operationId: 'acceptUserTerms',
    tags: ['Users'],
    security: [{ bearerAuth: [] }],
    summary: 'Registra aceptación de términos (Ley N° 29733) y renueva token',
    description:
      'Persiste `has_accepted_terms = true` en PostgreSQL y emite un nuevo `access_token` actualizado cuando el servicio firma tokens.',
    responses: {
      200: {
        description: 'Términos aceptados.',
        content: { 'application/json': { schema: AcceptTermsResponse } },
      },
      401: errResp('Token ausente o inválido.'),
      404: errResp('Usuario no encontrado (ERR_USER_NOT_FOUND).'),
      500: errResp('Error interno del servidor.'),
    },
  });

  // ── Catalogs ────────────────────────────────────────────────────────────────

  registry.registerPath({
    method: 'get',
    path: '/api/v1/catalogs',
    operationId: 'getCatalogs',
    tags: ['Catalogs'],
    summary: 'Catálogo académico completo (facultades, escuelas y pabellones)',
    responses: {
      200: {
        description: 'Catálogos persistidos con identificadores reales.',
        content: { 'application/json': { schema: CatalogsResponse } },
      },
      500: errResp('Error interno al consultar PostgreSQL.'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/catalogs/schools',
    operationId: 'getCatalogSchools',
    tags: ['Catalogs'],
    summary: 'Listado de escuelas profesionales',
    responses: {
      200: {
        description: 'Escuelas profesionales ordenadas por nombre.',
        content: { 'application/json': { schema: SchoolsResponse } },
      },
      500: errResp('Error interno al consultar PostgreSQL.'),
    },
  });

  // ── Radar ───────────────────────────────────────────────────────────────────

  registry.registerPath({
    method: 'get',
    path: '/api/v1/radar/status',
    operationId: 'getRadarStatus',
    tags: ['Radar'],
    security: [{ bearerAuth: [] }],
    summary: 'Estado consolidado del Campus Radar',
    description: 'Devuelve ocupación de comedor, rectorado, 4 pisos de biblioteca y alerta de campus.',
    responses: {
      200: {
        description: 'Estado actual de todos los nodos del radar.',
        content: { 'application/json': { schema: RadarStatusResponse } },
      },
      ...authResponses,
      502: errResp('Servicio Radar no disponible cuando RADAR_MODE=proxy.'),
      504: errResp('Tiempo de espera agotado en proxy de Radar.'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/radar/report',
    operationId: 'submitRadarReport',
    tags: ['Radar'],
    security: [{ bearerAuth: [] }],
    summary: 'Envía un reporte colaborativo al Campus Radar',
    description: `Nodos válidos: ${RADAR_NODES.join(', ')}. Limitado por usuario verificado (30 reportes / 5 min en memoria).`,
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: RadarReportRequest,
            example: { node: 'comedor', status: 'fluid' },
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Voto registrado (pendiente de umbral o estado definitivo actualizado).',
        content: { 'application/json': { schema: RadarReportResponse } },
      },
      400: errResp('Nodo o estado inválido (ERR_RADAR_INVALID_NODE / ERR_RADAR_INVALID_STATUS).'),
      ...authResponses,
      429: errResp('Límite de reportes por ventana temporal superado (ERR_RATE_LIMIT_EXCEEDED).'),
      502: errResp('Servicio Radar no disponible cuando RADAR_MODE=proxy.'),
      504: errResp('Tiempo de espera agotado en proxy de Radar.'),
    },
  });

  // ── Feed ────────────────────────────────────────────────────────────────────

  registry.registerPath({
    method: 'get',
    path: '/api/v1/feed',
    operationId: 'listFeedPosts',
    tags: ['Feed'],
    security: [{ bearerAuth: [] }],
    summary: 'Lista publicaciones visibles del tablón académico',
    request: {
      query: z.object({
        faculty_id: z.string().optional().describe('ID entero positivo de facultad'),
        school_id: z.string().optional().describe('ID entero positivo de escuela profesional'),
        page: z.string().optional().describe('Número de página (entero, por defecto 1)'),
        limit: z.string().optional().describe('Tamaño de página (entero, máx. 50, por defecto 20)'),
      }),
    },
    responses: {
      200: {
        description: 'Listado paginado de publicaciones visibles.',
        content: { 'application/json': { schema: FeedListResponse } },
      },
      400: errResp('Parámetros de consulta inválidos.'),
      ...authResponses,
      502: errResp('Servicio Feed no disponible cuando FEED_MODE=proxy.'),
      504: errResp('Tiempo de espera agotado en proxy de Feed.'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/feed',
    operationId: 'createFeedPost',
    tags: ['Feed'],
    security: [{ bearerAuth: [] }],
    summary: 'Publica un mensaje en el tablón académico',
    description: `Requiere contenido textual no vacío (máximo ${FEED_CONTENT_MAX_LENGTH} caracteres, sanitizado contra XSS).`,
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: FeedCreateRequest,
            example: {
              content: 'Convocatoria de grupo de estudio para Cálculo II en el pabellón A.',
              faculty_id: 5,
              school_id: 20,
            },
          },
        },
      },
    },
    responses: {
      201: {
        description: 'Publicación creada.',
        content: { 'application/json': { schema: FeedCreateResponse } },
      },
      400: errResp('Contenido o identificadores académicos inválidos.'),
      ...authResponses,
      502: errResp('Servicio Feed no disponible cuando FEED_MODE=proxy.'),
      504: errResp('Tiempo de espera agotado en proxy de Feed.'),
    },
  });

  // ── Matchmaking ─────────────────────────────────────────────────────────────

  registry.registerPath({
    method: 'post',
    path: '/api/v1/matchmaking/score',
    operationId: 'calculateMatchmakingScore',
    tags: ['Matchmaking'],
    security: [{ bearerAuth: [] }],
    summary: 'Calcula el puntaje de afinidad entre habilidades y un proyecto',
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: MatchmakingScoreRequest,
            example: {
              project_id: '22222222-2222-4222-8222-222222222222',
              user_skills: ['TypeScript', 'PostgreSQL'],
            },
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Resultado de afinidad calculado.',
        content: { 'application/json': { schema: MatchmakingScoreResponse } },
      },
      400: errResp('Campos de entrada inválidos.'),
      404: errResp('Proyecto no encontrado o cerrado.'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/matchmaking/profiles',
    operationId: 'getMatchmakingProfiles',
    tags: ['Matchmaking'],
    security: [{ bearerAuth: [] }],
    summary: 'Obtiene perfiles descubribles anonimizados',
    responses: {
      200: {
        description: 'Perfiles descubribles activos.',
        content: { 'application/json': { schema: MatchmakingProfilesResponse } },
      },
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/matchmaking/interact',
    operationId: 'submitMatchmakingInteraction',
    tags: ['Matchmaking'],
    security: [{ bearerAuth: [] }],
    summary: 'Envía like o dislike hacia un perfil de proyecto',
    request: {
      body: {
        required: true,
        content: {
          'application/json': {
            schema: MatchmakingInteractRequest,
            example: {
              receiver_profile_id: '33333333-3333-4333-8333-333333333333',
              action: 'like',
            },
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Interacción procesada (pendiente o match confirmado).',
        content: { 'application/json': { schema: MatchmakingInteractResponse } },
      },
      400: errResp('Solicitud inválida o autolike no permitido.'),
      404: errResp('Perfil receptor no encontrado.'),
      ...authResponses,
    },
  });

  // ── Carpooling ──────────────────────────────────────────────────────────────

  registry.registerPath({
    method: 'get',
    path: '/api/v1/carpooling',
    operationId: 'listCarpoolingRoutes',
    tags: ['Carpooling'],
    security: [{ bearerAuth: [] }],
    summary: 'Lista rutas activas de movilidad compartida',
    request: {
      query: z.object({
        origin_district: z.string().optional().describe('Filtro opcional por distrito de origen'),
      }),
    },
    responses: {
      200: {
        description: 'Rutas activas sin datos de contacto directo (Ley N° 29733).',
        content: { 'application/json': { schema: CarpoolingListResponse } },
      },
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/carpooling/{route_id}/request',
    operationId: 'requestCarpoolingSeat',
    tags: ['Carpooling'],
    security: [{ bearerAuth: [] }],
    summary: 'Solicita un asiento en una ruta académica',
    request: {
      params: z.object({
        route_id: carpoolingRouteIdSchema.describe('UUID de la ruta de carpooling'),
      }),
    },
    responses: {
      201: {
        description: 'Solicitud de asiento registrada.',
        content: { 'application/json': { schema: CarpoolingRequestSeatResponse } },
      },
      400: errResp('UUID inválido, sin asientos, auto-reserva o solicitud duplicada.'),
      404: errResp('Ruta no encontrada (ERR_CARPOOLING_ROUTE_NOT_FOUND).'),
      ...authResponses,
    },
  });

  registry.registerPath({
    method: 'patch',
    path: '/api/v1/carpooling/{route_id}/confirm',
    operationId: 'confirmCarpoolingSeat',
    tags: ['Carpooling'],
    security: [{ bearerAuth: [] }],
    summary: 'Confirma una solicitud de asiento (solo el conductor de la ruta)',
    request: {
      params: z.object({
        route_id: carpoolingRouteIdSchema.describe('UUID de la ruta de carpooling'),
      }),
      body: {
        required: true,
        content: {
          'application/json': {
            schema: CarpoolingConfirmRequest,
            example: { passenger_id: '44444444-4444-4444-8444-444444444444' },
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Reserva confirmada y contactos revelados al conductor y pasajero.',
        content: { 'application/json': { schema: CarpoolingConfirmResponse } },
      },
      400: errResp('UUID inválido, falta passenger_id, sin asientos o estado inválido.'),
      404: errResp('Ruta o solicitud no encontrada.'),
      ...authResponses,
    },
  });

  registerExtendedOpenApiPaths(registry, errResp, authResponses);

  const generator = new OpenApiGeneratorV3(registry.definitions);
  return generator.generateDocument({
    openapi: '3.0.3',
    info: {
      title: 'SOCIAL-UNSCH API',
      version: '1.1.0',
      description:
        'Documentación OpenAPI de la API pública de SOCIAL-UNSCH (plataforma funcional en capa gratuita). Incluye Auth RS256, Catálogos, Campus Radar, Feed con adjuntos/reacciones/comentarios, Matchmaking con habilidades reales, Chat privado 1 a 1 (HTTP + WebSocket /ws/chat), Almacenamiento compartido Media, Marketplace, Wiki-Files y Ruta Sancristobalina.',
    },
    servers: [
      { url: 'http://localhost:3000', description: 'Entorno local de desarrollo' },
      { url: 'https://social-unsch.onrender.com', description: 'Producción gratuita (Render Free)' },
    ],
    tags: [
      { name: 'Health', description: 'Sondas operacionales de vida y disponibilidad' },
      { name: 'Documentation', description: 'Especificación OpenAPI en bruto' },
      { name: 'Auth', description: 'Registro, autenticación RS256 y contexto de sesión' },
      { name: 'Users', description: 'Consentimiento de términos y condiciones' },
      { name: 'Catalogs', description: 'Facultades, escuelas profesionales y pabellones' },
      { name: 'Radar', description: 'Campus Radar (estado en tiempo real y reportes)' },
      { name: 'Feed', description: 'Tablón académico con imágenes, reacciones y comentarios persistentes' },
      { name: 'Matchmaking', description: 'Emparejamiento con habilidades reales y reciprocidad concurrente' },
      { name: 'Chat', description: 'Mensajería privada 1 a 1 con permisos por origen y WebSocket (/ws/chat)' },
      { name: 'Media', description: 'Almacenamiento compartido (Supabase Storage / memoria en tests) y cuotas' },
      { name: 'Marketplace', description: 'Compra, venta e intercambio estudiantil dentro del campus' },
      { name: 'Wiki-Files', description: 'Repositorio académico persistente con créditos transaccionales' },
      { name: 'Carpooling', description: 'Ruta Sancristobalina (movilidad universitaria compartida)' },
    ],
  });
}

let cachedDocument: ReturnType<typeof buildOpenApiDocument> | null = null;

/** Devuelve el documento OpenAPI 3.0.3 cacheado en memoria para evitar reconstrucción por petición. */
export function getOpenApiDocument() {
  if (!cachedDocument) {
    cachedDocument = buildOpenApiDocument();
  }
  return cachedDocument;
}
