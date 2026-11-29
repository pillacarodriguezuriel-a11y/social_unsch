import type { FeedService } from './feed.service';

/**
 * Manejadores HTTP del dominio Feed, sin framework.
 *
 * Devuelven `{ status, body }` en lugar de escribir en una respuesta, de modo
 * que `apps/api` (modo local) y `apps/feed` (servicio independiente) comparten
 * la misma validación, los mismos códigos de error y el mismo cuerpo. Los
 * errores se propagan para que cada proceso los traduzca en su middleware.
 *
 * Lo único que difiere entre los dos modos es de dónde sale el identificador
 * del usuario autenticado, porque cada proceso verifica el token con su propio
 * middleware: por eso `createPost` lo recibe ya resuelto.
 */

export interface FeedHttpResult {
  status: number;
  body: unknown;
}

export interface CreatePostInput {
  body: unknown;
  userId?: string;
}

const invalidQuery: FeedHttpResult = {
  status: 400,
  body: {
    error: true,
    message: 'Parámetros de consulta no válidos.',
    code: 'ERR_VALIDATION_INVALID_FIELDS',
  },
};

const unauthenticated: FeedHttpResult = {
  status: 401,
  body: {
    error: true,
    message: 'Usuario no autenticado en el contexto.',
    code: 'ERR_AUTH_UNAUTHORIZED',
  },
};

const invalidAcademicIds: FeedHttpResult = {
  status: 400,
  body: {
    error: true,
    message: 'Los identificadores académicos deben ser numéricos.',
    code: 'ERR_VALIDATION_INVALID_FIELDS',
  },
};

const parseOptionalPositiveInt = (raw: unknown): number | null | 'invalid' => {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw === 'boolean' || typeof raw === 'object') return 'invalid';
  const trimmed = String(raw).trim();
  if (!/^[1-9]\d*$/.test(trimmed)) return 'invalid';
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : 'invalid';
};

const parseOptionalInt = (raw: unknown): number | null | 'invalid' => {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw === 'boolean' || typeof raw === 'object') return 'invalid';
  const trimmed = String(raw).trim();
  if (!/^-?\d+$/.test(trimmed)) return 'invalid';
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : 'invalid';
};

export class FeedHttpHandlers {
  constructor(private readonly feedService: FeedService) {}

  async getFeed(query: Record<string, unknown>): Promise<FeedHttpResult> {
    const parsedFaculty = parseOptionalPositiveInt(query.faculty_id);
    const parsedSchool = parseOptionalPositiveInt(query.school_id);
    const parsedPage = parseOptionalInt(query.page);
    const parsedLimit = parseOptionalInt(query.limit);

    if (
      parsedFaculty === 'invalid' ||
      parsedSchool === 'invalid' ||
      parsedPage === 'invalid' ||
      parsedLimit === 'invalid'
    ) {
      return invalidQuery;
    }

    const facultyId = parsedFaculty === null ? undefined : parsedFaculty;
    const schoolId = parsedSchool === null ? undefined : parsedSchool;
    const page = parsedPage === null ? 1 : parsedPage;
    const limit = parsedLimit === null ? 20 : parsedLimit;

    const posts = await this.feedService.getFeed(facultyId, schoolId, page, limit);
    return { status: 200, body: { data: posts } };
  }

  async createPost({ body, userId }: CreatePostInput): Promise<FeedHttpResult> {
    if (!userId) return unauthenticated;

    const { content, faculty_id, school_id } = (body ?? {}) as {
      content?: unknown;
      faculty_id?: unknown;
      school_id?: unknown;
    };

    const parsedFaculty = parseOptionalPositiveInt(faculty_id);
    const parsedSchool = parseOptionalPositiveInt(school_id);

    if (parsedFaculty === 'invalid' || parsedSchool === 'invalid') {
      return invalidAcademicIds;
    }

    const newPost = await this.feedService.createPost({
      userId,
      content: content as string,
      facultyId: parsedFaculty,
      schoolId: parsedSchool,
    });

    return {
      status: 201,
      body: {
        success: true,
        message: 'Publicación creada exitosamente.',
        post_id: newPost.id,
      },
    };
  }
}
