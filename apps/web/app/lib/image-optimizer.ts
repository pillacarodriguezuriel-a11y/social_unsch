/**
 * Optimizador de imágenes en el navegador antes del envío al servidor.
 *
 * Límites configurables por defecto:
 * - Original máximo: 8 MB
 * - Lado mayor objetivo: 1600 px
 * - Formato preferido: WebP (respaldo JPEG si el navegador no soporta WebP)
 * - Objetivo orientativo: 200–400 KB (sin prometer reducción fija para toda imagen)
 * - Máximo final admitido: 1 MB
 * - Nunca aumenta el peso de una imagen ya optimizada que cumple dimensiones y límite final.
 */

export const IMAGE_MAX_ORIGINAL_BYTES = 8 * 1024 * 1024;
export const IMAGE_MAX_FINAL_BYTES = 1 * 1024 * 1024;
export const IMAGE_TARGET_BYTES = 400 * 1024;
export const IMAGE_MAX_LONG_SIDE = 1600;
export const IMAGE_MAX_DECODE_DIMENSION = 10000;
export const IMAGE_MAX_DECODE_PIXELS = 40_000_000; // 40 MP para resguardar memoria del dispositivo

export const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export interface OptimizedImageResult {
  blob: Blob;
  filename: string;
  originalBytes: number;
  finalBytes: number;
  width: number;
  height: number;
  mimeType: string;
  keptOriginal: boolean;
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se pudo leer la imagen. Verifica que el archivo no esté dañado.'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}

function replaceExtension(filename: string, nextExt: string): string {
  const base = filename.replace(/\.[^.]+$/, '') || 'imagen';
  return `${base}.${nextExt}`;
}

export async function optimizeImageBeforeUpload(file: File): Promise<OptimizedImageResult> {
  if (!ALLOWED_IMAGE_MIME_TYPES.has(file.type)) {
    throw new Error('Formato no soportado. Usa únicamente imágenes JPG, PNG o WebP.');
  }

  if (file.size === 0) {
    throw new Error('El archivo de imagen está vacío.');
  }

  if (file.size > IMAGE_MAX_ORIGINAL_BYTES) {
    throw new Error('La imagen original supera el máximo permitido de 8 MB.');
  }

  const img = await loadImageElement(file);
  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;

  if (origW <= 0 || origH <= 0) {
    throw new Error('No se pudieron determinar las dimensiones de la imagen.');
  }

  if (
    origW > IMAGE_MAX_DECODE_DIMENSION ||
    origH > IMAGE_MAX_DECODE_DIMENSION ||
    origW * origH > IMAGE_MAX_DECODE_PIXELS
  ) {
    throw new Error(
      `La imagen (${origW}x${origH}px) es demasiado grande para optimizarse de forma segura en el navegador. Reduce su resolución antes de subirla.`
    );
  }

  const longestSide = Math.max(origW, origH);
  const scale = longestSide > IMAGE_MAX_LONG_SIDE ? IMAGE_MAX_LONG_SIDE / longestSide : 1;
  const targetW = Math.max(1, Math.round(origW * scale));
  const targetH = Math.max(1, Math.round(origH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Tu navegador no pudo inicializar el lienzo de optimización de imagen.');
  }

  // Dibujar en canvas elimina metadatos EXIF/GPS innecesarios
  ctx.drawImage(img, 0, 0, targetW, targetH);

  // Intentar WebP primero; si el navegador devuelve PNG al no soportar WebP, usar JPEG
  let candidate = await canvasToBlob(canvas, 'image/webp', 0.8);
  let chosenMime = 'image/webp';
  let chosenExt = 'webp';

  if (!candidate || candidate.type !== 'image/webp') {
    chosenMime = 'image/jpeg';
    chosenExt = 'jpg';
    candidate = await canvasToBlob(canvas, 'image/jpeg', 0.82);
  }

  // Ajustar calidad progresivamente si supera el objetivo orientativo (~400 KB)
  if (candidate && candidate.size > IMAGE_TARGET_BYTES) {
    for (const q of [0.68, 0.56]) {
      const smaller = await canvasToBlob(canvas, chosenMime, q);
      if (smaller && smaller.size < candidate.size) {
        candidate = smaller;
      }
      if (candidate && candidate.size <= IMAGE_TARGET_BYTES) break;
    }
  }

  if (!candidate) {
    throw new Error('No se pudo comprimir la imagen.');
  }

  // No inflar un archivo ya optimizado que ya cumple dimensiones y peso final
  const originalAlreadyValid = scale === 1 && file.size <= IMAGE_MAX_FINAL_BYTES;
  if (originalAlreadyValid && candidate.size >= file.size) {
    return {
      blob: file,
      filename: file.name,
      originalBytes: file.size,
      finalBytes: file.size,
      width: origW,
      height: origH,
      mimeType: file.type,
      keptOriginal: true,
    };
  }

  if (candidate.size > IMAGE_MAX_FINAL_BYTES) {
    throw new Error(
      `Incluso optimizada (${Math.round(candidate.size / 1024)} KB), la imagen supera el límite final de 1 MB. Elige una imagen más ligera.`
    );
  }

  return {
    blob: candidate,
    filename: replaceExtension(file.name, chosenExt),
    originalBytes: file.size,
    finalBytes: candidate.size,
    width: targetW,
    height: targetH,
    mimeType: chosenMime,
    keptOriginal: false,
  };
}
