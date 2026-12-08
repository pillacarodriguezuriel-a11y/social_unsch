-- Migración 006: Catálogo persistente de habilidades, proyectos/perfiles completos y reciprocidad concurrente en Matchmaking

-- 1. Catálogo persistente de habilidades con clave normalizada única y nombre visible preservado
CREATE TABLE IF NOT EXISTS skills (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    display_name VARCHAR(80) NOT NULL,
    normalized_key VARCHAR(100) NOT NULL UNIQUE,
    category VARCHAR(80) NOT NULL DEFAULT 'General',
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_skills_normalized_key ON skills (normalized_key);

-- 2. Extender matchmaking_profiles para guardar perfil/proyecto completo, habilidades reales y disponibilidad
ALTER TABLE matchmaking_profiles ADD COLUMN IF NOT EXISTS title VARCHAR(200);
ALTER TABLE matchmaking_profiles ADD COLUMN IF NOT EXISTS availability VARCHAR(120);
ALTER TABLE matchmaking_profiles ADD COLUMN IF NOT EXISTS school_id INTEGER REFERENCES professional_schools(id) ON DELETE SET NULL;
ALTER TABLE matchmaking_profiles ADD COLUMN IF NOT EXISTS faculty_id INTEGER REFERENCES faculties(id) ON DELETE SET NULL;
ALTER TABLE matchmaking_profiles ADD COLUMN IF NOT EXISTS skills_offered TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE matchmaking_profiles ADD COLUMN IF NOT EXISTS skills_needed TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE matchmaking_profiles ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'closed'));
ALTER TABLE matchmaking_profiles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_matchmaking_profiles_discovery
    ON matchmaking_profiles (is_visible, status, faculty_id, school_id, project_type, created_at DESC);

-- 3. Extender matchmaking_projects con school_id y availability
ALTER TABLE matchmaking_projects ADD COLUMN IF NOT EXISTS school_id INTEGER REFERENCES professional_schools(id) ON DELETE SET NULL;
ALTER TABLE matchmaking_projects ADD COLUMN IF NOT EXISTS availability VARCHAR(120);

-- 4. Tabla de matches mutuos únicos por par de usuarios (garantiza unicidad bajo concurrencia)
CREATE TABLE IF NOT EXISTS matchmaking_matches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_low_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_high_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    chat_channel_id UUID NOT NULL DEFAULT gen_random_uuid(),
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'unmatched', 'blocked')),
    initiated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    closed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_matchmaking_matches_distinct CHECK (user_low_id <> user_high_id),
    CONSTRAINT chk_matchmaking_matches_ordered CHECK (user_low_id < user_high_id),
    CONSTRAINT uq_matchmaking_matches_pair UNIQUE (user_low_id, user_high_id)
);

CREATE INDEX IF NOT EXISTS idx_matchmaking_matches_user_low ON matchmaking_matches (user_low_id, status);
CREATE INDEX IF NOT EXISTS idx_matchmaking_matches_user_high ON matchmaking_matches (user_high_id, status);

-- 5. Semilla idempotente del catálogo inicial de habilidades académicas (no destructiva)
INSERT INTO skills (display_name, normalized_key, category)
VALUES
    ('Python', 'python', 'Tecnología'),
    ('TypeScript', 'typescript', 'Tecnología'),
    ('React', 'react', 'Tecnología'),
    ('SQL', 'sql', 'Tecnología'),
    ('Power BI', 'power bi', 'Tecnología'),
    ('Estadística', 'estadistica', 'Investigación'),
    ('Normas APA', 'normas apa', 'Investigación'),
    ('Investigación', 'investigacion', 'Investigación'),
    ('Redacción Académica', 'redaccion academica', 'Investigación'),
    ('AutoCAD', 'autocad', 'Ingeniería'),
    ('Diseño Gráfico', 'diseno grafico', 'Diseño'),
    ('UI/UX', 'ui/ux', 'Diseño'),
    ('Oratoria', 'oratoria', 'Comunicación'),
    ('Gestión de Proyectos', 'gestion de proyectos', 'Gestión'),
    ('Contabilidad', 'contabilidad', 'Gestión'),
    ('Derecho Penal', 'derecho penal', 'Ciencias Sociales'),
    ('Derecho Procesal', 'derecho procesal', 'Ciencias Sociales'),
    ('Biología Molecular', 'biologia molecular', 'Ciencias de la Salud'),
    ('Epidemiología', 'epidemiologia', 'Ciencias de la Salud'),
    ('Quechua', 'quechua', 'Idiomas')
ON CONFLICT (normalized_key) DO NOTHING;
