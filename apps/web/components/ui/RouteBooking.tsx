'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  X,
  MapPin,
  Clock,
  Users,
  Coins,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  MessageCircle,
  Loader2,
} from 'lucide-react';
import { Button } from './Button';
import { api } from '../../app/lib/api';

export interface CarpoolingRouteData {
  route_id: string;
  driver_id?: string;
  origin_district: string;
  destination: string;
  departure_time: string;
  available_seats: number;
  total_seats?: number;
  price_soles: number;
  driver_alias: string;
  status?: 'active' | 'completed' | 'cancelled';
  notes?: string | null;
}

interface RouteBookingProps {
  isOpen: boolean;
  onClose: () => void;
  route: CarpoolingRouteData | null;
  currentUserId?: string;
  onBookingComplete?: () => void;
}

export function RouteBooking({
  isOpen,
  onClose,
  route,
  currentUserId,
  onBookingComplete,
}: RouteBookingProps) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [myStatus, setMyStatus] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [driverId, setDriverId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !route) return;
    setErrorMsg(null);
    setMyStatus(null);
    setDriverId(route.driver_id || null);

    (async () => {
      try {
        const res = await api.get(`/carpooling/${route.route_id}`);
        const detail = res.data?.data;
        if (detail?.driver_id) setDriverId(detail.driver_id);
        if (detail?.my_request?.status) setMyStatus(detail.my_request.status);
      } catch {
        // mantener datos base
      }
    })();
  }, [isOpen, route]);

  if (!isOpen || !route) return null;

  const isOwnTrip = Boolean(currentUserId && driverId && currentUserId === driverId);

  const handleRequestSeat = async () => {
    if (submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await api.post(`/carpooling/${route.route_id}/request`);
      setMyStatus(res.data?.data?.status || 'SEAT_REQUESTED');
      onBookingComplete?.();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.message || 'No se pudo registrar tu solicitud de asiento.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelBooking = async () => {
    if (submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await api.patch(`/carpooling/${route.route_id}/cancel-booking`);
      setMyStatus('SEAT_CANCELLED');
      onBookingComplete?.();
    } catch (err: any) {
      setErrorMsg(err.response?.data?.message || 'No se pudo cancelar la reserva.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Detalle del viaje compartido"
      className="fixed inset-0 z-50 overflow-hidden"
    >
      <div className="absolute inset-0 bg-black/45 backdrop-blur-sm" onClick={onClose} />

      <div className="absolute inset-y-0 right-0 max-w-full flex pl-6">
        <div className="w-screen max-w-md bg-white shadow-xl flex flex-col justify-between text-left">
          {/* Header */}
          <div className="px-6 py-4 border-b border-secondary/15 flex items-center justify-between">
            <h2 className="text-sm font-black text-primary flex items-center gap-1.5">
              <ShieldCheck className="w-5 h-5 text-primary" />
              Detalle de Viaje · Ley N° 29733
            </h2>
            <button
              type="button"
              aria-label="Cerrar panel"
              onClick={onClose}
              className="text-neutral-gray hover:text-primary cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-5">
            {errorMsg && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700">
                {errorMsg}
              </div>
            )}

            <div className="bg-surface/55 border border-secondary/15 rounded-2xl p-4 flex flex-col gap-3">
              <span className="text-[10px] font-black text-primary uppercase tracking-wider border-b border-secondary/10 pb-1">
                Información del Trayecto
              </span>

              <div className="flex flex-col gap-2.5 text-xs text-neutral-gray font-semibold">
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-secondary shrink-0" />
                  <span>
                    Origen: <strong className="text-primary">{route.origin_district}</strong>
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-primary shrink-0" />
                  <span>
                    Destino: <strong className="text-primary">{route.destination}</strong>
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-secondary shrink-0" />
                  <span>
                    Salida:{' '}
                    <strong className="text-primary">
                      {new Date(route.departure_time).toLocaleString('es-PE')}
                    </strong>
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-secondary shrink-0" />
                  <span>
                    Asientos disponibles:{' '}
                    <strong className="text-primary">{route.available_seats}</strong>
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Coins className="w-4 h-4 text-secondary shrink-0" />
                  <span>
                    Aporte sugerido:{' '}
                    <strong className="text-primary">
                      {Number(route.price_soles) > 0
                        ? `S/. ${Number(route.price_soles).toFixed(2)}`
                        : 'Sin aporte (Gratis)'}
                    </strong>
                  </span>
                </div>
                {route.notes && (
                  <p className="text-xs text-primary/90 bg-white border border-secondary/10 rounded-xl p-2.5 mt-1">
                    {route.notes}
                  </p>
                )}
              </div>
            </div>

            <div className="p-4 bg-tertiary/5 border border-tertiary/15 rounded-2xl flex gap-3">
              <AlertCircle className="w-5 h-5 text-tertiary flex-shrink-0 mt-0.5" />
              <p className="text-[11px] text-tertiary leading-relaxed font-semibold">
                Los viajes son coordinados entre miembros con correo institucional <strong>@unsch.edu.pe</strong> (alias: <strong>{route.driver_alias}</strong>). El chat del viaje se habilita solo entre el conductor y los pasajeros con solicitud activa o confirmada.
              </p>
            </div>

            {isOwnTrip ? (
              <div className="p-4 bg-surface border border-secondary/15 rounded-2xl text-xs font-bold text-primary">
                Este viaje fue publicado por ti. Gestiona las solicitudes entrantes en la pestaña «Mis Viajes».
              </div>
            ) : myStatus === 'SEAT_REQUESTED' || myStatus === 'SEAT_CONFIRMED' ? (
              <div className="flex flex-col gap-3 border border-emerald-200 rounded-2xl p-4 bg-emerald-50/40">
                <div className="flex gap-2">
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-xs font-black text-emerald-900">
                      {myStatus === 'SEAT_CONFIRMED'
                        ? 'Asiento confirmado'
                        : 'Solicitud enviada (pendiente del conductor)'}
                    </h4>
                    <p className="text-[11px] text-emerald-800 mt-0.5">
                      {myStatus === 'SEAT_CONFIRMED'
                        ? 'Tu cupo está reservado en PostgreSQL. Coordina el punto de encuentro en el chat del viaje.'
                        : 'El conductor puede aceptar o rechazar tu solicitud desde su cuenta.'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {driverId && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        router.push(
                          `/chat?peer=${encodeURIComponent(driverId)}&origin=carpooling&ref=${encodeURIComponent(route.route_id)}`
                        );
                      }}
                      className="flex-1 py-2 px-3 bg-primary text-surface rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      Chat del Viaje
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleCancelBooking}
                    className="py-2 px-3 bg-white border border-red-200 text-red-700 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    Cancelar Reserva
                  </button>
                </div>
              </div>
            ) : (
              <Button
                type="button"
                disabled={submitting || route.available_seats <= 0}
                onClick={handleRequestSeat}
                className="py-3 text-xs flex items-center justify-center gap-1.5"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {submitting ? 'Enviando solicitud...' : 'Solicitar Asiento'}
              </Button>
            )}
          </div>

          <div className="px-6 py-3.5 bg-surface border-t border-secondary/15">
            <span className="text-[10px] font-semibold text-neutral-gray leading-relaxed block">
              SOCIAL-UNSCH no procesa pagos ni verifica licencias de conducir; coordina siempre en puntos públicos y verifica los datos del viaje.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
