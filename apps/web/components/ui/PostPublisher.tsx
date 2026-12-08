'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Image as ImageIcon, AlertTriangle, Send, X, Loader2 } from 'lucide-react';
import { api } from '../../app/lib/api';
import { Button } from './Button';
import { findSchool, resolveSchoolSelection } from '../../app/lib/catalogs';
import { useCatalogs } from '../../app/lib/useCatalogs';
import { optimizeImageBeforeUpload, OptimizedImageResult } from '../../app/lib/image-optimizer';
import { uploadMediaBlob } from '../../app/lib/media-upload';

const MAX_IMAGES = 4;

interface PendingImageItem {
  localId: string;
  previewUrl: string;
  optimized: OptimizedImageResult;
  progress: number;
  mediaId?: string;
}

interface PostPublisherProps {
  onPublished: () => Promise<void> | void;
  onError: (error: { message: string; code: string } | null) => void;
}

function generateRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `post-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function PostPublisher({ onPublished, onError }: PostPublisherProps) {
  const [content, setContent] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const [user, setUser] = useState<any>(null);
  const [images, setImages] = useState<PendingImageItem[]>([]);
  const [isAlert, setIsAlert] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [optimizing, setOptimizing] = useState(false);
  const [requestId, setRequestId] = useState<string>(() => generateRequestId());

  const fileInputRef = useRef<HTMLInputElement>(null);
  const { status: catalogStatus, catalog, groups: schoolsByFaculty } = useCatalogs();

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const userStr = localStorage.getItem('user');
      if (userStr) {
        try {
          setUser(JSON.parse(userStr));
        } catch {
          setUser(null);
        }
      }
    }
  }, []);

  const handleImageAttach = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(e.target.files || []);
    e.target.value = '';
    if (selectedFiles.length === 0) return;

    const remainingSlots = MAX_IMAGES - images.length;
    if (remainingSlots <= 0) {
      onError({
        message: `Solo puedes adjuntar hasta ${MAX_IMAGES} imágenes por publicación.`,
        code: 'ERR_MEDIA_LIMIT',
      });
      return;
    }

    setOptimizing(true);
    onError(null);

    const toProcess = selectedFiles.slice(0, remainingSlots);
    const added: PendingImageItem[] = [];

    for (const file of toProcess) {
      try {
        const optimized = await optimizeImageBeforeUpload(file);
        added.push({
          localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          previewUrl: URL.createObjectURL(optimized.blob),
          optimized,
          progress: 0,
        });
      } catch (err: any) {
        onError({
          message: err?.message || 'Error al optimizar una de las imágenes seleccionadas.',
          code: 'ERR_IMAGE_OPTIMIZATION',
        });
      }
    }

    if (added.length > 0) {
      setImages((prev) => [...prev, ...added]);
    }
    setOptimizing(false);
  };

  const handleRemoveImage = (localId: string) => {
    setImages((prev) => {
      const target = prev.find((img) => img.localId === localId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((img) => img.localId !== localId);
    });
  };

  const handlePublishSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || optimizing) return;

    const trimmed = content.trim();
    if (!trimmed && images.length === 0) {
      onError({
        message: 'Escribe un texto o adjunta al menos una imagen para publicar.',
        code: 'ERR_VALIDATION_INVALID_FIELDS',
      });
      return;
    }
    if (trimmed.length > 2000) return;

    const explicitSchoolId = resolveSchoolSelection(catalog, schoolId);
    if (explicitSchoolId === undefined) return;
    const selectedSchoolId = explicitSchoolId ?? (typeof user?.school_id === 'number' ? user.school_id : null);
    const selectedFacultyId = findSchool(catalog, selectedSchoolId)?.faculty_id ?? null;

    setSubmitting(true);
    onError(null);

    try {
      const uploadedIds: string[] = [];
      for (const item of images) {
        if (item.mediaId) {
          uploadedIds.push(item.mediaId);
          continue;
        }
        const uploaded = await uploadMediaBlob({
          blob: item.optimized.blob,
          filename: item.optimized.filename,
          purpose: 'feed_image',
          onProgress: (pct) => {
            setImages((prev) =>
              prev.map((img) => (img.localId === item.localId ? { ...img, progress: pct } : img))
            );
          },
        });
        uploadedIds.push(uploaded.id);
        setImages((prev) =>
          prev.map((img) =>
            img.localId === item.localId ? { ...img, mediaId: uploaded.id, progress: 100 } : img
          )
        );
      }

      const finalText = trimmed ? (isAlert ? `🚨 ALERTA URGENTE: ${trimmed}` : trimmed) : '';

      // Confirmación real del servidor antes de mostrar éxito (con clave idempotente)
      await api.post('/feed', {
        content: finalText,
        faculty_id: selectedFacultyId,
        school_id: selectedSchoolId,
        media_ids: uploadedIds,
        client_request_id: requestId,
      });

      images.forEach((img) => URL.revokeObjectURL(img.previewUrl));
      setContent('');
      setImages([]);
      setIsAlert(false);
      setRequestId(generateRequestId());
      await onPublished();
    } catch (err: any) {
      onError({
        message:
          err.response?.data?.message ||
          err?.message ||
          'No se pudo publicar en el servidor. Puedes reintentar sin duplicar la publicación.',
        code: err.response?.data?.code || 'ERR_FEED_POST_FAILED',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const canSubmit = !submitting && !optimizing && (content.trim().length > 0 || images.length > 0) && content.length <= 2000;

  return (
    <div className="bg-white border border-secondary/15 rounded-2xl p-5 shadow-sm">
      <form onSubmit={handlePublishSubmit} className="flex flex-col gap-3.5">
        <div className="flex flex-wrap justify-between items-center gap-2">
          <span className="text-xs font-bold text-primary uppercase tracking-wider">
            Publicar en la Comunidad
          </span>

          <select
            aria-label="Seleccionar escuela profesional"
            value={schoolId}
            onChange={(e) => setSchoolId(e.target.value)}
            disabled={catalogStatus !== 'ready' || submitting}
            className="text-xs font-bold text-primary bg-surface/50 border border-secondary/15 px-3 py-1.5 rounded-lg outline-none focus:border-primary cursor-pointer"
          >
            <option value="">Escuela (Por Defecto)</option>
            {schoolsByFaculty.map((group) => (
              <optgroup
                key={group.faculty.id}
                label={group.faculty.abbreviation ? `${group.faculty.name} (${group.faculty.abbreviation})` : group.faculty.name}
              >
                {group.schools.map((school) => (
                  <option key={school.id} value={school.id}>
                    {school.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>

        {isAlert && (
          <div className="flex items-center gap-2 px-3 py-2 bg-primary/5 border border-primary/20 rounded-xl text-xs font-bold text-primary">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            <span>Modo Alerta Urgente activo</span>
          </div>
        )}

        <div className="relative">
          <textarea
            aria-label="Contenido de la publicación"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={
              images.length > 0
                ? 'Agrega un comentario opcional para acompañar tus imágenes...'
                : '¿Qué está pasando hoy en el campus universitario? Comparte anuncios, apuntes o consultas...'
            }
            maxLength={2000}
            rows={3}
            disabled={submitting}
            className="w-full p-4 border border-secondary/15 rounded-xl text-sm font-medium text-primary placeholder:text-neutral-gray/50 outline-none focus:ring-4 focus:ring-primary/10 focus:border-primary resize-none"
          />
          <span className="absolute bottom-3 right-3 text-[10px] font-bold text-neutral-gray/60">
            {content.length}/2000
          </span>
        </div>

        {/* Vista previa de hasta 4 imágenes optimizadas con progreso */}
        {images.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {images.map((item) => (
              <div
                key={item.localId}
                className="relative rounded-xl overflow-hidden border border-secondary/15 bg-surface flex flex-col"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.previewUrl}
                  alt={item.optimized.filename}
                  className="w-full h-24 object-cover"
                />
                {!submitting && (
                  <button
                    type="button"
                    aria-label={`Quitar ${item.optimized.filename}`}
                    onClick={() => handleRemoveImage(item.localId)}
                    className="absolute top-1.5 right-1.5 bg-black/60 text-white w-6 h-6 rounded-full flex items-center justify-center hover:bg-black/80 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <div className="px-2 py-1 text-[10px] font-semibold text-neutral-gray truncate">
                  {Math.round(item.optimized.finalBytes / 1024)} KB · {item.optimized.width}×{item.optimized.height}
                </div>
                {item.progress > 0 && item.progress < 100 && (
                  <div className="h-1 bg-secondary/15 w-full">
                    <div className="h-full bg-primary transition-all" style={{ width: `${item.progress}%` }} />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={handleImageAttach}
        />

        <div className="flex justify-between items-center pt-2 border-t border-secondary/10">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting || optimizing || images.length >= MAX_IMAGES}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold text-neutral-gray hover:text-primary hover:bg-primary/5 disabled:opacity-40 cursor-pointer"
              title="Adjuntar hasta 4 imágenes (máx. 8 MB original, optimizadas <= 1 MB)"
            >
              <ImageIcon className="w-4 h-4" />
              <span>Imágenes ({images.length}/{MAX_IMAGES})</span>
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => setIsAlert(!isAlert)}
              className={`p-2 rounded-lg transition-colors cursor-pointer ${
                isAlert
                  ? 'text-primary bg-primary/10 border border-primary/20'
                  : 'text-neutral-gray hover:text-primary hover:bg-primary/5'
              }`}
              title="Marcar como Alerta Urgente"
              aria-label="Marcar como Alerta Urgente"
            >
              <AlertTriangle className="w-4 h-4" />
            </button>
          </div>

          <Button
            type="submit"
            disabled={!canSubmit}
            className="w-auto py-2.5 px-5 font-extrabold flex items-center gap-1.5"
          >
            {submitting || optimizing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                {optimizing ? 'Optimizando...' : 'Publicando...'}
              </>
            ) : (
              <>
                Publicar
                <Send className="w-4 h-4" />
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}
