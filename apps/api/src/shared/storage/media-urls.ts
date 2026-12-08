import crypto from 'crypto';
import { signMediaAccessToken } from './storage.provider';

/**
 * Obtiene el secreto HMAC efímero/configurado para firmar URLs temporales de lectura
 * de medios servidos vía `/api/v1/media/:id/content?sig=...`.
 */
let fallbackSecret: string | null = null;

export function getMediaSigningSecret(env: Record<string, string | undefined> = process.env): string {
  const configured = env.MEDIA_SIGNING_SECRET?.trim();
  if (configured) return configured;
  if (env.JWT_PRIVATE_KEY) {
    return crypto.createHash('sha256').update(env.JWT_PRIVATE_KEY).digest('hex');
  }
  if (!fallbackSecret) {
    fallbackSecret = crypto.randomBytes(32).toString('hex');
  }
  return fallbackSecret;
}

export function buildSignedMediaContentPath(
  mediaId: string,
  ttlSeconds: number = 900,
  env: Record<string, string | undefined> = process.env
): { path: string; expires_at: string } {
  const expiresAtSec = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = signMediaAccessToken(mediaId, expiresAtSec, getMediaSigningSecret(env));
  return {
    path: `/api/v1/media/${mediaId}/content?sig=${encodeURIComponent(sig)}`,
    expires_at: new Date(expiresAtSec * 1000).toISOString(),
  };
}
