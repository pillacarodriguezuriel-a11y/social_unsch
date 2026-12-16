'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  Car,
  MapPin,
  Clock,
  Users,
  Search,
  Compass,
  Navigation,
  Plus,
  X,
  Check,
  XCircle,
  MessageCircle,
  Loader2,
  CheckCircle2,
  Ban,
} from 'lucide-react';
import { RouteBooking, CarpoolingRouteData } from './RouteBooking';
import { Button } from './Button';
import { Alert } from './Alert';
import { api } from '../../app/lib/api';

const DISTRICTS = [
  'Todos',
  'Ayacucho',
  'San Juan Bautista',
  'Carmen Alto',
  'Jesús Nazareno',
  'Andrés Avelino Cáceres',
];

interface DriverTrip extends CarpoolingRouteData {
  requests: Array<{
    id: string;
    passenger_id: string;
    passenger_name: string;
    school_name: string | null;
    academic_cycle: number | null;
    status: string;
  }>;
}

interface PassengerBooking {
  request_id: string;
  route_id: string;
  request_status: string;
  driver_id: string;
  origin_district: string;
  destination: string;
  departure_time: string;
  available_seats: number;
  price_soles: number;
  driver_alias: string;
  route_status: string;
}

const REQUEST_STATUS_LABELS: Record<string, string> = {
  SEAT_REQUESTED: 'Pendiente',
  SEAT_CONFIRMED: 'Confirmado',
  SEAT_REJECTED: 'Rechazado',
  SEAT_CANCELLED: 'Cancelado',
};

function toIsoWithLocalOffset(localDateTimeValue: string): string {
  const date = new Date(localDateTimeValue);
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const absMin = Math.abs(offsetMin);
  const hh = String(Math.floor(absMin / 60)).padStart(2, '0');
  const mm = String(absMin % 60).padStart(2, '0');
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:00${sign}${hh}:${mm}`;
}

export function CarpoolingDashboard() {
  const router = useRouter();
  const [currentUserId, setCurrentUserId] = useState('');
  const [activeTab, setActiveTab] = useState<'browse' | 'driver' | 'bookings'>('browse');

  const [routes, setRoutes] = useState<CarpoolingRouteData[]>([]);
  const [driverTrips, setDriverTrips] = useState<DriverTrip[]>([]);
  const [bookings, setBookings] = useState<PassengerBooking[]>([]);

  const [selectedOrigin, setSelectedOrigin] = useState('Todos');
  const [searchDestination, setSearchDestination] = useState('');
  const [selectedRoute, setSelectedRoute] = useState<CarpoolingRouteData | null>(null);

  const [loading, setLoading] = useState(true);
  const [alertMsg, setAlertMsg] = useState<{ title: string; description: string; variant: 'info' | 'error' } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Modal publicar viaje
  const [isPublishOpen, setIsPublishOpen] = useState(false);
  const [originDistrict, setOriginDistrict] = useState('San Juan Bautista');
  const [destination, setDestination] = useState('Pabellón W - Ciudad Universitaria');
  const [departureLocal, setDepartureLocal] = useState('');
  const [seats, setSeats] = useState(3);
  const [priceSoles, setPriceSoles] = useState('1.50');
  const [driverAlias, setDriverAlias] = useState('');
  const [notes, setNotes] = useState('');
  const [publishing, setPublishing] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('user');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.id) setCurrentUserId(parsed.id);
          if (parsed?.full_name) setDriverAlias(parsed.full_name.split(' ')[0]);
        }
      } catch {
        // ignorar
      }
    }
  }, []);

  const loadRoutes = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string> = {};
      if (selectedOrigin !== 'Todos') params.origin_district = selectedOrigin;
      if (searchDestination.trim()) params.destination = searchDestination.trim();
      const res = await api.get('/carpooling', { params });
      setRoutes(
        (res.data?.data || []).map((r: any) => ({
          ...r,
          price_soles: Number(r.price_soles ?? 0),
        }))
      );
    } catch (err: any) {
      setAlertMsg({
        title: 'Error de carga',
        description: err.response?.data?.message || 'No se pudieron cargar las rutas disponibles.',
        variant: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [selectedOrigin, searchDestination]);

  const loadMyData = useCallback(async () => {
    try {
      const [tripsRes, bookingsRes] = await Promise.all([
        api.get('/carpooling/my/trips'),
        api.get('/carpooling/my/bookings'),
      ]);
      setDriverTrips(tripsRes.data?.data || []);
      setBookings(bookingsRes.data?.data || []);
    } catch {
      // silencioso
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => loadRoutes(), 150);
    return () => clearTimeout(t);
  }, [loadRoutes]);

  useEffect(() => {
    loadMyData();
  }, [loadMyData]);

  const handlePublishTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (publishing || !departureLocal) return;
    setPublishing(true);
    setAlertMsg(null);
    try {
      await api.post('/carpooling', {
        origin_district: originDistrict,
        destination: destination.trim(),
        departure_time: toIsoWithLocalOffset(departureLocal),
        available_seats: Number(seats),
        price_soles: Number(priceSoles) || 0,
        driver_alias: driverAlias.trim(),
        notes: notes.trim() || undefined,
      });
      setIsPublishOpen(false);
      setNotes('');
      setAlertMsg({
        title: 'Viaje publicado',
        description: 'Tu ruta compartida ya es visible para otros miembros de la UNSCH.',
        variant: 'info',
      });
      await Promise.all([loadRoutes(), loadMyData()]);
    } catch (err: any) {
      setAlertMsg({
        title: 'Error al publicar',
        description: err.response?.data?.message || 'No se pudo publicar el viaje.',
        variant: 'error',
      });
    } finally {
      setPublishing(false);
    }
  };

  const handleDriverDecision = async (routeId: string, passengerId: string, decision: 'confirm' | 'reject') => {
    const key = `${routeId}:${passengerId}:${decision}`;
    setBusyAction(key);
    setAlertMsg(null);
    try {
      await api.patch(`/carpooling/${routeId}/${decision}`, { passenger_id: passengerId });
      setAlertMsg({
        title: decision === 'confirm' ? 'Asiento confirmado' : 'Solicitud rechazada',
        description:
          decision === 'confirm'
            ? 'El asiento fue descontado de manera transaccional.'
            : 'Se notificó el estado de la solicitud.',
        variant: 'info',
      });
      await Promise.all([loadRoutes(), loadMyData()]);
    } catch (err: any) {
      setAlertMsg({
        title: 'No se pudo completar',
        description: err.response?.data?.message || 'Error al procesar la solicitud.',
        variant: 'error',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleTripAction = async (routeId: string, action: 'cancel' | 'complete') => {
    setBusyAction(`${routeId}:${action}`);
    setAlertMsg(null);
    try {
      await api.patch(`/carpooling/${routeId}/${action}`);
      setAlertMsg({
        title: action === 'complete' ? 'Viaje completado' : 'Viaje cancelado',
        description:
          action === 'complete'
            ? 'El viaje quedó registrado como completado.'
            : 'El viaje y sus reservas activas fueron cancelados.',
        variant: 'info',
      });
      await Promise.all([loadRoutes(), loadMyData()]);
    } catch (err: any) {
      setAlertMsg({
        title: 'Error',
        description: err.response?.data?.message || 'No se pudo cambiar el estado del viaje.',
        variant: 'error',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCancelBooking = async (routeId: string) => {
    setBusyAction(`cancel-booking:${routeId}`);
    setAlertMsg(null);
    try {
      await api.patch(`/carpooling/${routeId}/cancel-booking`);
      setAlertMsg({
        title: 'Reserva cancelada',
        description: 'Tu solicitud fue cancelada y, si estaba confirmada, el asiento volvió a estar disponible.',
        variant: 'info',
      });
      await Promise.all([loadRoutes(), loadMyData()]);
    } catch (err: any) {
      setAlertMsg({
        title: 'Error',
        description: err.response?.data?.message || 'No se pudo cancelar la reserva.',
        variant: 'error',
      });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="flex flex-col gap-6 text-left max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-secondary/15 pb-4">
        <div>
          <h1 className="text-xl font-black text-primary flex items-center gap-2 tracking-tight">
            <Car className="w-6 h-6 text-primary" />
            Ruta Sancristobalina
          </h1>
          <p className="text-xs text-neutral-gray font-medium">
            Publica viajes compartidos, gestiona solicitudes de asientos sin sobreventa y coordina por chat privado.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 bg-white border border-secondary/15 p-1 rounded-xl">
            {[
              { id: 'browse', label: 'Explorar' },
              { id: 'driver', label: `Mis Viajes (${driverTrips.length})` },
              { id: 'bookings', label: `Mis Reservas (${bookings.length})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id as any)}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold cursor-pointer ${
                  activeTab === t.id ? 'bg-primary text-surface' : 'text-neutral-gray hover:text-primary'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <Button
            type="button"
            onClick={() => setIsPublishOpen(true)}
            className="w-auto py-2 px-3.5 text-xs flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Publicar Viaje
          </Button>
        </div>
      </div>

      {alertMsg && (
        <Alert title={alertMsg.title} description={alertMsg.description} variant={alertMsg.variant} />
      )}

      {/* TAB 1: EXPLORAR RUTAS */}
      {activeTab === 'browse' && (
        <>
          <div className="bg-white border border-secondary/15 rounded-2xl p-5 shadow-sm grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="cp-origin" className="text-[10px] font-bold text-neutral-gray uppercase">
                Distrito de Origen
              </label>
              <select
                id="cp-origin"
                value={selectedOrigin}
                onChange={(e) => setSelectedOrigin(e.target.value)}
                className="w-full bg-surface border border-secondary/15 rounded-xl px-3 py-2.5 text-xs font-bold text-primary"
              >
                {DISTRICTS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="cp-dest" className="text-[10px] font-bold text-neutral-gray uppercase">
                Destino en el Campus o Ciudad
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-neutral-gray absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="cp-dest"
                  type="text"
                  placeholder="Ej. Pabellón W, Biblioteca..."
                  value={searchDestination}
                  onChange={(e) => setSearchDestination(e.target.value)}
                  className="w-full bg-surface border border-secondary/15 rounded-xl pl-9 pr-3 py-2.5 text-xs font-semibold text-primary"
                />
              </div>
            </div>
          </div>

          {loading ? (
            <div className="bg-white border border-secondary/15 rounded-2xl p-12 text-center text-xs font-bold text-neutral-gray">
              Cargando rutas activas...
            </div>
          ) : routes.length === 0 ? (
            <div className="bg-white border border-secondary/15 rounded-2xl p-12 text-center">
              <Compass className="w-10 h-10 text-secondary/45 mx-auto mb-2" />
              <h4 className="text-sm font-bold text-primary">No hay viajes vigentes disponibles</h4>
              <p className="text-xs text-neutral-gray mt-1">
                Ajusta los filtros o publica un nuevo viaje compartido.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {routes.map((route) => (
                <div
                  key={route.route_id}
                  className="bg-white border border-secondary/15 rounded-2xl p-5 shadow-sm flex flex-col justify-between gap-4"
                >
                  <div className="flex justify-between items-start gap-2 border-b border-secondary/10 pb-3">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-primary text-xs uppercase font-extrabold">
                        {route.driver_alias.substring(0, 2)}
                      </div>
                      <div>
                        <span className="text-xs font-black text-primary block">{route.driver_alias}</span>
                        <span className="text-[10px] font-semibold text-neutral-gray">
                          Cuenta institucional @unsch.edu.pe
                        </span>
                      </div>
                    </div>

                    <span className="text-xs font-black text-primary bg-primary/5 border border-primary/10 px-2.5 py-1 rounded-lg">
                      {route.price_soles > 0 ? `S/. ${route.price_soles.toFixed(2)}` : 'Gratis'}
                    </span>
                  </div>

                  <div className="flex flex-col gap-2 text-xs text-neutral-gray font-semibold">
                    <div className="flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-secondary shrink-0" />
                      <span className="truncate">
                        Origen: <strong className="text-primary">{route.origin_district}</strong>
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Navigation className="w-4 h-4 text-primary shrink-0" />
                      <span className="truncate">
                        Destino: <strong className="text-primary">{route.destination}</strong>
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-secondary shrink-0" />
                      <span>
                        Salida:{' '}
                        <strong className="text-primary">
                          {new Date(route.departure_time).toLocaleString('es-PE', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </strong>
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-secondary/10 pt-3">
                    <div className="flex items-center gap-1 text-xs font-bold text-neutral-gray">
                      <Users className="w-3.5 h-3.5 text-secondary" />
                      <span>
                        Cupos: <strong className="text-emerald-700">{route.available_seats}</strong>
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedRoute(route)}
                      className="py-2 px-4 bg-primary text-surface rounded-xl text-xs font-extrabold cursor-pointer"
                    >
                      Ver Detalles
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* TAB 2: MIS VIAJES COMO CONDUCTOR */}
      {activeTab === 'driver' && (
        <div className="flex flex-col gap-4">
          {driverTrips.length === 0 ? (
            <div className="bg-white border border-secondary/15 rounded-2xl p-10 text-center text-xs text-neutral-gray font-bold">
              Aún no has publicado viajes como conductor.
            </div>
          ) : (
            driverTrips.map((trip) => (
              <div
                key={trip.route_id}
                className="bg-white border border-secondary/15 rounded-2xl p-5 shadow-sm flex flex-col gap-4"
              >
                <div className="flex flex-wrap justify-between items-start gap-2 border-b border-secondary/10 pb-3">
                  <div>
                    <h3 className="text-sm font-black text-primary">
                      {trip.origin_district} → {trip.destination}
                    </h3>
                    <span className="text-xs text-neutral-gray font-semibold">
                      Salida: {new Date(trip.departure_time).toLocaleString('es-PE')} · Cupos libres: {trip.available_seats} · Estado: {trip.status}
                    </span>
                  </div>

                  {trip.status === 'active' && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => handleTripAction(trip.route_id, 'complete')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Completar
                      </button>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => handleTripAction(trip.route_id, 'cancel')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-50 text-red-700 border border-red-200 text-xs font-bold cursor-pointer"
                      >
                        <Ban className="w-3.5 h-3.5" /> Cancelar Viaje
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-2">
                  <span className="text-[11px] font-black text-primary uppercase">
                    Solicitudes de Pasajeros ({trip.requests.length})
                  </span>
                  {trip.requests.length === 0 ? (
                    <span className="text-xs text-neutral-gray">Sin solicitudes todavía.</span>
                  ) : (
                    trip.requests.map((req) => (
                      <div
                        key={req.id}
                        className="p-3 bg-surface/60 border border-secondary/10 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <span className="font-extrabold text-primary">{req.passenger_name}</span>
                          <span className="text-neutral-gray ml-2">
                            {req.school_name || 'UNSCH'} {req.academic_cycle ? `· Ciclo ${req.academic_cycle}` : ''}
                          </span>
                          <span className="ml-2 px-2 py-0.5 rounded bg-white border border-secondary/15 text-[10px] font-bold text-secondary">
                            {REQUEST_STATUS_LABELS[req.status] || req.status}
                          </span>
                        </div>

                        <div className="flex gap-1.5">
                          {req.status === 'SEAT_REQUESTED' && trip.status === 'active' && (
                            <>
                              <button
                                type="button"
                                disabled={busyAction !== null}
                                onClick={() => handleDriverDecision(trip.route_id, req.passenger_id, 'confirm')}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-primary text-surface font-bold cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" /> Aceptar
                              </button>
                              <button
                                type="button"
                                disabled={busyAction !== null}
                                onClick={() => handleDriverDecision(trip.route_id, req.passenger_id, 'reject')}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-red-200 text-red-700 font-bold cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" /> Rechazar
                              </button>
                            </>
                          )}
                          {(req.status === 'SEAT_REQUESTED' || req.status === 'SEAT_CONFIRMED') && (
                            <button
                              type="button"
                              onClick={() =>
                                router.push(
                                  `/chat?peer=${encodeURIComponent(req.passenger_id)}&origin=carpooling&ref=${encodeURIComponent(trip.route_id)}`
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-surface border border-secondary/20 text-primary font-bold cursor-pointer"
                            >
                              <MessageCircle className="w-3.5 h-3.5" /> Chat
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 3: MIS RESERVAS COMO PASAJERO */}
      {activeTab === 'bookings' && (
        <div className="flex flex-col gap-3">
          {bookings.length === 0 ? (
            <div className="bg-white border border-secondary/15 rounded-2xl p-10 text-center text-xs text-neutral-gray font-bold">
              Aún no has solicitado asientos en ningún viaje.
            </div>
          ) : (
            bookings.map((b) => (
              <div
                key={b.request_id}
                className="bg-white border border-secondary/15 rounded-2xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div>
                  <span className="font-black text-primary block">
                    {b.origin_district} → {b.destination}
                  </span>
                  <span className="text-neutral-gray font-semibold">
                    Conductor: {b.driver_alias} · Salida: {new Date(b.departure_time).toLocaleString('es-PE')}
                  </span>
                  <div className="mt-1 flex gap-2">
                    <span className="px-2 py-0.5 rounded bg-primary/5 text-primary font-bold text-[10px]">
                      Reserva: {REQUEST_STATUS_LABELS[b.request_status] || b.request_status}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-surface text-secondary font-bold text-[10px]">
                      Viaje: {b.route_status}
                    </span>
                  </div>
                </div>

                <div className="flex gap-2">
                  {(b.request_status === 'SEAT_REQUESTED' || b.request_status === 'SEAT_CONFIRMED') && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          router.push(
                            `/chat?peer=${encodeURIComponent(b.driver_id)}&origin=carpooling&ref=${encodeURIComponent(b.route_id)}`
                          )
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary text-surface font-bold cursor-pointer"
                      >
                        <MessageCircle className="w-3.5 h-3.5" /> Chat
                      </button>
                      {b.route_status === 'active' && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => handleCancelBooking(b.route_id)}
                          className="px-3 py-1.5 rounded-lg bg-red-50 border border-red-200 text-red-700 font-bold cursor-pointer"
                        >
                          Cancelar Reserva
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Modal Publicar Viaje */}
      {isPublishOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Publicar viaje compartido"
          className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl p-6 max-w-md w-full flex flex-col gap-4">
            <div className="flex justify-between items-center border-b border-secondary/10 pb-3">
              <h3 className="text-sm font-black text-primary">Publicar Viaje Compartido</h3>
              <button type="button" aria-label="Cerrar formulario" onClick={() => setIsPublishOpen(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handlePublishTrip} className="flex flex-col gap-3 text-xs">
              <div className="flex flex-col gap-1">
                <label htmlFor="pub-origin" className="text-[11px] font-bold text-neutral-gray uppercase">
                  Distrito de origen
                </label>
                <select
                  id="pub-origin"
                  value={originDistrict}
                  onChange={(e) => setOriginDistrict(e.target.value)}
                  className="border border-secondary/20 rounded-xl px-3 py-2 font-bold text-primary"
                >
                  {DISTRICTS.filter((d) => d !== 'Todos').map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="pub-dest" className="text-[11px] font-bold text-neutral-gray uppercase">
                  Destino
                </label>
                <input
                  id="pub-dest"
                  type="text"
                  required
                  minLength={2}
                  maxLength={150}
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  className="border border-secondary/20 rounded-xl px-3 py-2 font-semibold text-primary"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="pub-time" className="text-[11px] font-bold text-neutral-gray uppercase">
                  Fecha y hora de salida (hora local)
                </label>
                <input
                  id="pub-time"
                  type="datetime-local"
                  required
                  value={departureLocal}
                  onChange={(e) => setDepartureLocal(e.target.value)}
                  className="border border-secondary/20 rounded-xl px-3 py-2 font-semibold text-primary"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label htmlFor="pub-seats" className="text-[11px] font-bold text-neutral-gray uppercase">
                    Asientos (1–6)
                  </label>
                  <input
                    id="pub-seats"
                    type="number"
                    min={1}
                    max={6}
                    required
                    value={seats}
                    onChange={(e) => setSeats(Number(e.target.value))}
                    className="border border-secondary/20 rounded-xl px-3 py-2 font-semibold text-primary"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="pub-price" className="text-[11px] font-bold text-neutral-gray uppercase">
                    Aporte opcional (S/.)
                  </label>
                  <input
                    id="pub-price"
                    type="number"
                    step="0.50"
                    min={0}
                    max={100}
                    value={priceSoles}
                    onChange={(e) => setPriceSoles(e.target.value)}
                    className="border border-secondary/20 rounded-xl px-3 py-2 font-semibold text-primary"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="pub-alias" className="text-[11px] font-bold text-neutral-gray uppercase">
                  Alias visible del conductor
                </label>
                <input
                  id="pub-alias"
                  type="text"
                  required
                  minLength={2}
                  maxLength={50}
                  value={driverAlias}
                  onChange={(e) => setDriverAlias(e.target.value)}
                  className="border border-secondary/20 rounded-xl px-3 py-2 font-semibold text-primary"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="pub-notes" className="text-[11px] font-bold text-neutral-gray uppercase">
                  Notas del punto de encuentro (opcional)
                </label>
                <textarea
                  id="pub-notes"
                  rows={2}
                  maxLength={500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ej. Salgo desde el parque principal, tolerancia 5 minutos."
                  className="border border-secondary/20 rounded-xl px-3 py-2 text-primary resize-none"
                />
              </div>

              <Button type="submit" disabled={publishing} className="mt-2 py-2.5 text-xs flex items-center justify-center gap-1.5">
                {publishing && <Loader2 className="w-4 h-4 animate-spin" />}
                {publishing ? 'Publicando...' : 'Publicar Viaje'}
              </Button>
            </form>
          </div>
        </div>
      )}

      <RouteBooking
        isOpen={selectedRoute !== null}
        onClose={() => setSelectedRoute(null)}
        route={selectedRoute}
        currentUserId={currentUserId}
        onBookingComplete={() => {
          loadRoutes();
          loadMyData();
        }}
      />
    </div>
  );
}
