-- Migración 009: Marketplace persistente (representación monetaria en centavos) y Wiki-Files con almacenamiento compartido y créditos idempotentes

-- 1. Tabla de artículos del Marketplace
CREATE TABLE IF NOT EXISTS marketplace_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    seller_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title VARCHAR(180) NOT NULL,
    description TEXT NOT NULL,
    category VARCHAR(60) NOT NULL CHECK (
        category IN ('Libros / Copias', 'Útiles de Escritorio', 'Herramientas / Equipos', 'Snacks / Comida', 'Otros')
    ),
    condition item_condition NOT NULL DEFAULT 'used',
    price_cents BIGINT CHECK (price_cents IS NULL OR price_cents >= 0),
    currency CHAR(3) NOT NULL DEFAULT 'PEN' CHECK (currency IN ('PEN', 'USD')),
    is_barter BOOLEAN NOT NULL DEFAULT false,
    delivery_location VARCHAR(140) NOT NULL,
    delivery_pavilion_code VARCHAR(10) REFERENCES campus_pavilions(code) ON DELETE SET NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'reserved', 'sold')),
    is_visible BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_marketplace_price_or_barter CHECK (
        (is_barter = true AND price_cents IS NULL)
        OR (is_barter = false AND price_cents IS NOT NULL AND price_cents > 0)
    )
);

CREATE INDEX IF NOT EXISTS idx_marketplace_items_browse
    ON marketplace_items (is_visible, status, category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_items_seller
    ON marketplace_items (seller_id, created_at DESC);

-- 2. Extensiones no destructivas para Wiki-Files (preserva academic_files, file_downloads y wiki_credits_log)
ALTER TABLE academic_files ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE academic_files ADD COLUMN IF NOT EXISTS faculty_id INTEGER REFERENCES faculties(id) ON DELETE SET NULL;
ALTER TABLE academic_files ADD COLUMN IF NOT EXISTS course_name VARCHAR(150);
ALTER TABLE academic_files ADD COLUMN IF NOT EXISTS material_type VARCHAR(40) NOT NULL DEFAULT 'apuntes'
    CHECK (material_type IN ('examen', 'practica', 'apuntes', 'guia', 'proyecto', 'libro', 'otro'));
ALTER TABLE academic_files ADD COLUMN IF NOT EXISTS media_object_id UUID REFERENCES media_objects(id) ON DELETE RESTRICT;
ALTER TABLE academic_files ADD COLUMN IF NOT EXISTS sha256_hash VARCHAR(64);
ALTER TABLE academic_files ADD COLUMN IF NOT EXISTS mime_type VARCHAR(120);
ALTER TABLE academic_files ADD COLUMN IF NOT EXISTS file_size_bytes BIGINT;
ALTER TABLE academic_files ADD COLUMN IF NOT EXISTS original_filename VARCHAR(255);
ALTER TABLE academic_files ADD COLUMN IF NOT EXISTS is_visible BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE academic_files ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_academic_files_browse
    ON academic_files (is_visible, status, faculty_id, school_id, academic_cycle, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_academic_files_sha256
    ON academic_files (sha256_hash) WHERE sha256_hash IS NOT NULL;

-- 3. Claves de idempotencia para descargas y ledger de créditos (evita doble cobro y doble premio ante reintentos)
ALTER TABLE file_downloads ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(100);
CREATE UNIQUE INDEX IF NOT EXISTS uq_file_downloads_idempotency
    ON file_downloads (downloader_id, file_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

ALTER TABLE wiki_credits_log ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(120);
CREATE UNIQUE INDEX IF NOT EXISTS uq_wiki_credits_log_idempotency
    ON wiki_credits_log (user_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

-- 4. Votos persistentes por usuario en archivos académicos
CREATE TABLE IF NOT EXISTS academic_file_votes (
    file_id UUID NOT NULL REFERENCES academic_files(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (file_id, user_id)
);
