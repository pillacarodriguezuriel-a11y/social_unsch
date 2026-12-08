-- Migración 008: Almacenamiento compartido (media_objects, media_references) y mejoras persistentes del Feed

-- 1. Metadatos de objetos de almacenamiento compartido (Feed, Marketplace, Wiki-Files)
CREATE TABLE IF NOT EXISTS media_objects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose VARCHAR(30) NOT NULL CHECK (purpose IN ('feed_image', 'marketplace_image', 'wiki_document')),
    bucket VARCHAR(80) NOT NULL,
    object_key VARCHAR(300) NOT NULL UNIQUE,
    original_filename VARCHAR(255) NOT NULL,
    mime_type VARCHAR(120) NOT NULL DEFAULT 'application/octet-stream',
    declared_size_bytes BIGINT NOT NULL CHECK (declared_size_bytes > 0),
    size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
    width INTEGER,
    height INTEGER,
    sha256_hash VARCHAR(64),
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'deleting', 'deleted', 'failed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finalized_at TIMESTAMPTZ,
    deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_media_objects_owner_status ON media_objects (owner_id, status);
CREATE INDEX IF NOT EXISTS idx_media_objects_status_created ON media_objects (status, created_at);
CREATE INDEX IF NOT EXISTS idx_media_objects_sha256 ON media_objects (sha256_hash) WHERE sha256_hash IS NOT NULL;

-- 2. Referencias de uso de objetos (impide borrar archivos aún referenciados)
CREATE TABLE IF NOT EXISTS media_references (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    media_object_id UUID NOT NULL REFERENCES media_objects(id) ON DELETE RESTRICT,
    resource_type VARCHAR(30) NOT NULL CHECK (resource_type IN ('feed_post', 'marketplace_item', 'wiki_file')),
    resource_id UUID NOT NULL,
    sort_order SMALLINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_media_reference UNIQUE (media_object_id, resource_type, resource_id)
);

CREATE INDEX IF NOT EXISTS idx_media_references_resource ON media_references (resource_type, resource_id, sort_order);

-- 3. Idempotencia en publicaciones del Feed (evita duplicados al reintentar tras timeout)
ALTER TABLE feed_posts ADD COLUMN IF NOT EXISTS client_request_id VARCHAR(100);
CREATE UNIQUE INDEX IF NOT EXISTS uq_feed_posts_idempotency
    ON feed_posts (user_id, client_request_id)
    WHERE client_request_id IS NOT NULL;

-- 4. Reacciones persistentes del Feed
CREATE TABLE IF NOT EXISTS feed_post_reactions (
    post_id UUID NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reaction VARCHAR(20) NOT NULL DEFAULT 'like' CHECK (reaction IN ('like')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (post_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_feed_post_reactions_post ON feed_post_reactions (post_id);

-- 5. Comentarios persistentes del Feed
CREATE TABLE IF NOT EXISTS feed_post_comments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    post_id UUID NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content TEXT NOT NULL CHECK (char_length(content) BETWEEN 1 AND 1000),
    is_visible BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_feed_post_comments_post ON feed_post_comments (post_id, created_at ASC);
