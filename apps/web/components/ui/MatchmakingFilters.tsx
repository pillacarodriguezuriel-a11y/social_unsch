'use client';

import React, { useState, useEffect } from 'react';
import { Search, X, Filter, Sparkles } from 'lucide-react';
import { PROJECT_TYPES } from '../../app/lib/unsch.constants';
import { useCatalogs } from '../../app/lib/useCatalogs';
import { api } from '../../app/lib/api';

export interface SkillOption {
  id: string;
  display_name: string;
  normalized_key: string;
  category: string;
}

export interface MatchmakingFilterState {
  facultyId: string;
  schoolId: string;
  projectType: string;
  skills: string[];
}

interface MatchmakingFiltersProps {
  onFiltersChange: (filters: MatchmakingFilterState) => void;
}

export function MatchmakingFilters({ onFiltersChange }: MatchmakingFiltersProps) {
  const { catalog, status: catalogStatus } = useCatalogs();
  const [facultyId, setFacultyId] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const [projectType, setProjectType] = useState('');
  const [skillInput, setSkillInput] = useState('');
  const [skills, setSkills] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<SkillOption[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const res = await api.get('/matchmaking/skills', {
          params: { q: skillInput.trim() || undefined, limit: 25 },
        });
        if (active) {
          setSuggestions(res.data?.data || []);
        }
      } catch {
        if (active) setSuggestions([]);
      }
    }, 180);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [skillInput]);

  const emitChange = (next: Partial<MatchmakingFilterState>) => {
    const merged: MatchmakingFilterState = {
      facultyId: next.facultyId !== undefined ? next.facultyId : facultyId,
      schoolId: next.schoolId !== undefined ? next.schoolId : schoolId,
      projectType: next.projectType !== undefined ? next.projectType : projectType,
      skills: next.skills !== undefined ? next.skills : skills,
    };
    onFiltersChange(merged);
  };

  const handleAddSkill = (tag: string) => {
    const cleanedTag = tag.trim();
    if (!cleanedTag) return;
    if (!skills.some((s) => s.toLowerCase() === cleanedTag.toLowerCase())) {
      const updated = [...skills, cleanedTag];
      setSkills(updated);
      emitChange({ skills: updated });
    }
    setSkillInput('');
    setShowSuggestions(false);
  };

  const handleRemoveSkill = (tag: string) => {
    const updated = skills.filter((s) => s !== tag);
    setSkills(updated);
    emitChange({ skills: updated });
  };

  const availableSchools = (catalog?.schools || []).filter(
    (s) => !facultyId || String(s.faculty_id) === facultyId
  );

  const visibleSuggestions = suggestions.filter(
    (item) => !skills.some((s) => s.toLowerCase() === item.display_name.toLowerCase())
  );

  return (
    <div className="bg-white border border-secondary/15 rounded-2xl p-5 shadow-sm flex flex-col gap-4 min-w-0 overflow-x-clip">
      <div className="flex items-center justify-between border-b border-secondary/10 pb-3">
        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-primary" />
          <h3 className="text-sm font-extrabold text-primary">Filtros de Emparejamiento</h3>
        </div>
        {(facultyId || schoolId || projectType || skills.length > 0) && (
          <button
            type="button"
            onClick={() => {
              setFacultyId('');
              setSchoolId('');
              setProjectType('');
              setSkills([]);
              emitChange({ facultyId: '', schoolId: '', projectType: '', skills: [] });
            }}
            className="text-xs font-bold text-secondary hover:text-primary cursor-pointer"
          >
            Limpiar filtros
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5 min-w-0">
        {/* Facultad real */}
        <div className="flex flex-col gap-1.5 text-left min-w-0">
          <label htmlFor="mm-filter-faculty" className="text-[11px] font-bold text-neutral-gray uppercase tracking-wider">
            Facultad
          </label>
          <select
            id="mm-filter-faculty"
            value={facultyId}
            disabled={catalogStatus !== 'ready'}
            onChange={(e) => {
              const val = e.target.value;
              setFacultyId(val);
              setSchoolId('');
              emitChange({ facultyId: val, schoolId: '' });
            }}
            className="w-full min-w-0 max-w-full truncate text-xs font-bold text-primary bg-surface/50 border border-secondary/15 px-3 py-2.5 rounded-xl outline-none focus:border-primary"
          >
            <option value="">Todas las facultades</option>
            {(catalog?.faculties || []).map((f) => (
              <option key={f.id} value={String(f.id)}>
                {f.name}
              </option>
            ))}
          </select>
        </div>

        {/* Escuela profesional real */}
        <div className="flex flex-col gap-1.5 text-left min-w-0">
          <label htmlFor="mm-filter-school" className="text-[11px] font-bold text-neutral-gray uppercase tracking-wider">
            Escuela Profesional
          </label>
          <select
            id="mm-filter-school"
            value={schoolId}
            disabled={catalogStatus !== 'ready'}
            onChange={(e) => {
              const val = e.target.value;
              setSchoolId(val);
              emitChange({ schoolId: val });
            }}
            className="w-full min-w-0 max-w-full truncate text-xs font-bold text-primary bg-surface/50 border border-secondary/15 px-3 py-2.5 rounded-xl outline-none focus:border-primary"
          >
            <option value="">Todas las escuelas</option>
            {availableSchools.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        {/* Tipo de proyecto */}
        <div className="flex flex-col gap-1.5 text-left min-w-0">
          <label htmlFor="mm-filter-type" className="text-[11px] font-bold text-neutral-gray uppercase tracking-wider">
            Tipo de Proyecto
          </label>
          <select
            id="mm-filter-type"
            value={projectType}
            onChange={(e) => {
              const val = e.target.value;
              setProjectType(val);
              emitChange({ projectType: val });
            }}
            className="w-full min-w-0 max-w-full truncate text-xs font-bold text-primary bg-surface/50 border border-secondary/15 px-3 py-2.5 rounded-xl outline-none focus:border-primary"
          >
            <option value="">Todos los proyectos</option>
            {PROJECT_TYPES.map((pt) => (
              <option key={pt.value} value={pt.value}>
                {pt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Autocompletado de habilidades persistentes */}
        <div className="flex flex-col gap-1.5 text-left relative min-w-0">
          <label htmlFor="mm-filter-skills" className="text-[11px] font-bold text-neutral-gray uppercase tracking-wider">
            Habilidades (Catálogo Real)
          </label>
          <div className="relative">
            <input
              id="mm-filter-skills"
              type="text"
              value={skillInput}
              onChange={(e) => {
                setSkillInput(e.target.value);
                setShowSuggestions(true);
              }}
              onFocus={() => setShowSuggestions(true)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddSkill(skillInput);
                }
              }}
              placeholder="Ej. Python, Normas APA..."
              className="w-full text-xs font-medium text-primary bg-surface/50 border border-secondary/15 pl-3.5 pr-9 py-2.5 rounded-xl outline-none focus:ring-2 focus:ring-primary/10 focus:border-primary"
            />
            {skillInput ? (
              <button
                type="button"
                aria-label="Agregar habilidad al filtro"
                onClick={() => handleAddSkill(skillInput)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-neutral-gray hover:text-primary cursor-pointer"
              >
                <Search className="w-4 h-4" />
              </button>
            ) : (
              <Sparkles className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-gray/40 pointer-events-none" />
            )}
          </div>

          {showSuggestions && visibleSuggestions.length > 0 && (
            <div className="absolute top-[100%] left-0 w-full bg-white border border-secondary/15 rounded-xl mt-1 shadow-lg max-h-48 overflow-y-auto z-50">
              {visibleSuggestions.slice(0, 12).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleAddSkill(item.display_name)}
                  className="w-full px-3 py-2 text-left text-xs font-semibold text-primary hover:bg-primary/5 flex items-center justify-between cursor-pointer"
                >
                  <span>{item.display_name}</span>
                  <span className="text-[10px] text-neutral-gray">{item.category}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {skills.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-2 border-t border-secondary/10">
          {skills.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold bg-secondary/10 text-secondary border border-secondary/25"
            >
              {tag}
              <button
                type="button"
                aria-label={`Quitar filtro ${tag}`}
                onClick={() => handleRemoveSkill(tag)}
                className="hover:text-primary cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
