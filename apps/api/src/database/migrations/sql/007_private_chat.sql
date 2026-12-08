-- Migración 007: Chat privado 1 a 1 persistente, contextos de permiso por origen, bloqueos y reportes

-- 1. Bloqueos entre usuarios (compartido por Chat y demás dominios)
CREATE TABLE IF NOT EXISTS user_blocks (
    blocker_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reason VARCHAR(200),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (blocker_id, blocked_id),
    CONSTRAINT chk_user_blocks_distinct CHECK (blocker_id <> blocked_id)
);

CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked ON user_blocks (blocked_id);

-- 2. Reportes de contenido o conducta (reutilizable en Chat, Marketplace y comunidad)
CREATE TABLE IF NOT EXISTS content_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reporter_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_type VARCHAR(30) NOT NULL CHECK (
        target_type IN ('conversation', 'chat_message', 'marketplace_item', 'wiki_file', 'user', 'feed_post')
    ),
    target_id UUID NOT NULL,
    reason VARCHAR(60) NOT NULL CHECK (
        reason IN ('harassment', 'spam', 'scam', 'inappropriate_content', 'impersonation', 'academic_fraud', 'other')
    ),
    details TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'dismissed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_content_reports_target ON content_reports (target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_content_reports_reporter ON content_reports (reporter_id, created_at DESC);

-- 3. Conversaciones 1 a 1 únicas por par ordenado (evita conversaciones duplicadas)
CREATE TABLE IF NOT EXISTS conversations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_low_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_high_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    last_message_at TIMESTAMPTZ,
    last_message_preview VARCHAR(160),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_conversations_distinct CHECK (user_low_id <> user_high_id),
    CONSTRAINT chk_conversations_ordered CHECK (user_low_id < user_high_id),
    CONSTRAINT uq_conversations_pair UNIQUE (user_low_id, user_high_id)
);

CREATE INDEX IF NOT EXISTS idx_conversations_last_msg ON conversations (last_message_at DESC NULLS LAST, updated_at DESC);

-- 4. Participantes y estado de lectura por conversación
CREATE TABLE IF NOT EXISTS conversation_participants (
    conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    last_read_at TIMESTAMPTZ,
    unread_count INTEGER NOT NULL DEFAULT 0 CHECK (unread_count >= 0),
    joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_conv_participants_user ON conversation_participants (user_id, unread_count);

-- 5. Contextos y permisos independientes por origen (profile, matchmaking, marketplace, carpooling)
CREATE TABLE IF NOT EXISTS conversation_contexts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    origin VARCHAR(30) NOT NULL CHECK (origin IN ('profile', 'matchmaking', 'marketplace', 'carpooling')),
    reference_id VARCHAR(100) NOT NULL DEFAULT '',
    requester_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipient_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'rejected', 'revoked')),
    intro_messages_used INTEGER NOT NULL DEFAULT 0 CHECK (intro_messages_used >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_conversation_context_key UNIQUE (conversation_id, origin, reference_id)
);

CREATE INDEX IF NOT EXISTS idx_conv_contexts_conv ON conversation_contexts (conversation_id, status);
CREATE INDEX IF NOT EXISTS idx_conv_contexts_requester_pending ON conversation_contexts (requester_id, status);

-- 6. Mensajes persistentes de texto con idempotencia por remitente y paginación por cursor
CREATE TABLE IF NOT EXISTS chat_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    origin VARCHAR(30) NOT NULL DEFAULT 'profile' CHECK (origin IN ('profile', 'matchmaking', 'marketplace', 'carpooling')),
    reference_id VARCHAR(100),
    body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
    client_message_id VARCHAR(100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_chat_messages_idempotency
    ON chat_messages (conversation_id, sender_id, client_message_id)
    WHERE client_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_chat_messages_cursor
    ON chat_messages (conversation_id, created_at DESC, id DESC);
