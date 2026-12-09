'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { PostPublisher } from '../../components/ui/PostPublisher';
import { FeedList, FeedPostItem } from '../../components/ui/FeedList';
import { CampusRadar } from '../../components/ui/CampusRadar';
import { api } from '../lib/api';
import { Alert } from '../../components/ui/Alert';
import { useCatalogs } from '../lib/useCatalogs';
import { Users, MessageSquare } from 'lucide-react';

export default function DashboardPage() {
  const router = useRouter();
  const { catalog, status: catalogStatus } = useCatalogs();
  const [posts, setPosts] = useState<FeedPostItem[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string>('');
  const [filterSchoolId, setFilterSchoolId] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [errorAlert, setErrorAlert] = useState<{ message: string; code: string } | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('user');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.id) setCurrentUserId(parsed.id);
        }
      } catch {
        // ignorar
      }
    }
  }, []);

  const fetchFeedPosts = useCallback(
    async (pageNum: number = 1) => {
      try {
        setLoading(true);
        const params: Record<string, string | number> = { page: pageNum, limit: 20 };
        if (filterSchoolId) params.school_id = filterSchoolId;
        const response = await api.get('/feed', { params });
        setPosts(response?.data?.data || []);
      } catch (err: any) {
        setErrorAlert({
          message: err.response?.data?.message || 'No se pudieron cargar las publicaciones del Feed.',
          code: err.response?.data?.code || 'ERR_FEED_LOAD',
        });
        setPosts([]);
      } finally {
        setLoading(false);
      }
    },
    [filterSchoolId]
  );

  useEffect(() => {
    fetchFeedPosts(page);
  }, [fetchFeedPosts, page]);

  const handleLikeToggle = async (postId: string) => {
    try {
      const res = await api.post(`/feed/${postId}/reactions`);
      const { liked, likes_count } = res.data.data;
      setPosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, liked_by_me: liked, likes_count } : p))
      );
    } catch (err: any) {
      setErrorAlert({
        message: err.response?.data?.message || 'No se pudo registrar tu reacción.',
        code: err.response?.data?.code || 'ERR_REACTION_FAILED',
      });
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
      {/* Columna Central (Feed y Publicador) */}
      <div className="lg:col-span-2 flex flex-col gap-5">
        {errorAlert && (
          <Alert title="Error" description={errorAlert.message} variant="error" />
        )}

        <PostPublisher
          onPublished={() => {
            setPage(1);
            return fetchFeedPosts(1);
          }}
          onError={setErrorAlert}
        />

        {/* Filtro por escuela profesional real */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-secondary/15 rounded-xl px-4 py-2.5">
          <span className="text-xs font-extrabold text-primary">Filtrar publicaciones</span>
          <select
            aria-label="Filtrar publicaciones por escuela profesional"
            value={filterSchoolId}
            disabled={catalogStatus !== 'ready'}
            onChange={(e) => {
              setFilterSchoolId(e.target.value);
              setPage(1);
            }}
            className="text-xs font-bold text-primary bg-surface border border-secondary/15 rounded-lg px-3 py-1.5"
          >
            <option value="">Todas las escuelas</option>
            {(catalog?.schools || []).map((s) => (
              <option key={s.id} value={String(s.id)}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="bg-white border border-secondary/15 rounded-2xl p-10 text-center text-xs font-bold text-neutral-gray">
            Cargando publicaciones reales...
          </div>
        ) : (
          <FeedList
            posts={posts}
            currentUserId={currentUserId}
            onLikeToggle={handleLikeToggle}
            onPostUpdated={(postId, nextContent) =>
              setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, content: nextContent } : p)))
            }
            onPostDeleted={(postId) => setPosts((prev) => prev.filter((p) => p.id !== postId))}
            onError={(message) => setErrorAlert({ message, code: 'ERR_FEED_ACTION' })}
          />
        )}

        <div className="flex items-center justify-between text-xs font-bold text-neutral-gray">
          <button
            type="button"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-3 py-1.5 rounded-lg bg-white border border-secondary/20 text-primary disabled:opacity-40 cursor-pointer"
          >
            Anterior
          </button>
          <span>Página {page}</span>
          <button
            type="button"
            disabled={posts.length < 20 || loading}
            onClick={() => setPage((p) => p + 1)}
            className="px-3 py-1.5 rounded-lg bg-white border border-secondary/20 text-primary disabled:opacity-40 cursor-pointer"
          >
            Siguiente
          </button>
        </div>
      </div>

      {/* Columna Derecha fija en escritorio (estilo panel lateral de red social) */}
      <aside
        aria-label="Campus Radar y Accesos Directos"
        className="flex flex-col gap-5 lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto lg:pr-1 social-sticky-rail"
      >
        <CampusRadar />

        <div className="bg-white border border-secondary/15 rounded-2xl p-5 shadow-sm text-left flex flex-col gap-3">
          <span className="text-xs font-bold text-primary uppercase tracking-wider">
            Accesos Directos
          </span>
          <p className="text-xs text-neutral-gray leading-relaxed">
            Conecta con compañeros de tesis mediante habilidades reales o revisa tus mensajes privados.
          </p>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => router.push('/matchmaking')}
              className="w-full py-2 px-3 bg-primary text-surface rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Users className="w-4 h-4" />
              Ir a Matchmaking
            </button>
            <button
              type="button"
              onClick={() => router.push('/chat')}
              className="w-full py-2 px-3 bg-surface border border-secondary/20 text-primary rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <MessageSquare className="w-4 h-4" />
              Abrir Mensajes Privados
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
