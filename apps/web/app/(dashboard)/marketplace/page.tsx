'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  ShoppingBag,
  MessageCircle,
  X,
  MapPin,
  ShieldCheck,
  Plus,
  Search,
  Flag,
  Pencil,
  Trash2,
  Image as ImageIcon,
  ChevronLeft,
  ChevronRight,
  Loader2,
} from 'lucide-react';
import { api } from '../../lib/api';
import { Button } from '../../../components/ui/Button';
import { Alert } from '../../../components/ui/Alert';
import { optimizeImageBeforeUpload, OptimizedImageResult } from '../../lib/image-optimizer';
import { resolveMediaUrl, uploadMediaBlob } from '../../lib/media-upload';

interface MarketplacePhoto {
  id: string;
  mime_type: string;
  width: number | null;
  height: number | null;
  original_filename: string;
  url: string;
}

interface MarketplaceItem {
  id: string;
  seller_id: string;
  seller_name: string;
  seller_role: string;
  seller_school: string | null;
  title: string;
  description: string;
  category: string;
  condition: 'new' | 'like_new' | 'used';
  price_cents: number | null;
  currency: 'PEN' | 'USD';
  is_barter: boolean;
  delivery_location: string;
  delivery_pavilion_code: string | null;
  status: 'available' | 'reserved' | 'sold';
  photos: MarketplacePhoto[];
  created_at: string;
}

const CATEGORIES = [
  'Todos',
  'Libros / Copias',
  'Útiles de Escritorio',
  'Herramientas / Equipos',
  'Snacks / Comida',
  'Otros',
];

const CONDITION_LABELS: Record<string, string> = {
  new: 'Nuevo',
  like_new: 'Como nuevo',
  used: 'Usado',
};

const STATUS_LABELS: Record<string, { label: string; style: string }> = {
  available: { label: 'Disponible', style: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  reserved: { label: 'Reservado', style: 'bg-amber-50 text-amber-800 border-amber-200' },
  sold: { label: 'Vendido', style: 'bg-neutral-100 text-neutral-600 border-neutral-300' },
};

function formatPrice(item: MarketplaceItem): string {
  if (item.is_barter) return 'Intercambio / Trueque';
  const amount = ((item.price_cents ?? 0) / 100).toFixed(2);
  return `${item.currency === 'USD' ? 'US$' : 'S/.'} ${amount}`;
}

export default function MarketplacePage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [currentUserId, setCurrentUserId] = useState('');
  const [items, setItems] = useState<MarketplaceItem[]>([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 12, total: 0, has_more: false });
  const [selectedCategory, setSelectedCategory] = useState('Todos');
  const [selectedStatus, setSelectedStatus] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyMine, setOnlyMine] = useState(false);

  const [loading, setLoading] = useState(true);
  const [alertMessage, setAlertMessage] = useState<{ title: string; description: string; variant: 'info' | 'error' } | null>(null);

  // Detalle y reporte
  const [detailItem, setDetailItem] = useState<MarketplaceItem | null>(null);
  const [reportItem, setReportItem] = useState<MarketplaceItem | null>(null);
  const [reportReason, setReportReason] = useState('scam');
  const [reportDetails, setReportDetails] = useState('');

  // Modal crear/editar
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MarketplaceItem | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Libros / Copias');
  const [condition, setCondition] = useState<'new' | 'like_new' | 'used'>('like_new');
  const [isBarter, setIsBarter] = useState(false);
  const [priceText, setPriceText] = useState('');
  const [currency, setCurrency] = useState<'PEN' | 'USD'>('PEN');
  const [deliveryLocation, setDeliveryLocation] = useState('Pabellón W - Ciudad Universitaria');
  const [statusField, setStatusField] = useState<'available' | 'reserved' | 'sold'>('available');
  const [pendingPhotos, setPendingPhotos] = useState<Array<{ id: string; preview: string; opt: OptimizedImageResult }>>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('user');
        if (raw) setCurrentUserId(JSON.parse(raw)?.id || '');
      } catch {
        // ignorar
      }
    }
  }, []);

  const fetchItems = useCallback(
    async (pageNum: number = 1) => {
      setLoading(true);
      try {
        const params: Record<string, string | number> = { page: pageNum, limit: 12 };
        if (selectedCategory !== 'Todos') params.category = selectedCategory;
        if (selectedStatus) params.status = selectedStatus;
        if (searchQuery.trim()) params.q = searchQuery.trim();
        if (onlyMine) params.mine = 'true';

        const res = await api.get('/marketplace', { params });
        setItems(res.data?.data || []);
        setPagination(
          res.data?.pagination || { page: pageNum, limit: 12, total: 0, has_more: false }
        );
      } catch (err: any) {
        setAlertMessage({
          title: 'Error de carga',
          description: err.response?.data?.message || 'No se pudieron cargar los artículos del Marketplace.',
          variant: 'error',
        });
      } finally {
        setLoading(false);
      }
    },
    [selectedCategory, selectedStatus, searchQuery, onlyMine]
  );

  useEffect(() => {
    const t = setTimeout(() => fetchItems(1), 150);
    return () => clearTimeout(t);
  }, [fetchItems]);

  const openCreateModal = () => {
    setEditingItem(null);
    setTitle('');
    setDescription('');
    setCategory('Libros / Copias');
    setCondition('like_new');
    setIsBarter(false);
    setPriceText('');
    setCurrency('PEN');
    setDeliveryLocation('Pabellón W - Ciudad Universitaria');
    setStatusField('available');
    pendingPhotos.forEach((p) => URL.revokeObjectURL(p.preview));
    setPendingPhotos([]);
    setIsModalOpen(true);
  };

  const openEditModal = (item: MarketplaceItem) => {
    setEditingItem(item);
    setTitle(item.title);
    setDescription(item.description);
    setCategory(item.category);
    setCondition(item.condition);
    setIsBarter(item.is_barter);
    setPriceText(item.price_cents ? (item.price_cents / 100).toFixed(2) : '');
    setCurrency(item.currency);
    setDeliveryLocation(item.delivery_location);
    setStatusField(item.status);
    setPendingPhotos([]);
    setIsModalOpen(true);
  };

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    const slots = 4 - pendingPhotos.length;
    for (const file of files.slice(0, slots)) {
      try {
        const opt = await optimizeImageBeforeUpload(file);
        setPendingPhotos((prev) => [
          ...prev,
          { id: `${Date.now()}-${Math.random()}`, preview: URL.createObjectURL(opt.blob), opt },
        ]);
      } catch (err: any) {
        setAlertMessage({
          title: 'Imagen no válida',
          description: err?.message || 'No se pudo optimizar la fotografía.',
          variant: 'error',
        });
      }
    }
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    let priceCents: number | null = null;
    if (!isBarter) {
      const parsed = Number(priceText);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setAlertMessage({
          title: 'Precio inválido',
          description: 'Ingresa un precio mayor a 0 o activa la modalidad de intercambio.',
          variant: 'error',
        });
        return;
      }
      priceCents = Math.round(parsed * 100);
    }

    setSaving(true);
    setAlertMessage(null);
    try {
      if (editingItem) {
        await api.patch(`/marketplace/${editingItem.id}`, {
          title: title.trim(),
          description: description.trim(),
          category,
          condition,
          is_barter: isBarter,
          price_cents: isBarter ? null : priceCents,
          currency,
          delivery_location: deliveryLocation.trim(),
          status: statusField,
        });
        setAlertMessage({
          title: 'Artículo actualizado',
          description: 'Los cambios se guardaron correctamente.',
          variant: 'info',
        });
      } else {
        const mediaIds: string[] = [];
        for (const photo of pendingPhotos) {
          const uploaded = await uploadMediaBlob({
            blob: photo.opt.blob,
            filename: photo.opt.filename,
            purpose: 'marketplace_image',
          });
          mediaIds.push(uploaded.id);
        }

        await api.post('/marketplace', {
          title: title.trim(),
          description: description.trim(),
          category,
          condition,
          is_barter: isBarter,
          price_cents: isBarter ? null : priceCents,
          currency,
          delivery_location: deliveryLocation.trim(),
          media_ids: mediaIds,
        });
        setAlertMessage({
          title: 'Artículo publicado',
          description: 'Tu publicación ya es visible para toda la comunidad UNSCH.',
          variant: 'info',
        });
      }

      pendingPhotos.forEach((p) => URL.revokeObjectURL(p.preview));
      setPendingPhotos([]);
      setIsModalOpen(false);
      await fetchItems(1);
    } catch (err: any) {
      setAlertMessage({
        title: 'Error al guardar',
        description: err.response?.data?.message || 'No se pudo guardar el artículo.',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStatus = async (item: MarketplaceItem, nextStatus: 'available' | 'reserved' | 'sold') => {
    try {
      await api.patch(`/marketplace/${item.id}`, { status: nextStatus });
      setAlertMessage({
        title: 'Estado actualizado',
        description: `El artículo "${item.title}" ahora figura como ${STATUS_LABELS[nextStatus].label}.`,
        variant: 'info',
      });
      await fetchItems(pagination.page);
    } catch (err: any) {
      setAlertMessage({
        title: 'Error',
        description: err.response?.data?.message || 'No se pudo actualizar el estado.',
        variant: 'error',
      });
    }
  };

  const handleDeleteItem = async (item: MarketplaceItem) => {
    if (!window.confirm(`¿Eliminar "${item.title}" del Marketplace?`)) return;
    try {
      await api.delete(`/marketplace/${item.id}`);
      setDetailItem(null);
      setAlertMessage({
        title: 'Artículo eliminado',
        description: 'La publicación fue retirada del catálogo.',
        variant: 'info',
      });
      await fetchItems(pagination.page);
    } catch (err: any) {
      setAlertMessage({
        title: 'Error',
        description: err.response?.data?.message || 'No se pudo eliminar el artículo.',
        variant: 'error',
      });
    }
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportItem) return;
    try {
      await api.post(`/marketplace/${reportItem.id}/report`, {
        reason: reportReason,
        details: reportDetails.trim() || undefined,
      });
      setReportItem(null);
      setReportDetails('');
      setAlertMessage({
        title: 'Reporte enviado',
        description: 'Gracias por reportar esta publicación.',
        variant: 'info',
      });
    } catch (err: any) {
      setAlertMessage({
        title: 'Error',
        description: err.response?.data?.message || 'No se pudo registrar el reporte.',
        variant: 'error',
      });
    }
  };

  return (
    <div className="flex flex-col gap-6 text-left max-w-6xl mx-auto">
      {/* Cabecera */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-secondary/15 pb-4">
        <div>
          <h1 className="text-xl font-black text-primary flex items-center gap-2 tracking-tight">
            <ShoppingBag className="w-6 h-6 text-primary" />
            Marketplace Sancristobalino
          </h1>
          <p className="text-xs text-neutral-gray font-medium">
            Publica, vende o intercambia libros, útiles y equipos dentro del campus. Sin pasarela de pagos; la coordinación es directa por chat.
          </p>
        </div>

        <Button
          type="button"
          onClick={openCreateModal}
          className="w-full sm:w-auto py-2.5 px-4 text-xs flex items-center justify-center gap-1.5 shrink-0"
        >
          <Plus className="w-4 h-4" />
          Publicar Artículo
        </Button>
      </div>

      {alertMessage && (
        <Alert
          title={alertMessage.title}
          description={alertMessage.description}
          variant={alertMessage.variant}
        />
      )}

      {/* Aviso de punto seguro */}
      <div className="p-3.5 bg-tertiary/5 border border-tertiary/15 rounded-2xl flex gap-3">
        <ShieldCheck className="w-5 h-5 text-tertiary flex-shrink-0 mt-0.5" />
        <p className="text-xs text-tertiary font-semibold leading-relaxed">
          Indica siempre un punto público de entrega en el campus (ej. Pabellón W, Biblioteca Central) y evita publicar domicilios particulares.
        </p>
      </div>

      {/* Filtros y búsqueda */}
      <div className="bg-white border border-secondary/15 rounded-2xl p-4 flex flex-col gap-3 shadow-sm">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-neutral-gray absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Buscar artículos"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por título, descripción o punto de entrega..."
              className="w-full bg-surface/50 border border-secondary/15 rounded-xl pl-9 pr-3 py-2 text-xs font-semibold text-primary"
            />
          </div>

          <select
            aria-label="Filtrar por estado"
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            className="bg-surface/50 border border-secondary/15 rounded-xl px-3 py-2 text-xs font-bold text-primary"
          >
            <option value="">Todos los estados</option>
            <option value="available">Disponible</option>
            <option value="reserved">Reservado</option>
            <option value="sold">Vendido</option>
          </select>

          <label className="inline-flex items-center gap-2 text-xs font-bold text-primary px-2 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyMine}
              onChange={(e) => setOnlyMine(e.target.checked)}
              className="accent-primary"
            />
            Solo mis publicaciones
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-primary text-surface border-primary'
                  : 'bg-white text-neutral-gray border-secondary/20 hover:text-primary'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Rejilla de artículos */}
      {loading ? (
        <div className="bg-white border border-secondary/15 rounded-2xl p-12 text-center text-xs font-bold text-neutral-gray">
          Cargando publicaciones del Marketplace...
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white border border-secondary/15 rounded-2xl p-12 text-center flex flex-col items-center gap-2">
          <ShoppingBag className="w-10 h-10 text-secondary/40" />
          <h3 className="text-sm font-black text-primary">No hay artículos que coincidan</h3>
          <p className="text-xs text-neutral-gray">
            Prueba con otros filtros o sé el primero en publicar un artículo real.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {items.map((item) => {
            const isOwner = currentUserId === item.seller_id;
            const st = STATUS_LABELS[item.status] || STATUS_LABELS.available;
            const cover = item.photos[0];
            return (
              <div
                key={item.id}
                className="bg-white border border-secondary/15 rounded-2xl overflow-hidden shadow-sm flex flex-col justify-between"
              >
                <div>
                  <button
                    type="button"
                    onClick={() => setDetailItem(item)}
                    className="w-full h-44 bg-surface relative block overflow-hidden cursor-pointer"
                  >
                    {cover ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={resolveMediaUrl(cover.url)}
                        alt={item.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-secondary/50 gap-1">
                        <ShoppingBag className="w-8 h-8" />
                        <span className="text-[10px] font-bold">{item.category}</span>
                      </div>
                    )}
                    <span className={`absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md border text-[10px] font-bold ${st.style}`}>
                      {st.label}
                    </span>
                    <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md bg-white/90 text-primary text-[10px] font-bold border border-secondary/15">
                      {CONDITION_LABELS[item.condition] || item.condition}
                    </span>
                  </button>

                  <div className="p-4 flex flex-col gap-1.5">
                    <h3 className="text-sm font-extrabold text-primary line-clamp-1">{item.title}</h3>
                    <p className="text-xs text-neutral-gray line-clamp-2">{item.description}</p>
                    <span className="text-sm font-black text-primary mt-1">{formatPrice(item)}</span>
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-secondary mt-1">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{item.delivery_location}</span>
                    </div>
                  </div>
                </div>

                <div className="px-4 pb-4 pt-2 border-t border-secondary/10 flex flex-col gap-2">
                  <div className="flex items-center justify-between text-[11px] text-neutral-gray font-semibold">
                    <span className="truncate">{item.seller_name}</span>
                    <span>{item.seller_school || 'UNSCH'}</span>
                  </div>

                  {isOwner ? (
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-surface border border-secondary/20 text-[11px] font-bold text-primary cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" /> Editar
                      </button>
                      {item.status !== 'sold' && (
                        <button
                          type="button"
                          onClick={() => handleQuickStatus(item, item.status === 'available' ? 'reserved' : 'sold')}
                          className="px-2.5 py-1.5 rounded-lg bg-primary/10 text-primary text-[11px] font-bold cursor-pointer"
                        >
                          {item.status === 'available' ? 'Marcar reservado' : 'Marcar vendido'}
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label="Eliminar artículo"
                        onClick={() => handleDeleteItem(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-50 text-red-700 border border-red-200 text-[11px] font-bold cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          router.push(
                            `/chat?peer=${encodeURIComponent(item.seller_id)}&origin=marketplace&ref=${encodeURIComponent(item.id)}`
                          )
                        }
                        className="flex-1 py-2 px-3 bg-primary text-surface rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        Contactar por Chat
                      </button>
                      <button
                        type="button"
                        aria-label="Reportar artículo"
                        onClick={() => setReportItem(item)}
                        className="p-2 rounded-xl border border-secondary/20 text-neutral-gray hover:text-red-600 cursor-pointer"
                      >
                        <Flag className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Paginación */}
      <div className="flex items-center justify-between bg-white border border-secondary/15 rounded-xl px-4 py-2.5 text-xs font-bold text-neutral-gray">
        <span>
          Página {pagination.page} · {pagination.total} artículo(s)
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={pagination.page <= 1 || loading}
            onClick={() => fetchItems(pagination.page - 1)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-secondary/20 text-primary disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" /> Anterior
          </button>
          <button
            type="button"
            disabled={!pagination.has_more || loading}
            onClick={() => fetchItems(pagination.page + 1)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-secondary/20 text-primary disabled:opacity-40 cursor-pointer"
          >
            Siguiente <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Modal Detalle */}
      {detailItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={detailItem.title}
          className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl p-6 max-w-xl w-full max-h-[90vh] overflow-y-auto flex flex-col gap-4">
            <div className="flex justify-between items-start gap-2 border-b border-secondary/10 pb-3">
              <div>
                <h2 className="text-base font-black text-primary">{detailItem.title}</h2>
                <span className="text-xs font-bold text-secondary">{detailItem.category}</span>
              </div>
              <button type="button" aria-label="Cerrar detalle" onClick={() => setDetailItem(null)} className="text-neutral-gray hover:text-primary cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            {detailItem.photos.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {detailItem.photos.map((p) => (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    key={p.id}
                    src={resolveMediaUrl(p.url)}
                    alt={p.original_filename}
                    className="w-full h-44 object-cover rounded-xl border border-secondary/15"
                  />
                ))}
              </div>
            )}

            <p className="text-xs text-primary/90 whitespace-pre-wrap leading-relaxed">{detailItem.description}</p>

            <div className="grid grid-cols-2 gap-3 bg-surface p-3.5 rounded-xl text-xs">
              <div>
                <span className="text-[10px] text-neutral-gray font-bold uppercase block">Modalidad / Precio</span>
                <strong className="text-primary">{formatPrice(detailItem)}</strong>
              </div>
              <div>
                <span className="text-[10px] text-neutral-gray font-bold uppercase block">Estado</span>
                <strong className="text-primary">{STATUS_LABELS[detailItem.status]?.label}</strong>
              </div>
              <div>
                <span className="text-[10px] text-neutral-gray font-bold uppercase block">Conservación</span>
                <strong className="text-primary">{CONDITION_LABELS[detailItem.condition]}</strong>
              </div>
              <div>
                <span className="text-[10px] text-neutral-gray font-bold uppercase block">Entrega</span>
                <strong className="text-primary">{detailItem.delivery_location}</strong>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Crear / Editar */}
      {isModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingItem ? 'Editar artículo' : 'Publicar artículo'}
          className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl p-6 max-w-lg w-full max-h-[90vh] overflow-y-auto flex flex-col gap-4">
            <div className="flex justify-between items-center border-b border-secondary/10 pb-3">
              <h3 className="text-sm font-black text-primary">
                {editingItem ? 'Editar Artículo' : 'Publicar en el Marketplace'}
              </h3>
              <button type="button" aria-label="Cerrar formulario" onClick={() => setIsModalOpen(false)} className="text-neutral-gray hover:text-primary cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveItem} className="flex flex-col gap-3 text-xs">
              <div className="flex flex-col gap-1">
                <label htmlFor="mp-title" className="text-[11px] font-bold text-neutral-gray uppercase">Título</label>
                <input
                  id="mp-title"
                  type="text"
                  required
                  minLength={3}
                  maxLength={180}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="border border-secondary/20 rounded-xl px-3 py-2 font-semibold text-primary"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="mp-desc" className="text-[11px] font-bold text-neutral-gray uppercase">Descripción</label>
                <textarea
                  id="mp-desc"
                  required
                  minLength={10}
                  maxLength={2000}
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="border border-secondary/20 rounded-xl px-3 py-2 font-semibold text-primary resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label htmlFor="mp-cat" className="text-[11px] font-bold text-neutral-gray uppercase">Categoría</label>
                  <select
                    id="mp-cat"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="border border-secondary/20 rounded-xl px-3 py-2 font-bold text-primary"
                  >
                    {CATEGORIES.filter((c) => c !== 'Todos').map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="mp-cond" className="text-[11px] font-bold text-neutral-gray uppercase">Conservación</label>
                  <select
                    id="mp-cond"
                    value={condition}
                    onChange={(e) => setCondition(e.target.value as any)}
                    className="border border-secondary/20 rounded-xl px-3 py-2 font-bold text-primary"
                  >
                    <option value="new">Nuevo</option>
                    <option value="like_new">Como nuevo</option>
                    <option value="used">Usado</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div className="flex flex-col gap-1">
                  <label htmlFor="mp-curr" className="text-[11px] font-bold text-neutral-gray uppercase">Moneda</label>
                  <select
                    id="mp-curr"
                    disabled={isBarter}
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as 'PEN' | 'USD')}
                    className="border border-secondary/20 rounded-xl px-3 py-2 font-bold text-primary disabled:opacity-50"
                  >
                    <option value="PEN">PEN (S/.)</option>
                    <option value="USD">USD (US$)</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="mp-price" className="text-[11px] font-bold text-neutral-gray uppercase">Precio</label>
                  <input
                    id="mp-price"
                    type="number"
                    step="0.01"
                    min="0.10"
                    disabled={isBarter}
                    value={priceText}
                    onChange={(e) => setPriceText(e.target.value)}
                    placeholder="25.00"
                    className="border border-secondary/20 rounded-xl px-3 py-2 font-semibold text-primary disabled:opacity-50"
                  />
                </div>

                <label className="inline-flex items-center gap-2 font-bold text-primary py-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isBarter}
                    onChange={(e) => setIsBarter(e.target.checked)}
                    className="accent-primary"
                  />
                  Intercambio / Trueque
                </label>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="mp-loc" className="text-[11px] font-bold text-neutral-gray uppercase">
                  Punto de entrega (sin domicilio privado)
                </label>
                <input
                  id="mp-loc"
                  type="text"
                  required
                  minLength={3}
                  maxLength={140}
                  value={deliveryLocation}
                  onChange={(e) => setDeliveryLocation(e.target.value)}
                  placeholder="Ej. Puerta del Pabellón W o Biblioteca Central"
                  className="border border-secondary/20 rounded-xl px-3 py-2 font-semibold text-primary"
                />
              </div>

              {editingItem && (
                <div className="flex flex-col gap-1">
                  <label htmlFor="mp-status" className="text-[11px] font-bold text-neutral-gray uppercase">Estado del artículo</label>
                  <select
                    id="mp-status"
                    value={statusField}
                    onChange={(e) => setStatusField(e.target.value as any)}
                    className="border border-secondary/20 rounded-xl px-3 py-2 font-bold text-primary"
                  >
                    <option value="available">Disponible</option>
                    <option value="reserved">Reservado</option>
                    <option value="sold">Vendido</option>
                  </select>
                </div>
              )}

              {!editingItem && (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-neutral-gray uppercase">
                      Fotografías ({pendingPhotos.length}/4)
                    </span>
                    <button
                      type="button"
                      disabled={pendingPhotos.length >= 4}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface border border-secondary/20 text-primary font-bold cursor-pointer disabled:opacity-40"
                    >
                      <ImageIcon className="w-3.5 h-3.5" /> Agregar fotos
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={handlePhotoSelect}
                    />
                  </div>
                  {pendingPhotos.length > 0 && (
                    <div className="grid grid-cols-4 gap-2">
                      {pendingPhotos.map((p) => (
                        <div key={p.id} className="relative rounded-lg overflow-hidden border border-secondary/20">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={p.preview} alt="Vista previa" className="w-full h-16 object-cover" />
                          <button
                            type="button"
                            aria-label="Quitar fotografía"
                            onClick={() => {
                              URL.revokeObjectURL(p.preview);
                              setPendingPhotos((prev) => prev.filter((x) => x.id !== p.id));
                            }}
                            className="absolute top-1 right-1 bg-black/60 text-white rounded-full p-0.5 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <Button type="submit" disabled={saving} className="mt-2 py-2.5 text-xs flex items-center justify-center gap-1.5">
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                {saving ? 'Guardando...' : editingItem ? 'Guardar Cambios' : 'Publicar Artículo'}
              </Button>
            </form>
          </div>
        </div>
      )}

      {/* Modal Reportar */}
      {reportItem && (
        <div role="dialog" aria-modal="true" aria-label="Reportar publicación" className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full flex flex-col gap-3">
            <div className="flex justify-between items-center border-b border-secondary/10 pb-2">
              <h3 className="text-sm font-black text-primary">Reportar Publicación</h3>
              <button type="button" aria-label="Cerrar reporte" onClick={() => setReportItem(null)} className="cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleReportSubmit} className="flex flex-col gap-3 text-xs">
              <select
                aria-label="Motivo del reporte"
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="border border-secondary/20 rounded-xl px-3 py-2 font-bold text-primary"
              >
                <option value="scam">Posible estafa o precio engañoso</option>
                <option value="inappropriate_content">Artículo prohibido o inapropiado</option>
                <option value="spam">Spam o publicación duplicada</option>
                <option value="other">Otro motivo</option>
              </select>
              <textarea
                aria-label="Detalles adicionales del reporte"
                rows={3}
                maxLength={1000}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                placeholder="Detalles adicionales (opcional)..."
                className="border border-secondary/20 rounded-xl p-2.5 text-primary resize-none"
              />
              <Button type="submit" className="py-2 text-xs">Enviar Reporte</Button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
