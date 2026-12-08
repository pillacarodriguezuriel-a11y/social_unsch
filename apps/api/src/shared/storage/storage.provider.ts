import crypto from 'crypto';

export interface StoredObjectPayload {
  buffer: Buffer;
  contentType: string;
}

export interface StorageProvider {
  readonly driverName: 'supabase' | 'memory';
  putObject(bucket: string, objectKey: string, data: Buffer, contentType: string): Promise<void>;
  getObject(bucket: string, objectKey: string): Promise<StoredObjectPayload | null>;
  createSignedDownloadUrl(
    bucket: string,
    objectKey: string,
    expiresInSeconds: number
  ): Promise<string | null>;
  deleteObject(bucket: string, objectKey: string): Promise<void>;
}

/**
 * Proveedor en memoria para desarrollo local y pruebas automatizadas aisladas.
 * Nunca debe utilizarse como almacenamiento definitivo en producción (Render efímero).
 */
export class MemoryStorageProvider implements StorageProvider {
  public readonly driverName = 'memory' as const;
  private readonly store = new Map<string, StoredObjectPayload>();

  private key(bucket: string, objectKey: string): string {
    return `${bucket}::${objectKey}`;
  }

  async putObject(bucket: string, objectKey: string, data: Buffer, contentType: string): Promise<void> {
    this.store.set(this.key(bucket, objectKey), {
      buffer: Buffer.from(data),
      contentType,
    });
  }

  async getObject(bucket: string, objectKey: string): Promise<StoredObjectPayload | null> {
    return this.store.get(this.key(bucket, objectKey)) ?? null;
  }

  async createSignedDownloadUrl(): Promise<string | null> {
    // El controlador genera URL firmada HMAC apuntando a /api/v1/media/:id/content
    return null;
  }

  async deleteObject(bucket: string, objectKey: string): Promise<void> {
    this.store.delete(this.key(bucket, objectKey));
  }

  clear(): void {
    this.store.clear();
  }
}

/**
 * Proveedor para Supabase Storage (capa gratuita: 1 GB almacenamiento, buckets privados).
 * Utiliza exclusivamente la clave privilegiada en el servidor (`SUPABASE_SERVICE_ROLE_KEY`),
 * ya que SOCIAL-UNSCH autentica usuarios mediante JWT RS256 propios (no Supabase Auth).
 */
export class SupabaseStorageProvider implements StorageProvider {
  public readonly driverName = 'supabase' as const;
  private readonly baseUrl: string;
  private readonly serviceRoleKey: string;

  constructor(options: { supabaseUrl: string; serviceRoleKey: string }) {
    this.baseUrl = options.supabaseUrl.replace(/\/+$/, '');
    this.serviceRoleKey = options.serviceRoleKey;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      Authorization: `Bearer ${this.serviceRoleKey}`,
      apikey: this.serviceRoleKey,
      ...extra,
    };
  }

  async putObject(bucket: string, objectKey: string, data: Buffer, contentType: string): Promise<void> {
    const encodedPath = objectKey.split('/').map(encodeURIComponent).join('/');
    const url = `${this.baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedPath}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: this.headers({
        'Content-Type': contentType,
        'x-upsert': 'false',
      }),
      body: new Uint8Array(data),
    });
    if (!res.ok) {
      throw new Error(`Supabase Storage putObject falló con estado ${res.status}`);
    }
  }

  async getObject(bucket: string, objectKey: string): Promise<StoredObjectPayload | null> {
    const encodedPath = objectKey.split('/').map(encodeURIComponent).join('/');
    const url = `${this.baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedPath}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: this.headers(),
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`Supabase Storage getObject falló con estado ${res.status}`);
    }
    const arrayBuffer = await res.arrayBuffer();
    return {
      buffer: Buffer.from(arrayBuffer),
      contentType: res.headers.get('content-type') || 'application/octet-stream',
    };
  }

  async createSignedDownloadUrl(
    bucket: string,
    objectKey: string,
    expiresInSeconds: number
  ): Promise<string | null> {
    const encodedPath = objectKey.split('/').map(encodeURIComponent).join('/');
    const url = `${this.baseUrl}/storage/v1/object/sign/${encodeURIComponent(bucket)}/${encodedPath}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ expiresIn: expiresInSeconds }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { signedURL?: string };
    if (!json.signedURL) return null;
    return json.signedURL.startsWith('http')
      ? json.signedURL
      : `${this.baseUrl}/storage/v1${json.signedURL.startsWith('/') ? '' : '/'}${json.signedURL}`;
  }

  async deleteObject(bucket: string, objectKey: string): Promise<void> {
    const url = `${this.baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}`;
    const res = await fetch(url, {
      method: 'DELETE',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prefixes: [objectKey] }),
    });
    if (!res.ok && res.status !== 404) {
      throw new Error(`Supabase Storage deleteObject falló con estado ${res.status}`);
    }
  }
}

/**
 * Crea y valida tokens temporales HMAC-SHA256 de solo lectura para descarga/visualización
 * directa desde etiquetas `<img src>` sin exponer el JWT del usuario en la URL.
 */
export function signMediaAccessToken(mediaId: string, expiresAtUnixSec: number, secret: string): string {
  const payload = `${mediaId}.${expiresAtUnixSec}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${expiresAtUnixSec}.${sig}`;
}

export function verifyMediaAccessToken(mediaId: string, token: string, secret: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const expiresAt = Number(parts[0]);
  if (!Number.isFinite(expiresAt) || Date.now() / 1000 > expiresAt) return false;
  const expected = signMediaAccessToken(mediaId, expiresAt, secret);
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Resuelve el proveedor de almacenamiento según entorno.
 * En producción exige Supabase Storage; en desarrollo/pruebas usa memoria aislada.
 */
export function createStorageProviderFromEnv(env: Record<string, string | undefined> = process.env): StorageProvider {
  const driver = (env.STORAGE_DRIVER || '').trim().toLowerCase();
  const supabaseUrl = (env.SUPABASE_URL || '').trim();
  const serviceRoleKey = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  if (driver === 'supabase' || (supabaseUrl && serviceRoleKey && driver !== 'memory')) {
    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error('STORAGE_DRIVER=supabase requiere SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en el servidor.');
    }
    return new SupabaseStorageProvider({ supabaseUrl, serviceRoleKey });
  }

  return new MemoryStorageProvider();
}

export const defaultMemoryStorage = new MemoryStorageProvider();
