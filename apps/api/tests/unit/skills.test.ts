import {
  cleanSkillDisplayName,
  normalizeSkillKey,
  deduplicateSkills,
  computeDeterministicAffinity,
} from '../../src/shared/utils/skills';

describe('skills utilities', () => {
  it('cleans redundant spaces preserving visible display name', () => {
    expect(cleanSkillDisplayName('  Diseño   Gráfico  ')).toBe('Diseño Gráfico');
    expect(cleanSkillDisplayName('Node.js')).toBe('Node.js');
  });

  it('normalizes diacritics, case, and whitespace consistently', () => {
    expect(normalizeSkillKey('  Diseño   Gráfico ')).toBe('diseno grafico');
    expect(normalizeSkillKey('DISENO GRAFICO')).toBe('diseno grafico');
    expect(normalizeSkillKey('Estadística')).toBe('estadistica');
  });

  it('deduplicates skills by normalized key keeping first visible name', () => {
    const dedup = deduplicateSkills(['Diseño Gráfico', 'diseno grafico', '  ', 'Python', 'PYTHON']);
    expect(dedup).toEqual([
      { displayName: 'Diseño Gráfico', normalizedKey: 'diseno grafico' },
      { displayName: 'Python', normalizedKey: 'python' },
    ]);
  });

  it('returns Información insuficiente when neither side has enough declared skills', () => {
    const res = computeDeterministicAffinity({
      viewerOffered: [],
      viewerNeeded: [],
      targetOffered: ['Python'],
      targetNeeded: ['SQL'],
    });
    expect(res.affinity_score).toBeNull();
    expect(res.affinity_level).toBe('Información insuficiente');
    expect(res.affinity_explanation).toContain('Información insuficiente');
  });

  it('calculates bidirectional affinity deterministically without claiming guarantees', () => {
    const res = computeDeterministicAffinity({
      viewerOffered: ['Python', 'SQL'],
      viewerNeeded: ['Diseño Gráfico', 'React'],
      targetOffered: ['Diseno Grafico', 'AutoCAD'],
      targetNeeded: ['python', 'Estadística'],
    });
    // Viewer covers 1/2 of target needed (50%), target covers 1/2 of viewer needed (50%) -> 50% Media
    expect(res.affinity_score).toBe(50);
    expect(res.affinity_level).toBe('Media');
    expect(res.matched_skills).toEqual(expect.arrayContaining(['python', 'Diseño Gráfico']));
    expect(res.missing_skills).toEqual(['Estadística']);
    expect(res.affinity_explanation).toContain('No garantiza');
  });

  it('falls back to shared offered skills when neither side declares needed skills', () => {
    const res = computeDeterministicAffinity({
      viewerOffered: ['Python', 'SQL'],
      viewerNeeded: [],
      targetOffered: ['Python', 'SQL'],
      targetNeeded: [],
    });
    expect(res.affinity_score).toBe(100);
    expect(res.affinity_level).toBe('Alta');
  });

  it('calculates Baja level when overlap is below 40%', () => {
    const res = computeDeterministicAffinity({
      viewerOffered: ['Python'],
      viewerNeeded: [],
      targetOffered: [],
      targetNeeded: ['Python', 'SQL', 'React', 'Docker'],
    });
    expect(res.affinity_score).toBe(25);
    expect(res.affinity_level).toBe('Baja');
  });
});
