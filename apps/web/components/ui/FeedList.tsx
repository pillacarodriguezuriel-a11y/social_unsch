'use client';

import React, { useState, useEffect } from 'react';
import {
  Heart,
  MessageCircle,
  ShieldCheck,
  Clock,
  Pencil,
  Trash2,
  X,
  Send,
  Check,
} from 'lucide-react';
import { findSchool } from '../../app/lib/catalogs';
import { useCatalogs } from '../../app/lib/useCatalogs';
import { resolveMediaUrl } from '../../app/lib/media-upload';
import { api } from '../../app/lib/api';

export interface FeedAttachment {
  id: string;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  original_filename: string;
  url: string;
}

export interface FeedPostItem {
  id: string;
  user_id: string;
  faculty_id: number | null;
  professional_school_id: number | null;
  content: string;
  is_visible: boolean;
  created_at: string;
  author_name: string;
  author_role: string;
  attachments?: FeedAttachment[];
  likes_count?: number;
  liked_by_me?: boolean;
  comments_count?: number;
}

interface FeedComment {
  id: string;
  post_id: string;
  user_id: string;
  author_name: string;
  author_role: string;
  content: string;
  created_at: string;
}

interface FeedListProps {
  posts: FeedPostItem[];
  currentUserId?: string;
  onLikeToggle: (postId: string) => Promise<void> | void;
  onPostUpdated: (postId: string, content: string) => void;
  onPostDeleted: (postId: string) => void;
  onError?: (message: string) => void;
}

export function FeedList({
  posts,
  currentUserId,
  onLikeToggle,
  onPostUpdated,
  onPostDeleted,
  onError,
}: FeedListProps) {
  const { catalog } = useCatalogs();
  const [lightboxImage, setLightboxImage] = useState<{ url: string; alt: string } | null>(null);
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [openCommentsPostId, setOpenCommentsPostId] = useState<string | null>(null);
  const [commentsByPost, setCommentsByPost] = useState<Record<string, FeedComment[]>>({});
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [postingComment, setPostingComment] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxImage(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const getRoleLabel = (role: string) => {
    switch (role.toLowerCase()) {
      case 'student':
        return 'Estudiante';
      case 'alumnus':
        return 'Egresado';
      case 'professor':
        return 'Docente';
      case 'administrator':
        return 'Administrador';
      default:
        return 'Comunidad';
    }
  };

  const getSchoolLabel = (schoolId: number | null) => {
    if (!schoolId) return 'Foro General';
    return findSchool(catalog, schoolId)?.name ?? 'Escuela profesional';
  };

  const formatTimestamp = (dateStr: string) => {
    try {
      const date = new Date(dateStr);
      const diffMins = Math.floor((Date.now() - date.getTime()) / 60000);
      if (diffMins < 1) return 'Hace unos instantes';
      if (diffMins < 60) return `Hace ${diffMins} min`;
      const diffHours = Math.floor(diffMins / 60);
      if (diffHours < 24) return `Hace ${diffHours} h`;
      return date.toLocaleDateString('es-PE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    } catch {
      return 'Reciente';
    }
  };

  const handleStartEdit = (post: FeedPostItem) => {
    setEditingPostId(post.id);
    setEditDraft(post.content);
  };

  const handleSaveEdit = async (postId: string) => {
    if (!editDraft.trim() || savingEdit) return;
    setSavingEdit(true);
    try {
      await api.patch(`/feed/${postId}`, { content: editDraft.trim() });
      onPostUpdated(postId, editDraft.trim());
      setEditingPostId(null);
    } catch (err: any) {
      onError?.(err.response?.data?.message || 'No se pudo actualizar la publicación.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeletePost = async (postId: string) => {
    if (!window.confirm('¿Eliminar esta publicación de forma permanente?')) return;
    try {
      await api.delete(`/feed/${postId}`);
      onPostDeleted(postId);
    } catch (err: any) {
      onError?.(err.response?.data?.message || 'No se pudo eliminar la publicación.');
    }
  };

  const toggleComments = async (postId: string) => {
    if (openCommentsPostId === postId) {
      setOpenCommentsPostId(null);
      return;
    }
    setOpenCommentsPostId(postId);
    setLoadingComments(true);
    try {
      const res = await api.get(`/feed/${postId}/comments`);
      setCommentsByPost((prev) => ({ ...prev, [postId]: res.data?.data || [] }));
    } catch (err: any) {
      onError?.(err.response?.data?.message || 'No se pudieron cargar los comentarios.');
    } finally {
      setLoadingComments(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent, postId: string) => {
    e.preventDefault();
    if (!commentDraft.trim() || postingComment) return;
    setPostingComment(true);
    try {
      const res = await api.post(`/feed/${postId}/comments`, { content: commentDraft.trim() });
      const created: FeedComment = res.data.data;
      setCommentsByPost((prev) => ({
        ...prev,
        [postId]: [...(prev[postId] || []), created],
      }));
      setCommentDraft('');
    } catch (err: any) {
      onError?.(err.response?.data?.message || 'No se pudo publicar el comentario.');
    } finally {
      setPostingComment(false);
    }
  };

  const handleDeleteComment = async (postId: string, commentId: string) => {
    try {
      await api.delete(`/feed/${postId}/comments/${commentId}`);
      setCommentsByPost((prev) => ({
        ...prev,
        [postId]: (prev[postId] || []).filter((c) => c.id !== commentId),
      }));
    } catch (err: any) {
      onError?.(err.response?.data?.message || 'No se pudo eliminar el comentario.');
    }
  };

  if (posts.length === 0) {
    return (
      <div className="bg-white border border-secondary/15 rounded-2xl p-8 text-center flex flex-col items-center gap-3">
        <span className="text-3xl">📭</span>
        <h4 className="text-sm font-bold text-primary">No hay publicaciones disponibles</h4>
        <p className="text-xs text-neutral-gray max-w-xs leading-relaxed">
          Sé el primero en compartir anuncios, dudas o apuntes académicos seleccionando tu escuela profesional.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {posts.map((post) => {
        const isOwner = Boolean(currentUserId && post.user_id === currentUserId);
        const isEditing = editingPostId === post.id;
        const comments = commentsByPost[post.id] || [];
        const commentsOpen = openCommentsPostId === post.id;

        return (
          <article
            key={post.id}
            className="bg-white border border-secondary/15 rounded-2xl p-5 shadow-sm text-left flex flex-col gap-3.5"
          >
            {/* Cabecera */}
            <div className="flex justify-between items-start gap-2">
              <div className="flex gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-primary/5 border border-primary/10 flex items-center justify-center font-bold text-primary uppercase text-sm shrink-0">
                  {(post.author_name || 'UN').substring(0, 2)}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-extrabold text-primary truncate">{post.author_name}</span>
                    <span title="Cuenta institucional @unsch.edu.pe">
                      <ShieldCheck className="w-4 h-4 text-secondary shrink-0" />
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                    <span className="text-[10px] font-bold bg-primary/5 text-primary border border-primary/10 px-1.5 py-0.5 rounded-md">
                      {getRoleLabel(post.author_role)}
                    </span>
                    <span className="text-[10px] font-bold bg-surface border border-secondary/15 text-neutral-gray px-1.5 py-0.5 rounded-md">
                      {getSchoolLabel(post.professional_school_id)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="flex items-center gap-1 text-[10px] font-bold text-neutral-gray/70">
                  <Clock className="w-3.5 h-3.5" />
                  {formatTimestamp(post.created_at)}
                </span>
                {isOwner && !isEditing && (
                  <>
                    <button
                      type="button"
                      aria-label="Editar publicación"
                      onClick={() => handleStartEdit(post)}
                      className="p-1 text-neutral-gray hover:text-primary cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Eliminar publicación"
                      onClick={() => handleDeletePost(post.id)}
                      className="p-1 text-neutral-gray hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Contenido / Editor inline */}
            {isEditing ? (
              <div className="flex flex-col gap-2">
                <textarea
                  value={editDraft}
                  onChange={(e) => setEditDraft(e.target.value)}
                  maxLength={2000}
                  rows={3}
                  className="w-full p-3 border border-secondary/20 rounded-xl text-sm text-primary"
                />
                <div className="flex gap-2 justify-end">
                  <button
                    type="button"
                    onClick={() => setEditingPostId(null)}
                    className="px-3 py-1.5 rounded-lg border border-secondary/20 text-xs font-bold text-neutral-gray cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={savingEdit || !editDraft.trim()}
                    onClick={() => handleSaveEdit(post.id)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary text-surface text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" /> Guardar
                  </button>
                </div>
              </div>
            ) : (
              post.content && (
                <p className="text-sm font-medium leading-relaxed text-primary/90 whitespace-pre-wrap break-words">
                  {post.content}
                </p>
              )
            )}

            {/* Imágenes adjuntas persistentes con visor ampliado accesible */}
            {post.attachments && post.attachments.length > 0 && (
              <div
                className={`grid gap-2 ${
                  post.attachments.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                }`}
              >
                {post.attachments.map((att) => {
                  const fullUrl = resolveMediaUrl(att.url);
                  return (
                    <button
                      key={att.id}
                      type="button"
                      onClick={() => setLightboxImage({ url: fullUrl, alt: att.original_filename })}
                      className="rounded-xl overflow-hidden border border-secondary/15 bg-surface cursor-zoom-in focus:outline-none focus:ring-2 focus:ring-primary"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={fullUrl}
                        alt={att.original_filename}
                        loading="lazy"
                        className="w-full max-h-72 object-cover"
                      />
                    </button>
                  );
                })}
              </div>
            )}

            {/* Reacciones y Comentarios reales */}
            <div className="flex gap-6 pt-3 border-t border-secondary/10 text-neutral-gray">
              <button
                type="button"
                aria-label={post.liked_by_me ? 'Quitar me gusta' : 'Me gusta'}
                aria-pressed={Boolean(post.liked_by_me)}
                onClick={() => onLikeToggle(post.id)}
                className={`flex items-center gap-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  post.liked_by_me ? 'text-primary' : 'hover:text-primary'
                }`}
              >
                <Heart className={`w-4 h-4 ${post.liked_by_me ? 'fill-primary text-primary' : ''}`} />
                <span>{post.likes_count ?? 0}</span>
              </button>

              <button
                type="button"
                onClick={() => toggleComments(post.id)}
                className="flex items-center gap-1.5 text-xs font-bold hover:text-primary transition-colors cursor-pointer"
              >
                <MessageCircle className="w-4 h-4" />
                <span>
                  Comentarios ({commentsOpen ? comments.length : (post.comments_count ?? 0)})
                </span>
              </button>
            </div>

            {/* Panel de comentarios persistentes */}
            {commentsOpen && (
              <div className="pt-3 border-t border-secondary/10 flex flex-col gap-3">
                {loadingComments ? (
                  <span className="text-xs text-neutral-gray">Cargando comentarios...</span>
                ) : comments.length === 0 ? (
                  <span className="text-xs text-neutral-gray">Sé el primero en comentar.</span>
                ) : (
                  <div className="flex flex-col gap-2">
                    {comments.map((c) => (
                      <div
                        key={c.id}
                        className="bg-surface/60 border border-secondary/10 rounded-xl px-3 py-2 flex items-start justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <span className="text-xs font-extrabold text-primary">{c.author_name}</span>
                          <p className="text-xs text-primary/90 whitespace-pre-wrap break-words mt-0.5">
                            {c.content}
                          </p>
                        </div>
                        {currentUserId === c.user_id && (
                          <button
                            type="button"
                            aria-label="Eliminar comentario"
                            onClick={() => handleDeleteComment(post.id, c.id)}
                            className="text-neutral-gray hover:text-red-600 p-1 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <form onSubmit={(e) => handleAddComment(e, post.id)} className="flex gap-2">
                  <input
                    type="text"
                    aria-label="Escribir un comentario"
                    value={commentDraft}
                    onChange={(e) => setCommentDraft(e.target.value)}
                    maxLength={1000}
                    placeholder="Escribe un comentario..."
                    className="flex-1 bg-surface/50 border border-secondary/20 rounded-xl px-3 py-2 text-xs text-primary"
                  />
                  <button
                    type="submit"
                    disabled={postingComment || !commentDraft.trim()}
                    className="px-3 py-2 bg-primary text-surface rounded-xl text-xs font-bold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </form>
              </div>
            )}
          </article>
        );
      })}

      {/* Lightbox accesible */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Vista ampliada: ${lightboxImage.alt}`}
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-4xl max-h-[90vh] flex flex-col items-center gap-2"
          >
            <button
              type="button"
              aria-label="Cerrar vista ampliada"
              onClick={() => setLightboxImage(null)}
              className="self-end p-2 rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={lightboxImage.url}
              alt={lightboxImage.alt}
              className="max-h-[80vh] max-w-full rounded-2xl object-contain bg-black"
            />
            <span className="text-xs text-white/80 font-medium">{lightboxImage.alt}</span>
          </div>
        </div>
      )}
    </div>
  );
}
