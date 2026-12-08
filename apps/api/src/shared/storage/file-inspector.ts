import crypto from 'crypto';

export type MediaPurpose = 'feed_image' | 'marketplace_image' | 'wiki_document';

export interface InspectedFile {
  mimeType: string;
  extension: string;
  sizeBytes: number;
  sha256: string;
  width: number | null;
  height: number | null;
}

export interface FileInspectionLimits {
  maxImageBytes: number;
  maxImageDimension: number;
  maxWikiBytes: number;
}

export const DEFAULT_FILE_LIMITS: FileInspectionLimits = {
  maxImageBytes: 1 * 1024 * 1024, // 1 MB final admitido por imagen
  maxImageDimension: 4096, // Cota de seguridad de dimensiones en backend
  maxWikiBytes: 10 * 1024 * 1024, // 10 MB por archivo académico
};

export class FileValidationError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 400,
    public readonly errorCode: string = 'ERR_MEDIA_INVALID_FILE'
  ) {
    super(message);
    this.name = 'FileValidationError';
  }
}

function parsePngDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24) return null;
  // IHDR chunk at offset 12..16
  if (buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

function parseJpegDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1];
    // Standalone markers without length
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const segLen = buf.readUInt16BE(offset + 2);
    if (segLen < 2 || offset + 2 + segLen > buf.length) break;
    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (offset + 9 <= buf.length) {
        const height = buf.readUInt16BE(offset + 5);
        const width = buf.readUInt16BE(offset + 7);
        return width > 0 && height > 0 ? { width, height } : null;
      }
      return null;
    }
    offset += 2 + segLen;
  }
  return null;
}

function parseWebpDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 30) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
    return null;
  }
  const chunkType = buf.toString('ascii', 12, 16);
  if (chunkType === 'VP8X') {
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (chunkType === 'VP8L') {
    if (buf[20] !== 0x2f) return null;
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (chunkType === 'VP8 ') {
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return null;
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  return null;
}

function detectImageByMagic(buf: Buffer): { mimeType: string; extension: string; width: number; height: number } | null {
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 24 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    const dims = parsePngDimensions(buf);
    if (!dims) {
      throw new FileValidationError('Imagen PNG corrupta o sin cabecera de dimensiones válida.', 400, 'ERR_MEDIA_CORRUPT_IMAGE');
    }
    return { mimeType: 'image/png', extension: 'png', ...dims };
  }

  // JPEG: FF D8 FF
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    const dims = parseJpegDimensions(buf);
    if (!dims) {
      throw new FileValidationError('Imagen JPEG corrupta o sin dimensiones válidas.', 400, 'ERR_MEDIA_CORRUPT_IMAGE');
    }
    return { mimeType: 'image/jpeg', extension: 'jpg', ...dims };
  }

  // WebP: RIFF....WEBP
  if (
    buf.length >= 30 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    const dims = parseWebpDimensions(buf);
    if (!dims) {
      throw new FileValidationError('Imagen WebP corrupta o no soportada.', 400, 'ERR_MEDIA_CORRUPT_IMAGE');
    }
    return { mimeType: 'image/webp', extension: 'webp', ...dims };
  }

  return null;
}

function isDangerousBinary(buf: Buffer): boolean {
  if (buf.length >= 2 && buf[0] === 0x4d && buf[1] === 0x5a) return true; // PE/EXE/DLL (MZ)
  if (buf.length >= 4 && buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) return true; // ELF
  if (buf.length >= 2 && buf[0] === 0x23 && buf[1] === 0x21) return true; // Shebang (#!)
  if (
    buf.length >= 4 &&
    ((buf[0] === 0xfe && buf[1] === 0xed && buf[2] === 0xfa) ||
      (buf[0] === 0xcf && buf[1] === 0xfa && buf[2] === 0xed))
  ) {
    return true; // Mach-O
  }
  return false;
}

function detectOoxmlDocument(buf: Buffer): { mimeType: string; extension: string } | null {
  // ZIP local file header PK\x03\x04
  if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b || buf[2] !== 0x03 || buf[3] !== 0x04) {
    return null;
  }

  // Rechazar cualquier documento con macros VBA incrustadas (DOCM, XLSM, PPTM)
  if (buf.includes(Buffer.from('vbaProject.bin', 'ascii'))) {
    throw new FileValidationError(
      'No se admiten documentos con macros habilitadas por motivos de seguridad.',
      415,
      'ERR_MEDIA_UNSUPPORTED_TYPE'
    );
  }

  if (buf.includes(Buffer.from('word/', 'ascii'))) {
    return {
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      extension: 'docx',
    };
  }
  if (buf.includes(Buffer.from('ppt/', 'ascii'))) {
    return {
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      extension: 'pptx',
    };
  }
  if (buf.includes(Buffer.from('xl/', 'ascii'))) {
    return {
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      extension: 'xlsx',
    };
  }

  return null;
}

function isSafePlainText(buf: Buffer, originalFilename: string): { mimeType: string; extension: string } | null {
  const lowerName = originalFilename.toLowerCase();
  if (!lowerName.endsWith('.txt') && !lowerName.endsWith('.md')) return null;

  // Rechazar bytes nulos (binario disfrazado)
  if (buf.includes(0x00)) return null;

  const sample = buf.toString('utf8', 0, Math.min(buf.length, 4096)).toLowerCase();
  // Rechazar HTML activo o SVG disfrazados
  if (/<(!doctype\s+html|html|script|iframe|svg)\b/i.test(sample)) {
    throw new FileValidationError(
      'No se permite HTML activo, scripts ni SVG por motivos de seguridad.',
      415,
      'ERR_MEDIA_UNSUPPORTED_TYPE'
    );
  }

  return lowerName.endsWith('.md')
    ? { mimeType: 'text/markdown', extension: 'md' }
    : { mimeType: 'text/plain', extension: 'txt' };
}

/**
 * Inspecciona el contenido real del archivo (magic bytes, dimensiones, tamaño y SHA-256)
 * ignorando el MIME declarado por el navegador.
 */
export function inspectBinaryFile(
  buffer: Buffer,
  purpose: MediaPurpose,
  originalFilename: string,
  limits: FileInspectionLimits = DEFAULT_FILE_LIMITS
): InspectedFile {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new FileValidationError('El archivo enviado está vacío.', 400, 'ERR_MEDIA_EMPTY_FILE');
  }

  if (isDangerousBinary(buffer)) {
    throw new FileValidationError(
      'No se admiten ejecutables ni scripts en la plataforma.',
      415,
      'ERR_MEDIA_UNSUPPORTED_TYPE'
    );
  }

  const headSample = buffer.toString('utf8', 0, Math.min(buffer.length, 512)).trimStart().toLowerCase();
  if (
    headSample.startsWith('<!doctype html') ||
    headSample.startsWith('<html') ||
    headSample.startsWith('<svg') ||
    headSample.includes('<script')
  ) {
    throw new FileValidationError(
      'No se admiten archivos HTML activos ni SVG arbitrarios.',
      415,
      'ERR_MEDIA_UNSUPPORTED_TYPE'
    );
  }

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  if (purpose === 'feed_image' || purpose === 'marketplace_image') {
    if (buffer.length > limits.maxImageBytes) {
      throw new FileValidationError(
        `La imagen excede el tamaño máximo final permitido (${Math.round(limits.maxImageBytes / 1024)} KB).`,
        413,
        'ERR_MEDIA_TOO_LARGE'
      );
    }

    const image = detectImageByMagic(buffer);
    if (!image) {
      throw new FileValidationError(
        'Formato de imagen no válido. Solo se permiten JPEG, PNG o WebP auténticos.',
        415,
        'ERR_MEDIA_UNSUPPORTED_TYPE'
      );
    }

    if (image.width > limits.maxImageDimension || image.height > limits.maxImageDimension) {
      throw new FileValidationError(
        `Las dimensiones de la imagen (${image.width}x${image.height}) superan el máximo permitido (${limits.maxImageDimension}px).`,
        400,
        'ERR_MEDIA_DIMENSIONS_EXCEEDED'
      );
    }

    return {
      mimeType: image.mimeType,
      extension: image.extension,
      sizeBytes: buffer.length,
      sha256,
      width: image.width,
      height: image.height,
    };
  }

  // wiki_document
  if (buffer.length > limits.maxWikiBytes) {
    throw new FileValidationError(
      `El archivo académico excede el límite máximo configurado (${Math.round(limits.maxWikiBytes / (1024 * 1024))} MB).`,
      413,
      'ERR_MEDIA_TOO_LARGE'
    );
  }

  // 1. PDF (%PDF-)
  if (buffer.length >= 5 && buffer.toString('ascii', 0, 5) === '%PDF-') {
    return {
      mimeType: 'application/pdf',
      extension: 'pdf',
      sizeBytes: buffer.length,
      sha256,
      width: null,
      height: null,
    };
  }

  // 2. OOXML sin macros (DOCX, PPTX, XLSX)
  const ooxml = detectOoxmlDocument(buffer);
  if (ooxml) {
    return {
      mimeType: ooxml.mimeType,
      extension: ooxml.extension,
      sizeBytes: buffer.length,
      sha256,
      width: null,
      height: null,
    };
  }

  // 3. Imágenes académicas escaneadas (PNG, JPEG, WebP)
  const wikiImg = detectImageByMagic(buffer);
  if (wikiImg) {
    if (wikiImg.width > limits.maxImageDimension || wikiImg.height > limits.maxImageDimension) {
      throw new FileValidationError(
        `Las dimensiones de la imagen (${wikiImg.width}x${wikiImg.height}) superan el máximo permitido.`,
        400,
        'ERR_MEDIA_DIMENSIONS_EXCEEDED'
      );
    }
    return {
      mimeType: wikiImg.mimeType,
      extension: wikiImg.extension,
      sizeBytes: buffer.length,
      sha256,
      width: wikiImg.width,
      height: wikiImg.height,
    };
  }

  // 4. Texto plano / Markdown seguro
  const plainText = isSafePlainText(buffer, originalFilename);
  if (plainText) {
    return {
      mimeType: plainText.mimeType,
      extension: plainText.extension,
      sizeBytes: buffer.length,
      sha256,
      width: null,
      height: null,
    };
  }

  throw new FileValidationError(
    'Formato no admitido en Wiki-Files. Formatos permitidos: PDF, DOCX, PPTX, XLSX, TXT, MD, PNG, JPG y WebP (sin macros ni ejecutables).',
    415,
    'ERR_MEDIA_UNSUPPORTED_TYPE'
  );
}
