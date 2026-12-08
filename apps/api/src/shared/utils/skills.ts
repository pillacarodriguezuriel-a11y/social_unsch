/**
 * Utilidades puras para normalización de habilidades y cálculo determinista de afinidad.
 * Preserva el nombre visible declarado mientras normaliza la clave para evitar duplicados
 * (tildes, mayúsculas y espacios redundantes).
 */

export interface NormalizedSkill {
  displayName: string;
  normalizedKey: string;
}

export type AffinityLevel = 'Alta' | 'Media' | 'Baja' | 'Información insuficiente';

export interface ProfileAffinityResult {
  affinity_score: number | null;
  affinity_level: AffinityLevel;
  affinity_explanation: string;
  matched_skills: string[];
  missing_skills: string[];
}

export const SKILL_NAME_MIN_LENGTH = 2;
export const SKILL_NAME_MAX_LENGTH = 60;
export const MAX_SKILLS_PER_LIST = 20;

/**
 * Limpia espacios redundantes preservando capitalización visible.
 */
export function cleanSkillDisplayName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

/**
 * Genera una clave canónica sin diacríticos, en minúsculas y con espacios simples.
 * Ejemplo: "  Diseño   Gráfico " -> "diseno grafico"
 */
export function normalizeSkillKey(raw: string): string {
  return cleanSkillDisplayName(raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Normaliza y deduplica una lista de habilidades preservando el primer nombre visible.
 */
export function deduplicateSkills(skills: string[]): NormalizedSkill[] {
  const seen = new Map<string, NormalizedSkill>();
  for (const raw of skills) {
    const displayName = cleanSkillDisplayName(raw);
    const normalizedKey = normalizeSkillKey(displayName);
    if (!displayName || !normalizedKey) continue;
    if (!seen.has(normalizedKey)) {
      seen.set(normalizedKey, { displayName, normalizedKey });
    }
  }
  return Array.from(seen.values());
}

/**
 * Calcula afinidad determinista entre las habilidades declaradas del usuario actual
 * y las de un perfil/proyecto objetivo. Nunca garantiza éxito ni compatibilidad personal.
 */
export function computeDeterministicAffinity(params: {
  viewerOffered: string[];
  viewerNeeded: string[];
  targetOffered: string[];
  targetNeeded: string[];
}): ProfileAffinityResult {
  const viewerOffered = deduplicateSkills(params.viewerOffered || []);
  const viewerNeeded = deduplicateSkills(params.viewerNeeded || []);
  const targetOffered = deduplicateSkills(params.targetOffered || []);
  const targetNeeded = deduplicateSkills(params.targetNeeded || []);

  const viewerOfferedKeys = new Set(viewerOffered.map((s) => s.normalizedKey));
  const targetOfferedKeys = new Set(targetOffered.map((s) => s.normalizedKey));

  const hasTargetNeeded = targetNeeded.length > 0 && viewerOffered.length > 0;
  const hasViewerNeeded = viewerNeeded.length > 0 && targetOffered.length > 0;
  const hasSharedOffered = viewerOffered.length > 0 && targetOffered.length > 0;

  if (!hasTargetNeeded && !hasViewerNeeded && !hasSharedOffered) {
    return {
      affinity_score: null,
      affinity_level: 'Información insuficiente',
      affinity_explanation:
        'Información insuficiente: completa tus habilidades declaradas o espera a que el perfil declare habilidades para estimar coincidencias.',
      matched_skills: [],
      missing_skills: targetNeeded.map((s) => s.displayName),
    };
  }

  const matchedMap = new Map<string, string>();
  const parts: number[] = [];
  const explanationSegments: string[] = [];

  if (hasTargetNeeded) {
    const matched = targetNeeded.filter((s) => viewerOfferedKeys.has(s.normalizedKey));
    matched.forEach((s) => matchedMap.set(s.normalizedKey, s.displayName));
    parts.push((matched.length / targetNeeded.length) * 100);
    explanationSegments.push(
      `cubres ${matched.length} de ${targetNeeded.length} habilidades requeridas por este perfil`
    );
  }

  if (hasViewerNeeded) {
    const matched = viewerNeeded.filter((s) => targetOfferedKeys.has(s.normalizedKey));
    matched.forEach((s) => matchedMap.set(s.normalizedKey, s.displayName));
    parts.push((matched.length / viewerNeeded.length) * 100);
    explanationSegments.push(
      `el perfil cubre ${matched.length} de ${viewerNeeded.length} habilidades que buscas`
    );
  }

  if (parts.length === 0 && hasSharedOffered) {
    const matched = targetOffered.filter((s) => viewerOfferedKeys.has(s.normalizedKey));
    matched.forEach((s) => matchedMap.set(s.normalizedKey, s.displayName));
    parts.push((matched.length / targetOffered.length) * 100);
    explanationSegments.push(
      `comparten ${matched.length} de ${targetOffered.length} habilidades declaradas en común`
    );
  }

  const rawScore = parts.reduce((acc, v) => acc + v, 0) / parts.length;
  const affinityScore = parseFloat(rawScore.toFixed(2));

  let affinityLevel: AffinityLevel = 'Baja';
  if (affinityScore >= 75.0) {
    affinityLevel = 'Alta';
  } else if (affinityScore >= 40.0) {
    affinityLevel = 'Media';
  }

  const missingSource = targetNeeded.length > 0 ? targetNeeded : targetOffered;
  const missingSkills = missingSource
    .filter((s) => !viewerOfferedKeys.has(s.normalizedKey))
    .map((s) => s.displayName);

  const matchedSkills = Array.from(matchedMap.values());
  const summary = explanationSegments.join(' y ');
  const affinityExplanation = `Estimación orientativa por habilidades declaradas: ${summary}. No garantiza compatibilidad personal ni éxito del proyecto.`;

  return {
    affinity_score: affinityScore,
    affinity_level: affinityLevel,
    affinity_explanation: affinityExplanation,
    matched_skills: matchedSkills,
    missing_skills: missingSkills,
  };
}
