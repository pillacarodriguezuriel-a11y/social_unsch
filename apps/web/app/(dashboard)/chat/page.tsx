'use client';

import React, { useState, useEffect, useRef, useCallback, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  MessageSquare,
  Send,
  Search,
  Plus,
  X,
  ArrowLeft,
  Ban,
  Flag,
  Check,
  XCircle,
  RefreshCw,
  AlertCircle,
  Wifi,
  WifiOff,
  ChevronUp,
  Lock,
} from 'lucide-react';
import { api } from '../../lib/api';
import { Alert } from '../../../components/ui/Alert';
import { Button } from '../../../components/ui/Button';

interface ConversationContext {
  id: string;
  origin: 'profile' | 'matchmaking' | 'marketplace' | 'carpooling';
  reference_id: string;
  requester_id: string;
  recipient_id: string;
  status: 'pending' | 'active' | 'rejected' | 'revoked';
  intro_messages_used: number;
}

interface ConversationSummary {
  id: string;
  peer_user_id: string;
  peer_full_name: string;
  peer_role: string;
  peer_school_name: string | null;
  last_message_at: string | null;
  last_message_preview: string | null;
  unread_count: number;
  last_read_at: string | null;
  is_blocked: boolean;
  blocked_by_me: boolean;
  contexts: ConversationContext[];
}

interface ChatMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  origin: string;
  reference_id: string | null;
  body: string;
  client_message_id: string | null;
  created_at: string;
  localStatus?: 'sending' | 'sent' | 'failed';
  errorText?: string;
}

interface DirectoryUser {
  id: string;
  full_name: string;
  role: string;
  school_name: string | null;
}

const ORIGIN_LABELS: Record<string, string> = {
  profile: 'Perfil',
  matchmaking: 'Matchmaking',
  marketplace: 'Marketplace',
  carpooling: 'Ruta',
};

function buildWsUrl(): string {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000/api/v1';
  const base = apiUrl.replace(/\/api\/v1\/?$/, '');
  const wsBase = base.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
  return `${wsBase}/ws/chat`;
}

function generateClientMsgId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function ChatPageInner() {
  const searchParams = useSearchParams();
  const [currentUserId, setCurrentUserId] = useState<string>('');
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasMoreHistory, setHasMoreHistory] = useState(false);
  const [nextCursor, setNextCursor] = useState<{ created_at: string; id: string } | null>(null);

  const [loadingList, setLoadingList] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState('');
  const [wsConnected, setWsConnected] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  // Modales
  const [isNewModalOpen, setIsNewModalOpen] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [userResults, setUserResults] = useState<DirectoryUser[]>([]);
  const [selectedNewPeer, setSelectedNewPeer] = useState<DirectoryUser | null>(null);
  const [introText, setIntroText] = useState('');
  const [creatingConv, setCreatingConv] = useState(false);

  const [isReportOpen, setIsReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('harassment');
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const activeConvIdRef = useRef<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  const deepLinkHandledRef = useRef(false);

  activeConvIdRef.current = activeConvId;
  messagesRef.current = messages;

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

  const loadConversations = useCallback(async () => {
    try {
      const res = await api.get('/chat/conversations');
      setConversations(res.data?.data || []);
    } catch (err: any) {
      setErrorMsg(err.response?.data?.message || 'No se pudo cargar tu bandeja de mensajes.');
    } finally {
      setLoadingList(false);
    }
  }, []);

  const markRead = useCallback(async (convId: string) => {
    try {
      await api.post(`/chat/conversations/${convId}/read`);
      setConversations((prev) =>
        prev.map((c) => (c.id === convId ? { ...c, unread_count: 0 } : c))
      );
    } catch {
      // silencioso
    }
  }, []);

  const loadMessages = useCallback(
    async (convId: string) => {
      setLoadingMessages(true);
      setErrorMsg(null);
      try {
        const res = await api.get(`/chat/conversations/${convId}/messages`, {
          params: { limit: 30 },
        });
        setMessages((res.data?.data || []).map((m: ChatMessage) => ({ ...m, localStatus: 'sent' })));
        setHasMoreHistory(Boolean(res.data?.has_more));
        setNextCursor(res.data?.next_cursor || null);
        await markRead(convId);
      } catch (err: any) {
        setErrorMsg(err.response?.data?.message || 'No se pudo cargar el historial de mensajes.');
        setMessages([]);
      } finally {
        setLoadingMessages(false);
      }
    },
    [markRead]
  );

  // Recuperar mensajes perdidos tras reconexión usando cursor hacia adelante (HTTP)
  const recoverMissedMessages = useCallback(async (convId: string) => {
    const confirmed = messagesRef.current.filter((m) => m.localStatus !== 'failed' && !m.id.startsWith('temp-'));
    const last = confirmed[confirmed.length - 1];
    if (!last) return;

    try {
      const res = await api.get(`/chat/conversations/${convId}/messages`, {
        params: {
          limit: 50,
          after_created_at: last.created_at,
          after_id: last.id,
        },
      });
      const incoming: ChatMessage[] = (res.data?.data || []).map((m: ChatMessage) => ({
        ...m,
        localStatus: 'sent' as const,
      }));
      if (incoming.length > 0) {
        setMessages((prev) => {
          const byId = new Set(prev.map((m) => m.id));
          const merged = [...prev];
          for (const msg of incoming) {
            if (!byId.has(msg.id)) merged.push(msg);
          }
          return merged;
        });
      }
    } catch {
      // silencioso
    }
  }, []);

  const loadOlderMessages = async () => {
    if (!activeConvId || !nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const res = await api.get(`/chat/conversations/${activeConvId}/messages`, {
        params: {
          limit: 30,
          before_created_at: nextCursor.created_at,
          before_id: nextCursor.id,
        },
      });
      const older: ChatMessage[] = (res.data?.data || []).map((m: ChatMessage) => ({
        ...m,
        localStatus: 'sent' as const,
      }));
      setMessages((prev) => [...older, ...prev]);
      setHasMoreHistory(Boolean(res.data?.has_more));
      setNextCursor(res.data?.next_cursor || null);
    } catch (err: any) {
      setErrorMsg(err.response?.data?.message || 'Error al cargar mensajes anteriores.');
    } finally {
      setLoadingOlder(false);
    }
  };

  // Carga inicial de conversaciones + manejo de deep-link (?peer=&origin=&ref=)
  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (deepLinkHandledRef.current) return;
    const peer = searchParams.get('peer');
    const origin = searchParams.get('origin') as 'profile' | 'matchmaking' | 'marketplace' | 'carpooling' | null;
    const ref = searchParams.get('ref') || undefined;
    if (!peer || !origin) return;

    deepLinkHandledRef.current = true;
    (async () => {
      try {
        const res = await api.post('/chat/conversations', {
          peer_user_id: peer,
          origin,
          reference_id: ref,
        });
        const convId = res.data?.data?.conversation_id;
        await loadConversations();
        if (convId) {
          setActiveConvId(convId);
        }
      } catch (err: any) {
        setErrorMsg(
          err.response?.data?.message || 'No se pudo abrir la conversación con los permisos del origen.'
        );
      }
    })();
  }, [searchParams, loadConversations]);

  useEffect(() => {
    if (activeConvId) {
      loadMessages(activeConvId);
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'subscribe', conversation_id: activeConvId }));
      }
    }
  }, [activeConvId, loadMessages]);

  // Conexión WebSocket autenticada sin pings artificiales de keep-alive
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const token = localStorage.getItem('token');
    if (!token) return;

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const connect = () => {
      if (cancelled) return;
      const currentToken = localStorage.getItem('token');
      if (!currentToken) return;

      const ws = new WebSocket(buildWsUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        // Autenticar vía primer frame (nunca por query string)
        ws.send(JSON.stringify({ type: 'auth', token: currentToken }));
      };

      ws.onmessage = (event) => {
        try {
          const frame = JSON.parse(event.data);
          if (frame.type === 'auth.ok') {
            setWsConnected(true);
            attempt = 0;
            if (activeConvIdRef.current) {
              ws.send(JSON.stringify({ type: 'subscribe', conversation_id: activeConvIdRef.current }));
              recoverMissedMessages(activeConvIdRef.current);
            }
          } else if (frame.type === 'message.new' && frame.message) {
            const msg: ChatMessage = { ...frame.message, localStatus: 'sent' };
            if (msg.conversation_id === activeConvIdRef.current) {
              setMessages((prev) => {
                const exists = prev.some(
                  (m) =>
                    m.id === msg.id ||
                    (msg.client_message_id && m.client_message_id === msg.client_message_id)
                );
                if (exists) {
                  return prev.map((m) =>
                    m.id === msg.id || (msg.client_message_id && m.client_message_id === msg.client_message_id)
                      ? msg
                      : m
                  );
                }
                return [...prev, msg];
              });
              markRead(msg.conversation_id);
            }
            loadConversations();
          } else if (frame.type === 'error' && frame.code === 'ERR_AUTH_TOKEN_EXPIRED') {
            setWsConnected(false);
            setErrorMsg('Tu sesión expiró. Inicia sesión nuevamente para continuar chateando.');
          }
        } catch {
          // ignorar frame malformado
        }
      };

      ws.onclose = (ev) => {
        setWsConnected(false);
        // Si cerró por expiración de token (4401) o cierre voluntario, no reconectar en bucle
        if (cancelled || ev.code === 4401 || ev.code === 4403) return;
        // Backoff exponencial moderado (máx 30s) sin tráfico artificial
        attempt = Math.min(attempt + 1, 5);
        const delayMs = Math.min(2000 * Math.pow(2, attempt - 1), 30000);
        reconnectTimer = setTimeout(() => {
          if (!cancelled && document.visibilityState === 'visible') {
            connect();
          }
        }, delayMs);
      };

      ws.onerror = () => {
        setWsConnected(false);
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.close(1000, 'Desmontaje');
        wsRef.current = null;
      }
    };
  }, [loadConversations, markRead, recoverMissedMessages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  // Búsqueda de usuarios para nueva conversación
  useEffect(() => {
    if (!isNewModalOpen || userSearch.trim().length < 2) {
      setUserResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await api.get('/chat/users', { params: { q: userSearch.trim() } });
        setUserResults(res.data?.data || []);
      } catch {
        setUserResults([]);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [isNewModalOpen, userSearch]);

  const sendMessageWithIdempotency = async (
    convId: string,
    bodyText: string,
    existingClientId?: string
  ) => {
    const clientMsgId = existingClientId || generateClientMsgId();
    const tempId = `temp-${clientMsgId}`;

    const optimistic: ChatMessage = {
      id: tempId,
      conversation_id: convId,
      sender_id: currentUserId,
      origin: 'profile',
      reference_id: null,
      body: bodyText,
      client_message_id: clientMsgId,
      created_at: new Date().toISOString(),
      localStatus: 'sending',
    };

    setMessages((prev) => {
      const idx = prev.findIndex((m) => m.client_message_id === clientMsgId);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], localStatus: 'sending', errorText: undefined };
        return copy;
      }
      return [...prev, optimistic];
    });

    try {
      const res = await api.post(`/chat/conversations/${convId}/messages`, {
        body: bodyText,
        client_message_id: clientMsgId,
      });
      const saved: ChatMessage = { ...res.data.data, localStatus: 'sent' };
      setMessages((prev) =>
        prev.map((m) => (m.client_message_id === clientMsgId || m.id === tempId ? saved : m))
      );
      loadConversations();
    } catch (err: any) {
      const errText = err.response?.data?.message || 'Error al enviar. Intenta reintentar.';
      setMessages((prev) =>
        prev.map((m) =>
          m.client_message_id === clientMsgId || m.id === tempId
            ? { ...m, localStatus: 'failed', errorText: errText }
            : m
        )
      );
      setErrorMsg(errText);
    }
  };

  const handleSendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConvId || !draft.trim()) return;
    const text = draft.trim();
    setDraft('');
    setErrorMsg(null);
    await sendMessageWithIdempotency(activeConvId, text);
  };

  const handleStartProfileRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedNewPeer || creatingConv) return;
    setCreatingConv(true);
    setErrorMsg(null);
    try {
      const res = await api.post('/chat/conversations', {
        peer_user_id: selectedNewPeer.id,
        origin: 'profile',
        intro_message: introText.trim() || undefined,
        client_message_id: introText.trim() ? generateClientMsgId() : undefined,
      });
      const convId = res.data?.data?.conversation_id;
      setIsNewModalOpen(false);
      setSelectedNewPeer(null);
      setIntroText('');
      setUserSearch('');
      await loadConversations();
      if (convId) setActiveConvId(convId);
      setInfoMsg('Solicitud de conversación creada.');
    } catch (err: any) {
      setErrorMsg(err.response?.data?.message || 'No se pudo iniciar la conversación.');
    } finally {
      setCreatingConv(false);
    }
  };

  const handleRespondContext = async (contextId: string, action: 'accept' | 'reject') => {
    setErrorMsg(null);
    try {
      await api.patch(`/chat/contexts/${contextId}`, { action });
      setInfoMsg(action === 'accept' ? 'Solicitud aceptada. Ya pueden conversar libremente.' : 'Solicitud rechazada.');
      await loadConversations();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.message || 'No se pudo actualizar la solicitud.');
    }
  };

  const handleBlockPeer = async (conv: ConversationSummary) => {
    setErrorMsg(null);
    try {
      if (conv.blocked_by_me) {
        await api.delete(`/chat/blocks/${conv.peer_user_id}`);
        setInfoMsg(`Desbloqueaste a ${conv.peer_full_name}.`);
      } else {
        await api.post('/chat/blocks', { blocked_user_id: conv.peer_user_id });
        setInfoMsg(`Bloqueaste a ${conv.peer_full_name}. No podrá enviarte mensajes.`);
      }
      await loadConversations();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.message || 'No se pudo actualizar el bloqueo.');
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConvId || submittingReport) return;
    setSubmittingReport(true);
    try {
      await api.post('/chat/reports', {
        target_type: 'conversation',
        target_id: activeConvId,
        reason: reportReason,
        details: reportDetails.trim() || undefined,
      });
      setIsReportOpen(false);
      setReportDetails('');
      setInfoMsg('Reporte registrado correctamente.');
    } catch (err: any) {
      setErrorMsg(err.response?.data?.message || 'No se pudo enviar el reporte.');
    } finally {
      setSubmittingReport(false);
    }
  };

  const activeConv = conversations.find((c) => c.id === activeConvId) || null;
  const incomingPendingCtx = activeConv?.contexts.find(
    (ctx) => ctx.status === 'pending' && ctx.recipient_id === currentUserId
  );
  const outgoingPendingOnly =
    activeConv &&
    !activeConv.contexts.some((c) => c.status === 'active') &&
    activeConv.contexts.find((c) => c.status === 'pending' && c.requester_id === currentUserId);

  return (
    <div className="flex flex-col gap-4 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-secondary/15 pb-3">
        <div className="text-left">
          <h1 className="text-xl font-black text-primary flex items-center gap-2 tracking-tight">
            <MessageSquare className="w-6 h-6 text-primary" />
            Mensajes Privados
          </h1>
          <p className="text-xs text-neutral-gray font-medium">
            Conversaciones 1 a 1 persistentes en servidor. Comunicación cifrada en tránsito (HTTPS/WSS), sin cifrado extremo a extremo.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
              wsConnected
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}
          >
            {wsConnected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            {wsConnected ? 'En vivo' : 'Modo HTTP'}
          </span>

          <Button
            type="button"
            onClick={() => setIsNewModalOpen(true)}
            className="w-auto py-2 px-3.5 text-xs flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Nueva solicitud
          </Button>
        </div>
      </div>

      {errorMsg && <Alert title="Aviso" description={errorMsg} variant="error" />}
      {infoMsg && <Alert title="Estado" description={infoMsg} variant="info" />}

      {/* Contenedor tipo Messenger (2 paneles en escritorio, 1 panel alternable en móvil) */}
      <div className="bg-white border border-secondary/15 rounded-2xl shadow-sm overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[540px] max-h-[72vh]">
        {/* Panel Izquierdo: Bandeja de conversaciones */}
        <aside
          className={`md:col-span-4 border-r border-secondary/15 flex flex-col overflow-hidden ${
            activeConvId ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="p-3.5 border-b border-secondary/10 bg-surface/40 text-left">
            <span className="text-xs font-black text-primary uppercase tracking-wider">
              Bandeja ({conversations.length})
            </span>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-secondary/10">
            {loadingList ? (
              <div className="p-8 text-center text-xs font-bold text-neutral-gray">
                Cargando conversaciones...
              </div>
            ) : conversations.length === 0 ? (
              <div className="p-8 text-center flex flex-col items-center gap-2">
                <MessageSquare className="w-8 h-8 text-secondary/40" />
                <p className="text-xs font-bold text-primary">Aún no tienes conversaciones</p>
                <p className="text-[11px] text-neutral-gray">
                  Envía una solicitud desde aquí o contacta desde Matchmaking, Marketplace o Ruta Sancristobalina.
                </p>
              </div>
            ) : (
              conversations.map((conv) => {
                const isSelected = conv.id === activeConvId;
                const hasIncomingPending = conv.contexts.some(
                  (c) => c.status === 'pending' && c.recipient_id === currentUserId
                );
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => setActiveConvId(conv.id)}
                    className={`w-full p-3.5 text-left transition-colors flex flex-col gap-1.5 cursor-pointer ${
                      isSelected ? 'bg-primary/5 border-l-4 border-primary' : 'hover:bg-surface/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-primary truncate">
                        {conv.peer_full_name}
                      </span>
                      {conv.unread_count > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-primary text-surface text-[10px] font-black">
                          {conv.unread_count}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {conv.contexts.map((ctx) => (
                        <span
                          key={ctx.id}
                          className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${
                            ctx.status === 'pending'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : ctx.status === 'active'
                                ? 'bg-surface text-secondary border-secondary/20'
                                : 'bg-neutral-100 text-neutral-500 border-neutral-200'
                          }`}
                        >
                          {ORIGIN_LABELS[ctx.origin] || ctx.origin}
                          {ctx.status === 'pending' ? ' (pendiente)' : ''}
                        </span>
                      ))}
                      {conv.is_blocked && (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-red-50 text-red-700 border border-red-200">
                          Bloqueado
                        </span>
                      )}
                    </div>

                    <p className="text-[11px] text-neutral-gray truncate">
                      {hasIncomingPending
                        ? 'Solicitud de conversación pendiente de respuesta'
                        : conv.last_message_preview || 'Sin mensajes todavía'}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Panel Derecho: Hilo de mensajes */}
        <section
          className={`md:col-span-8 flex flex-col overflow-hidden ${
            activeConvId ? 'flex' : 'hidden md:flex'
          }`}
        >
          {!activeConv ? (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center gap-2">
              <MessageSquare className="w-10 h-10 text-secondary/35" />
              <h2 className="text-sm font-black text-primary">Selecciona una conversación</h2>
              <p className="text-xs text-neutral-gray max-w-xs">
                Aquí aparecerá el historial persistente de mensajes, el estado de entrega y las opciones de privacidad.
              </p>
            </div>
          ) : (
            <>
              {/* Cabecera del hilo */}
              <div className="p-3.5 border-b border-secondary/15 flex items-center justify-between gap-2 bg-surface/30">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    aria-label="Volver a bandeja"
                    onClick={() => setActiveConvId(null)}
                    className="md:hidden p-1.5 rounded-lg text-primary hover:bg-secondary/10 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="min-w-0 text-left">
                    <h2 className="text-sm font-black text-primary truncate">{activeConv.peer_full_name}</h2>
                    <p className="text-[11px] text-neutral-gray truncate">
                      {activeConv.peer_school_name || 'Comunidad UNSCH'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsReportOpen(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-secondary/20 text-[11px] font-bold text-neutral-gray hover:text-primary cursor-pointer"
                  >
                    <Flag className="w-3.5 h-3.5" />
                    Reportar
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBlockPeer(activeConv)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                      activeConv.blocked_by_me
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-red-50 text-red-700 border-red-200'
                    }`}
                  >
                    <Ban className="w-3.5 h-3.5" />
                    {activeConv.blocked_by_me ? 'Desbloquear' : 'Bloquear'}
                  </button>
                </div>
              </div>

              {/* Banner de solicitud entrante pendiente */}
              {incomingPendingCtx && (
                <div className="p-3 bg-amber-50 border-b border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-left">
                  <span className="text-xs font-bold text-amber-900">
                    {activeConv.peer_full_name} te envió una solicitud de conversación desde Perfil. ¿Deseas aceptarla?
                  </span>
                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleRespondContext(incomingPendingCtx.id, 'accept')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary text-surface text-xs font-extrabold cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" /> Aceptar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRespondContext(incomingPendingCtx.id, 'reject')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-red-200 text-red-700 text-xs font-extrabold cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Rechazar
                    </button>
                  </div>
                </div>
              )}

              {/* Banner de solicitud saliente pendiente */}
              {outgoingPendingOnly && (
                <div className="px-4 py-2 bg-surface border-b border-secondary/10 text-[11px] font-bold text-secondary flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {outgoingPendingOnly.intro_messages_used >= 1
                      ? 'Introducción enviada. Espera a que el destinatario acepte tu solicitud para seguir escribiendo.'
                      : 'Solicitud pendiente: puedes enviar 1 mensaje de introducción breve (máx. 300 caracteres) antes de que acepte.'}
                  </span>
                </div>
              )}

              {/* Lista de mensajes */}
              <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3 bg-surface/20">
                {hasMoreHistory && (
                  <button
                    type="button"
                    disabled={loadingOlder}
                    onClick={loadOlderMessages}
                    className="self-center inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border border-secondary/20 text-[11px] font-bold text-primary hover:bg-surface cursor-pointer disabled:opacity-50"
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                    {loadingOlder ? 'Cargando...' : 'Cargar mensajes anteriores'}
                  </button>
                )}

                {loadingMessages ? (
                  <div className="py-10 text-center text-xs font-bold text-neutral-gray">
                    Cargando historial...
                  </div>
                ) : messages.length === 0 ? (
                  <div className="py-10 text-center text-xs font-medium text-neutral-gray">
                    No hay mensajes en esta conversación todavía.
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isMine = msg.sender_id === currentUserId;
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col max-w-[82%] ${isMine ? 'self-end items-end' : 'self-start items-start'}`}
                      >
                        <div
                          className={`px-3.5 py-2.5 rounded-2xl text-xs font-medium leading-relaxed whitespace-pre-wrap break-words ${
                            isMine
                              ? 'bg-primary text-surface rounded-br-sm'
                              : 'bg-white border border-secondary/15 text-primary rounded-bl-sm'
                          }`}
                        >
                          {msg.body}
                        </div>
                        <div className="flex items-center gap-2 mt-1 text-[10px] text-neutral-gray font-semibold">
                          <span>
                            {new Date(msg.created_at).toLocaleTimeString('es-PE', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          {isMine && msg.localStatus === 'sending' && <span>Enviando...</span>}
                          {isMine && msg.localStatus === 'failed' && (
                            <button
                              type="button"
                              onClick={() =>
                                sendMessageWithIdempotency(
                                  msg.conversation_id,
                                  msg.body,
                                  msg.client_message_id || undefined
                                )
                              }
                              className="inline-flex items-center gap-1 text-red-600 font-bold hover:underline cursor-pointer"
                            >
                              <RefreshCw className="w-3 h-3" /> Reintentar
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Barra de envío */}
              <form
                onSubmit={handleSendSubmit}
                className="p-3 border-t border-secondary/15 bg-white flex items-center gap-2"
              >
                {activeConv.is_blocked ? (
                  <div className="w-full py-2 px-3 rounded-xl bg-red-50 text-red-700 text-xs font-bold flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    Esta conversación está bloqueada. No se pueden enviar nuevos mensajes.
                  </div>
                ) : (
                  <>
                    <input
                      type="text"
                      aria-label="Escribir mensaje"
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      maxLength={2000}
                      placeholder="Escribe un mensaje..."
                      className="flex-1 bg-surface/60 border border-secondary/20 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-primary focus:outline-none focus:border-primary"
                    />
                    <button
                      type="submit"
                      disabled={!draft.trim()}
                      aria-label="Enviar mensaje"
                      className="px-4 py-2.5 bg-primary text-surface rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Enviar
                    </button>
                  </>
                )}
              </form>
            </>
          )}
        </section>
      </div>

      {/* Modal: Nueva solicitud desde Perfil */}
      {isNewModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Nueva solicitud de conversación"
          className="fixed inset-0 bg-black/45 backdrop-blur-sm z-50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-secondary/15 rounded-2xl p-6 w-full max-w-md shadow-xl flex flex-col gap-4 text-left">
            <div className="flex items-center justify-between border-b border-secondary/10 pb-3">
              <h3 className="text-sm font-black text-primary">Nueva Solicitud de Chat</h3>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={() => setIsNewModalOpen(false)}
                className="text-neutral-gray hover:text-primary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleStartProfileRequest} className="flex flex-col gap-3 text-xs">
              <div className="flex flex-col gap-1">
                <label htmlFor="chat-user-search" className="text-[11px] font-bold text-neutral-gray uppercase">
                  Buscar integrante UNSCH
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-neutral-gray absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="chat-user-search"
                    type="text"
                    value={userSearch}
                    onChange={(e) => {
                      setUserSearch(e.target.value);
                      setSelectedNewPeer(null);
                    }}
                    placeholder="Escribe al menos 2 letras del nombre..."
                    className="w-full border border-secondary/20 rounded-xl pl-9 pr-3 py-2 text-xs font-semibold text-primary"
                  />
                </div>
                {userResults.length > 0 && !selectedNewPeer && (
                  <div className="border border-secondary/15 rounded-xl max-h-40 overflow-y-auto divide-y divide-secondary/10 mt-1">
                    {userResults.map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => {
                          setSelectedNewPeer(u);
                          setUserSearch(u.full_name);
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-primary/5 flex flex-col cursor-pointer"
                      >
                        <span className="font-bold text-primary">{u.full_name}</span>
                        <span className="text-[10px] text-neutral-gray">{u.school_name || 'UNSCH'}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="chat-intro" className="text-[11px] font-bold text-neutral-gray uppercase">
                  Mensaje introductorio breve (opcional, máx. 300 caracteres)
                </label>
                <textarea
                  id="chat-intro"
                  rows={3}
                  maxLength={300}
                  value={introText}
                  onChange={(e) => setIntroText(e.target.value)}
                  placeholder="Preséntate brevemente. El destinatario deberá aceptar para habilitar el chat completo."
                  className="w-full border border-secondary/20 rounded-xl p-3 text-xs font-semibold text-primary resize-none"
                />
              </div>

              <Button type="submit" disabled={!selectedNewPeer || creatingConv} className="py-2.5 text-xs">
                {creatingConv ? 'Enviando solicitud...' : 'Enviar Solicitud'}
              </Button>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Reportar conversación */}
      {isReportOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Reportar conversación"
          className="fixed inset-0 bg-black/45 backdrop-blur-sm z-50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-secondary/15 rounded-2xl p-6 w-full max-w-md shadow-xl flex flex-col gap-4 text-left">
            <div className="flex items-center justify-between border-b border-secondary/10 pb-3">
              <h3 className="text-sm font-black text-primary">Reportar Conversación</h3>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={() => setIsReportOpen(false)}
                className="text-neutral-gray hover:text-primary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitReport} className="flex flex-col gap-3 text-xs">
              <div className="flex flex-col gap-1">
                <label htmlFor="chat-report-reason" className="text-[11px] font-bold text-neutral-gray uppercase">
                  Motivo
                </label>
                <select
                  id="chat-report-reason"
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  className="w-full border border-secondary/20 rounded-xl px-3 py-2 text-xs font-bold text-primary"
                >
                  <option value="harassment">Acoso o trato irrespetuoso</option>
                  <option value="spam">Spam o publicidad no deseada</option>
                  <option value="scam">Posible estafa</option>
                  <option value="inappropriate_content">Contenido inapropiado</option>
                  <option value="impersonation">Suplantación de identidad</option>
                  <option value="other">Otro motivo</option>
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="chat-report-details" className="text-[11px] font-bold text-neutral-gray uppercase">
                  Detalles (opcional)
                </label>
                <textarea
                  id="chat-report-details"
                  rows={3}
                  maxLength={1000}
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  className="w-full border border-secondary/20 rounded-xl p-3 text-xs font-semibold text-primary resize-none"
                />
              </div>
              <Button type="submit" disabled={submittingReport} className="py-2.5 text-xs">
                {submittingReport ? 'Enviando...' : 'Registrar Reporte'}
              </Button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ChatPage() {
  return (
    <Suspense
      fallback={
        <div className="bg-white border border-secondary/15 rounded-2xl p-10 text-center text-xs font-bold text-neutral-gray">
          Cargando mensajería...
        </div>
      }
    >
      <ChatPageInner />
    </Suspense>
  );
}
