'use client';

import React from 'react';
import { ShieldCheck, Award, Briefcase, Code, Clock, HelpCircle } from 'lucide-react';
import { PROJECT_TYPE_LABEL } from '../../app/lib/unsch.constants';
import { findSchool } from '../../app/lib/catalogs';
import { useCatalogs } from '../../app/lib/useCatalogs';

export interface ProfileCardData {
  id: string; // profile_id
  user_id: string;
  full_name: string;
  role: string;
  title?: string | null;
  project_type: string;
  description: string;
  availability?: string | null;
  school_id: number | null;
  school_name?: string | null;
  faculty_id?: number | null;
  faculty_name?: string | null;
  affinity_score?: number | null;
  affinity_level?: 'Alta' | 'Media' | 'Baja' | 'Información insuficiente';
  affinity_explanation?: string;
  matched_skills?: string[];
  missing_skills?: string[];
  skills_offered?: string[];
  skills_needed?: string[];
  email?: string;
}

interface ProfileSplitCardProps {
  profile: ProfileCardData;
}

export function ProfileSplitCard({ profile }: ProfileSplitCardProps) {
  const { catalog } = useCatalogs();

  const schoolLabel =
    profile.school_name ||
    (profile.school_id ? findSchool(catalog, profile.school_id)?.name : null) ||
    'Escuela profesional no especificada';

  const getAffinityBadgeStyles = (level?: ProfileCardData['affinity_level']) => {
    switch (level) {
      case 'Alta':
        return 'bg-primary text-surface border-primary/20 shadow-sm';
      case 'Media':
        return 'bg-secondary/15 text-secondary border-secondary/25';
      case 'Información insuficiente':
        return 'bg-amber-50 text-amber-800 border-amber-200';
      default:
        return 'bg-neutral-gray/10 text-neutral-gray/80 border-neutral-gray/20';
    }
  };

  const getProjectTypeLabel = (type: string) => {
    return PROJECT_TYPE_LABEL[type.toLowerCase()] || type.toUpperCase();
  };

  const skillsNeeded = profile.skills_needed || [];
  const skillsOffered = profile.skills_offered || [];
  const matched = new Set((profile.matched_skills || []).map((s) => s.toLowerCase().trim()));

  return (
    <div className="bg-white border border-secondary/15 rounded-3xl overflow-hidden shadow-sm grid grid-cols-1 md:grid-cols-5 min-h-[400px] text-left min-w-0">
      {/* Panel Izquierdo: Ficha del Perfil del Estudiante */}
      <div className="md:col-span-2 bg-surface/35 p-6 flex flex-col justify-between border-b md:border-b-0 md:border-r border-secondary/15 relative gap-4 min-w-0">
        {/* Badge de Afinidad */}
        <div className="flex justify-end">
          <span
            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-black border ${getAffinityBadgeStyles(
              profile.affinity_level
            )}`}
          >
            {profile.affinity_score !== null && profile.affinity_score !== undefined ? (
              <>
                <Award className="w-3.5 h-3.5" />
                {profile.affinity_score}% ({profile.affinity_level})
              </>
            ) : (
              <>
                <HelpCircle className="w-3.5 h-3.5" />
                Información insuficiente
              </>
            )}
          </span>
        </div>

        {/* Datos del miembro */}
        <div className="flex flex-col gap-4">
          <div className="w-16 h-16 rounded-3xl bg-primary/5 border border-primary/15 flex items-center justify-center font-black text-primary text-2xl uppercase">
            {(profile.full_name || 'UN').substring(0, 2)}
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h2 className="text-lg font-black text-primary tracking-tight">
                {profile.full_name}
              </h2>
              <span title="Cuenta institucional @unsch.edu.pe">
                <ShieldCheck className="w-5 h-5 text-secondary" />
              </span>
            </div>
            <p className="text-xs font-bold text-neutral-gray/85 mt-0.5">{schoolLabel}</p>
            {profile.faculty_name && (
              <p className="text-[11px] font-medium text-neutral-gray/75">{profile.faculty_name}</p>
            )}
          </div>
        </div>

        {/* Disponibilidad y resumen */}
        <div className="flex flex-col gap-3 pt-4 border-t border-secondary/10">
          {profile.availability && (
            <div className="flex items-center gap-2 text-xs text-primary font-bold">
              <Clock className="w-4 h-4 text-secondary flex-shrink-0" />
              <span>Disponibilidad: {profile.availability}</span>
            </div>
          )}
          <div className="flex gap-2">
            <Briefcase className="w-4 h-4 text-secondary flex-shrink-0 mt-0.5" />
            <p className="text-xs text-neutral-gray font-medium leading-relaxed">
              {profile.description || 'Sin descripción académica registrada.'}
            </p>
          </div>
        </div>
      </div>

      {/* Panel Derecho: Propuesta del Proyecto y Habilidades Reales */}
      <div className="md:col-span-3 p-6 flex flex-col justify-between bg-white gap-5 min-w-0">
        <div className="flex flex-col gap-2.5">
          <span className="text-[10px] font-black tracking-widest text-secondary uppercase">
            {getProjectTypeLabel(profile.project_type)}
          </span>
          <h3 className="text-base font-extrabold text-primary leading-snug">
            {profile.title || 'Propuesta de colaboración académica'}
          </h3>
          {profile.affinity_explanation && (
            <p className="text-[11px] text-neutral-gray bg-surface/70 border border-secondary/10 rounded-xl px-3 py-2 leading-relaxed">
              {profile.affinity_explanation}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-4 pt-4 border-t border-secondary/10">
          {/* Habilidades Ofrecidas */}
          <div className="flex flex-col gap-2">
            <span className="text-[10px] font-black text-primary uppercase tracking-wider flex items-center gap-1">
              <Code className="w-3.5 h-3.5" />
              Habilidades Ofrecidas
            </span>
            <div className="flex flex-wrap gap-1.5">
              {skillsOffered.length > 0 ? (
                skillsOffered.map((skill) => (
                  <span
                    key={skill}
                    className="px-2.5 py-1 bg-surface border border-secondary/15 text-primary text-[11px] font-bold rounded-lg"
                  >
                    {skill}
                  </span>
                ))
              ) : (
                <span className="text-xs text-neutral-gray/70 italic">Sin habilidades ofrecidas declaradas</span>
              )}
            </div>
          </div>

          {/* Habilidades Requeridas */}
          <div className="flex flex-col gap-2">
            <span className="text-[10px] font-black text-primary uppercase tracking-wider flex items-center gap-1">
              <Award className="w-3.5 h-3.5" />
              Habilidades Requeridas
            </span>
            <div className="flex flex-wrap gap-1.5">
              {skillsNeeded.length > 0 ? (
                skillsNeeded.map((skill) => {
                  const isMatch = matched.has(skill.toLowerCase().trim());
                  return (
                    <span
                      key={skill}
                      className={`px-2.5 py-1 border text-[11px] font-bold rounded-lg ${
                        isMatch
                          ? 'bg-primary text-surface border-primary/20 shadow-sm'
                          : 'bg-surface border-secondary/15 text-neutral-gray'
                      }`}
                    >
                      {skill}
                    </span>
                  );
                })
              ) : (
                <span className="text-xs text-neutral-gray/70 italic">Sin habilidades requeridas declaradas</span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
