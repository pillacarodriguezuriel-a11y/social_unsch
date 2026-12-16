'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  MatchmakingFilters,
  MatchmakingFilterState,
  SkillOption,
} from '../../../components/ui/MatchmakingFilters';
import { DiscoveryDeck } from '../../../components/ui/DiscoveryDeck';
import { MatchCelebrationModal } from '../../../components/ui/MatchCelebrationModal';
import { ProfileCardData } from '../../../components/ui/ProfileSplitCard';
import { api } from '../../lib/api';
import { Alert } from '../../../components/ui/Alert';
import { Button } from '../../../components/ui/Button';
import { useCatalogs } from '../../lib/useCatalogs';
import { PROJECT_TYPES } from '../../lib/unsch.constants';
import {
  Users,
  Info,
  Plus,
  X,
  MessageCircle,
  UserX,
  Ban,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Lock,
  Unlock,
} from 'lucide-react';

interface OwnProfile {
  id: string;
  title: string;
  description: string;
  project_type: string;
  availability: string;
  school_id: number | null;
  faculty_id: number | null;
  skills_offered: string[];
  skills_needed: string[];
  is_visible: boolean;
  status: 'open' | 'closed';
}

interface ActiveMatch {
  id: string;
  chat_channel_id: string;
  status: string;
  created_at: string;
  peer_user_id: string;
  peer_full_name: string;
  peer_role: string;
  peer_email: string;
  peer_school_name: string | null;
  peer_project_title: string | null;
}

export default function MatchmakingPage() {
  const router = useRouter();
  const { catalog, status: catalogStatus } = useCatalogs();

  const [activeTab, setActiveTab] = useState<'discover' | 'profile' | 'matches'>('discover');
  const [profiles, setProfiles] = useState<ProfileCardData[]>([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 10, total: 0, has_more: false });
  const [filters, setFilters] = useState<MatchmakingFilterState>({
    facultyId: '',
    schoolId: '',
    projectType: '',
    skills: [],
  });

  const [loading, setLoading] = useState(true);
  const [errorAlert, setErrorAlert] = useState<{ message: string; code: string } | null>(null);
  const [infoAlert, setInfoAlert] = useState<string | null>(null);
  const [celebrationMatch, setCelebrationMatch] = useState<{
    chatChannelId: string | null;
    contactInfo: ProfileCardData;
  } | null>(null);

  // Estado de perfil propio
  const [ownProfile, setOwnProfile] = useState<OwnProfile | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formProjectType, setFormProjectType] = useState('course_project');
  const [formAvailability, setFormAvailability] = useState('');
  const [formSchoolId, setFormSchoolId] = useState('');
  const [formSkillsOffered, setFormSkillsOffered] = useState<string[]>([]);
  const [formSkillsNeeded, setFormSkillsNeeded] = useState<string[]>([]);
  const [offeredInput, setOfferedInput] = useState('');
  const [neededInput, setNeededInput] = useState('');
  const [skillCatalog, setSkillCatalog] = useState<SkillOption[]>([]);
  const [savingProfile, setSavingProfile] = useState(false);

  // Estado de matches
  const [matches, setMatches] = useState<ActiveMatch[]>([]);
  const [loadingMatches, setLoadingMatches] = useState(false);
  const [busyMatchId, setBusyMatchId] = useState<string | null>(null);

  const loadSkillsCatalog = useCallback(async () => {
    try {
      const res = await api.get('/matchmaking/skills', { params: { limit: 100 } });
      setSkillCatalog(res.data?.data || []);
    } catch {
      setSkillCatalog([]);
    }
  }, []);

  const loadOwnProfile = useCallback(async () => {
    try {
      const res = await api.get('/matchmaking/profile/me');
      const p: OwnProfile | null = res.data?.data || null;
      setOwnProfile(p);
      if (p) {
        setFormTitle(p.title || '');
        setFormDescription(p.description || '');
        setFormProjectType(p.project_type || 'course_project');
        setFormAvailability(p.availability || '');
        setFormSchoolId(p.school_id ? String(p.school_id) : '');
        setFormSkillsOffered(p.skills_offered || []);
        setFormSkillsNeeded(p.skills_needed || []);
      }
    } catch (err: any) {
      setErrorAlert({
        message: err.response?.data?.message || 'No se pudo cargar tu perfil de colaboración.',
        code: err.response?.data?.code || 'ERR_PROFILE_LOAD',
      });
    }
  }, []);

  const loadMatches = useCallback(async () => {
    setLoadingMatches(true);
    try {
      const res = await api.get('/matchmaking/matches');
      setMatches(res.data?.data || []);
    } catch (err: any) {
      setErrorAlert({
        message: err.response?.data?.message || 'No se pudieron cargar tus matches.',
        code: err.response?.data?.code || 'ERR_MATCHES_LOAD',
      });
    } finally {
      setLoadingMatches(false);
    }
  }, []);

  const fetchProfiles = useCallback(
    async (pageNumber: number = 1) => {
      try {
        setLoading(true);
        setErrorAlert(null);
        const params: Record<string, string | number> = {
          page: pageNumber,
          limit: 10,
        };
        if (filters.facultyId) params.faculty_id = filters.facultyId;
        if (filters.schoolId) params.school_id = filters.schoolId;
        if (filters.projectType) params.project_type = filters.projectType;
        if (filters.skills.length > 0) params.skills = filters.skills.join(',');

        const response = await api.get('/matchmaking/profiles', { params });
        setProfiles(response.data?.data || []);
        setPagination(
          response.data?.pagination || {
            page: pageNumber,
            limit: 10,
            total: (response.data?.data || []).length,
            has_more: false,
          }
        );
      } catch (err: any) {
        setErrorAlert({
          message: err.response?.data?.message || 'Error al cargar perfiles de Matchmaking.',
          code: err.response?.data?.code || 'ERR_PROFILES_LOAD',
        });
        setProfiles([]);
      } finally {
        setLoading(false);
      }
    },
    [filters]
  );

  useEffect(() => {
    loadOwnProfile();
    loadSkillsCatalog();
    loadMatches();
  }, [loadOwnProfile, loadSkillsCatalog, loadMatches]);

  useEffect(() => {
    fetchProfiles(1);
  }, [fetchProfiles]);

  const handleAddProfileSkill = async (target: 'offered' | 'needed', rawName: string) => {
    const cleaned = rawName.trim();
    if (cleaned.length < 2) return;
    setErrorAlert(null);

    try {
      const res = await api.post('/matchmaking/skills', { name: cleaned });
      const canonicalName: string = res.data?.data?.display_name || cleaned;

      if (target === 'offered') {
        if (!formSkillsOffered.some((s) => s.toLowerCase() === canonicalName.toLowerCase())) {
          setFormSkillsOffered((prev) => [...prev, canonicalName]);
        }
        setOfferedInput('');
      } else {
        if (!formSkillsNeeded.some((s) => s.toLowerCase() === canonicalName.toLowerCase())) {
          setFormSkillsNeeded((prev) => [...prev, canonicalName]);
        }
        setNeededInput('');
      }
      loadSkillsCatalog();
    } catch (err: any) {
      setErrorAlert({
        message: err.response?.data?.message || 'No se pudo validar o agregar la habilidad.',
        code: err.response?.data?.code || 'ERR_SKILL_ADD',
      });
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingProfile) return;
    setSavingProfile(true);
    setErrorAlert(null);
    setInfoAlert(null);

    try {
      const schoolIdNum = formSchoolId ? Number(formSchoolId) : null;
      const schoolObj = catalog?.schools.find((s) => s.id === schoolIdNum);
      await api.put('/matchmaking/profile/me', {
        title: formTitle.trim(),
        description: formDescription.trim(),
        project_type: formProjectType,
        availability: formAvailability.trim(),
        school_id: schoolIdNum,
        faculty_id: schoolObj?.faculty_id ?? null,
        skills_offered: formSkillsOffered,
        skills_needed: formSkillsNeeded,
        is_visible: true,
        status: ownProfile?.status ?? 'open',
      });
      await loadOwnProfile();
      await fetchProfiles(1);
      setInfoAlert('Tu perfil y habilidades reales se guardaron en el servidor.');
    } catch (err: any) {
      setErrorAlert({
        message: err.response?.data?.message || 'No se pudo guardar el perfil.',
        code: err.response?.data?.code || 'ERR_PROFILE_SAVE',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleToggleProfileStatus = async () => {
    if (!ownProfile || savingProfile) return;
    setSavingProfile(true);
    setErrorAlert(null);
    setInfoAlert(null);
    const nextStatus = ownProfile.status === 'closed' ? 'open' : 'closed';
    try {
      const res = await api.patch('/matchmaking/profile/me/status', { status: nextStatus });
      setInfoAlert(res.data?.message || 'Estado actualizado.');
      await loadOwnProfile();
    } catch (err: any) {
      setErrorAlert({
        message: err.response?.data?.message || 'No se pudo cambiar el estado del perfil.',
        code: err.response?.data?.code || 'ERR_PROFILE_STATUS',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCloseMatch = async (matchId: string, mode: 'unmatch' | 'block') => {
    if (busyMatchId) return;
    setBusyMatchId(matchId);
    setErrorAlert(null);
    setInfoAlert(null);
    try {
      if (mode === 'unmatch') {
        await api.delete(`/matchmaking/matches/${matchId}`);
        setInfoAlert('Match retirado. Se revocó el permiso de Matchmaking.');
      } else {
        await api.post(`/matchmaking/matches/${matchId}/block`);
        setInfoAlert('Usuario bloqueado en Matchmaking.');
      }
      await loadMatches();
      await fetchProfiles(1);
    } catch (err: any) {
      setErrorAlert({
        message: err.response?.data?.message || 'No se pudo actualizar el estado del match.',
        code: err.response?.data?.code || 'ERR_MATCH_UPDATE',
      });
    } finally {
      setBusyMatchId(null);
    }
  };

  return (
    <div className="flex flex-col gap-6 max-w-5xl mx-auto min-w-0 w-full">
      {/* Cabecera */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-secondary/15 pb-4">
        <div className="text-left flex flex-col gap-1">
          <h1 className="text-xl font-black text-primary flex items-center gap-2 tracking-tight">
            <Users className="w-6 h-6 text-primary" />
            Conexión Sancristobalina
          </h1>
          <p className="text-xs text-neutral-gray font-medium leading-relaxed">
            Publica tus habilidades reales, descubre compañeros de tesis o proyectos y abre chat privado solo con match recíproco.
          </p>
        </div>

        {/* Pestañas */}
        <div className="flex flex-wrap gap-1.5 bg-white border border-secondary/15 p-1 rounded-xl self-start shrink-0">
          {[
            { id: 'discover', label: 'Descubrir' },
            { id: 'profile', label: ownProfile ? 'Mi Perfil' : 'Crear Perfil' },
            { id: 'matches', label: `Mis Matches (${matches.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as any)}
              className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-primary text-surface shadow-sm'
                  : 'text-neutral-gray hover:text-primary'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {errorAlert && (
        <Alert title="Atención" description={errorAlert.message} variant="error" />
      )}

      {infoAlert && (
        <Alert title="Actualización" description={infoAlert} variant="info" />
      )}

      {!ownProfile && activeTab === 'discover' && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="text-xs text-amber-900 font-medium min-w-0">
            <strong className="font-black">Aún no declaraste tus habilidades:</strong> Crea tu perfil de colaboración para recibir coincidencias reales y permitir que otros te encuentren.
          </div>
          <Button
            type="button"
            onClick={() => setActiveTab('profile')}
            className="w-auto self-start lg:self-center py-2 px-4 text-xs shrink-0"
          >
            Configurar mi perfil
          </Button>
        </div>
      )}

      {/* TAB 1: DESCUBRIMIENTO */}
      {activeTab === 'discover' && (
        <div className="flex flex-col gap-5 min-w-0">
          <MatchmakingFilters onFiltersChange={setFilters} />

          {loading ? (
            <div className="bg-white border border-secondary/15 rounded-3xl p-14 text-center shadow-sm">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto" />
              <p className="text-xs text-neutral-gray mt-4 font-bold">
                Cargando perfiles reales desde el servidor...
              </p>
            </div>
          ) : (
            <DiscoveryDeck
              profiles={profiles}
              onMatch={(matchData) => {
                setCelebrationMatch(matchData);
                loadMatches();
              }}
              onQueueEmpty={() => {
                if (pagination.has_more) {
                  fetchProfiles(pagination.page + 1);
                }
              }}
              onInteractionError={setErrorAlert}
              onInteractionSuccess={(info) => setInfoAlert(info.message)}
            />
          )}

          {/* Paginación real */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-secondary/15 rounded-xl px-4 py-2.5 text-xs font-bold text-neutral-gray">
            <span>
              Página {pagination.page} · {pagination.total} perfil(es) disponibles
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={pagination.page <= 1 || loading}
                onClick={() => fetchProfiles(pagination.page - 1)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-secondary/20 text-primary disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Anterior
              </button>
              <button
                type="button"
                disabled={!pagination.has_more || loading}
                onClick={() => fetchProfiles(pagination.page + 1)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-secondary/20 text-primary disabled:opacity-40 cursor-pointer"
              >
                Siguiente
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="p-4 bg-tertiary/5 border border-tertiary/15 rounded-2xl text-left flex gap-3">
            <Info className="w-5 h-5 text-tertiary flex-shrink-0 mt-0.5" />
            <p className="text-xs text-tertiary font-semibold leading-relaxed">
              <strong>Ley N° 29733 y afinidad transparente:</strong> El porcentaje mostrado es una estimación determinista basada únicamente en las habilidades declaradas (no garantiza compatibilidad personal ni éxito del proyecto). Un interés unilateral no habilita chat ni revela correo institucional.
            </p>
          </div>
        </div>
      )}

      {/* TAB 2: MI PERFIL / PROYECTO DE COLABORACIÓN */}
      {activeTab === 'profile' && (
        <div className="bg-white border border-secondary/15 rounded-2xl p-6 shadow-sm flex flex-col gap-5 text-left">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-secondary/10 pb-4">
            <div>
              <h2 className="text-base font-black text-primary">
                Mi Perfil / Proyecto de Colaboración
              </h2>
              <p className="text-xs text-neutral-gray font-medium">
                Define tus habilidades reales ofrecidas y requeridas. Las nuevas habilidades se validan y deduplican automáticamente.
              </p>
            </div>
            {ownProfile && (
              <button
                type="button"
                disabled={savingProfile}
                onClick={handleToggleProfileStatus}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-extrabold border cursor-pointer ${
                  ownProfile.status === 'closed'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                {ownProfile.status === 'closed' ? (
                  <>
                    <Unlock className="w-3.5 h-3.5" /> Reabrir perfil
                  </>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5" /> Cerrar perfil
                  </>
                )}
              </button>
            )}
          </div>

          <form onSubmit={handleSaveProfile} className="flex flex-col gap-4 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1">
                <label htmlFor="mm-title" className="text-[11px] font-bold text-neutral-gray uppercase">
                  Título del proyecto o búsqueda
                </label>
                <input
                  id="mm-title"
                  type="text"
                  required
                  minLength={4}
                  maxLength={200}
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Ej. Tesis sobre análisis hídrico en Ayacucho"
                  className="w-full border border-secondary/20 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-primary focus:outline-none focus:border-primary"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="mm-type" className="text-[11px] font-bold text-neutral-gray uppercase">
                  Tipo de proyecto
                </label>
                <select
                  id="mm-type"
                  value={formProjectType}
                  onChange={(e) => setFormProjectType(e.target.value)}
                  className="w-full border border-secondary/20 rounded-xl px-3.5 py-2.5 text-xs font-bold text-primary focus:outline-none focus:border-primary"
                >
                  {PROJECT_TYPES.map((pt) => (
                    <option key={pt.value} value={pt.value}>
                      {pt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1">
                <label htmlFor="mm-availability" className="text-[11px] font-bold text-neutral-gray uppercase">
                  Disponibilidad horaria
                </label>
                <input
                  id="mm-availability"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={formAvailability}
                  onChange={(e) => setFormAvailability(e.target.value)}
                  placeholder="Ej. Lunes a viernes tardes, sábados mañana"
                  className="w-full border border-secondary/20 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-primary focus:outline-none focus:border-primary"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="mm-school" className="text-[11px] font-bold text-neutral-gray uppercase">
                  Escuela Profesional (Catálogo UNSCH)
                </label>
                <select
                  id="mm-school"
                  value={formSchoolId}
                  disabled={catalogStatus !== 'ready'}
                  onChange={(e) => setFormSchoolId(e.target.value)}
                  className="w-full border border-secondary/20 rounded-xl px-3.5 py-2.5 text-xs font-bold text-primary focus:outline-none focus:border-primary"
                >
                  <option value="">Usar escuela de mi cuenta</option>
                  {(catalog?.schools || []).map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="mm-desc" className="text-[11px] font-bold text-neutral-gray uppercase">
                Descripción académica
              </label>
              <textarea
                id="mm-desc"
                required
                minLength={10}
                maxLength={1500}
                rows={3}
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                placeholder="Describe el objetivo del proyecto, entregables y qué esperas de tu equipo..."
                className="w-full border border-secondary/20 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-primary focus:outline-none focus:border-primary resize-none"
              />
            </div>

            {/* Habilidades Ofrecidas */}
            <div className="flex flex-col gap-2">
              <label htmlFor="mm-offered-input" className="text-[11px] font-bold text-neutral-gray uppercase">
                Habilidades que ofreces ({formSkillsOffered.length}/20)
              </label>
              <div className="flex gap-2">
                <input
                  id="mm-offered-input"
                  list="skills-catalog-datalist"
                  type="text"
                  value={offeredInput}
                  onChange={(e) => setOfferedInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddProfileSkill('offered', offeredInput);
                    }
                  }}
                  placeholder="Escribe o elige una habilidad (ej. Python, Estadística)"
                  className="flex-1 border border-secondary/20 rounded-xl px-3.5 py-2 text-xs font-semibold text-primary"
                />
                <button
                  type="button"
                  onClick={() => handleAddProfileSkill('offered', offeredInput)}
                  className="px-3.5 py-2 bg-primary text-surface rounded-xl font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Agregar
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {formSkillsOffered.map((skill) => (
                  <span
                    key={skill}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-primary/10 text-primary font-bold"
                  >
                    {skill}
                    <button
                      type="button"
                      aria-label={`Quitar habilidad ofrecida ${skill}`}
                      onClick={() => setFormSkillsOffered((prev) => prev.filter((s) => s !== skill))}
                      className="cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>

            {/* Habilidades Requeridas */}
            <div className="flex flex-col gap-2">
              <label htmlFor="mm-needed-input" className="text-[11px] font-bold text-neutral-gray uppercase">
                Habilidades que buscas en compañeros ({formSkillsNeeded.length}/20)
              </label>
              <div className="flex gap-2">
                <input
                  id="mm-needed-input"
                  list="skills-catalog-datalist"
                  type="text"
                  value={neededInput}
                  onChange={(e) => setNeededInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddProfileSkill('needed', neededInput);
                    }
                  }}
                  placeholder="Escribe o elige una habilidad (ej. React, Redacción Académica)"
                  className="flex-1 border border-secondary/20 rounded-xl px-3.5 py-2 text-xs font-semibold text-primary"
                />
                <button
                  type="button"
                  onClick={() => handleAddProfileSkill('needed', neededInput)}
                  className="px-3.5 py-2 bg-secondary text-white rounded-xl font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Agregar
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {formSkillsNeeded.map((skill) => (
                  <span
                    key={skill}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-secondary/10 text-secondary font-bold"
                  >
                    {skill}
                    <button
                      type="button"
                      aria-label={`Quitar habilidad requerida ${skill}`}
                      onClick={() => setFormSkillsNeeded((prev) => prev.filter((s) => s !== skill))}
                      className="cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>

            <datalist id="skills-catalog-datalist">
              {skillCatalog.map((s) => (
                <option key={s.id} value={s.display_name} />
              ))}
            </datalist>

            <div className="pt-2">
              <Button type="submit" disabled={savingProfile} className="w-full sm:w-auto px-6 py-3">
                <CheckCircle2 className="w-4 h-4 mr-1.5 inline" />
                {savingProfile ? 'Guardando...' : 'Guardar Perfil y Habilidades'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 3: MIS MATCHES */}
      {activeTab === 'matches' && (
        <div className="flex flex-col gap-4">
          {loadingMatches ? (
            <div className="bg-white border border-secondary/15 rounded-2xl p-10 text-center text-xs font-bold text-neutral-gray">
              Cargando matches confirmados...
            </div>
          ) : matches.length === 0 ? (
            <div className="bg-white border border-secondary/15 rounded-2xl p-10 text-center flex flex-col items-center gap-2">
              <h3 className="text-sm font-extrabold text-primary">Todavía no tienes matches mutuos</h3>
              <p className="text-xs text-neutral-gray max-w-sm">
                Cuando ambos usuarios muestren interés mutuo, aparecerán aquí con acceso al chat privado de Matchmaking.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {matches.map((m) => (
                <div
                  key={m.id}
                  className="bg-white border border-secondary/15 rounded-2xl p-5 shadow-sm flex flex-col justify-between gap-4 text-left"
                >
                  <div className="flex flex-col gap-1">
                    <span className="text-sm font-black text-primary">{m.peer_full_name}</span>
                    <span className="text-xs font-semibold text-neutral-gray">
                      {m.peer_school_name || 'Comunidad UNSCH'} · {m.peer_email}
                    </span>
                    {m.peer_project_title && (
                      <span className="text-xs font-bold text-secondary mt-1">
                        Proyecto: {m.peer_project_title}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2 pt-3 border-t border-secondary/10">
                    <button
                      type="button"
                      onClick={() =>
                        router.push(
                          `/chat?peer=${encodeURIComponent(m.peer_user_id)}&origin=matchmaking&ref=${encodeURIComponent(m.chat_channel_id)}`
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-primary text-surface rounded-xl text-xs font-extrabold cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      Abrir Chat
                    </button>

                    <button
                      type="button"
                      disabled={busyMatchId === m.id}
                      onClick={() => handleCloseMatch(m.id, 'unmatch')}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-surface border border-secondary/20 text-neutral-gray hover:text-primary rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      <UserX className="w-3.5 h-3.5" />
                      Retirar Match
                    </button>

                    <button
                      type="button"
                      disabled={busyMatchId === m.id}
                      onClick={() => handleCloseMatch(m.id, 'block')}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-red-50 border border-red-200 text-red-700 hover:bg-red-100 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      Bloquear
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <MatchCelebrationModal
        isOpen={celebrationMatch !== null}
        onClose={() => setCelebrationMatch(null)}
        matchData={celebrationMatch}
      />
    </div>
  );
}
