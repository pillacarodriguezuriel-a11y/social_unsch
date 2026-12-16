# Dominios del sistema

> **Actualización de entrega final (`2026-12-14`):** Este documento ha sido sincronizado para incluir la totalidad de los dominios implementados e integrados en el monorepo (añadiendo **Chat Privado + WebSocket**, **Marketplace**, **Wiki-Files con economía de créditos**, **Medios y Storage privado** y la **Caché resiliente de catálogos**), conservando con precisión los límites reales de propiedad de datos y las decisiones de alcance de [ADR-011](../06-decisiones-arquitectonicas/ADR-011-cierre-de-la-migracion-y-alcance-final.md) y [ADR-012](../06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md).

Un **dominio** es un área del negocio universitario con reglas e invariantes propios. La tabla siguiente distingue el aislamiento de código existente hoy en el repositorio del grado real de independencia de sus almacenes de datos.

| Dominio | Qué resuelve | Módulos y paquetes vigentes | Datos y almacenamiento | Límite real | Estado de extracción |
|---|---|---|---|---|---|
| **Identidad y Catálogos** | Registro `@unsch.edu.pe`, autenticación RS256, términos (`Ley N° 29733`) y estructura académica oficial | `auth`, `users`, `catalogs`, `shared/cache` | `users`, `faculties`, `professional_schools`, `campus_pavilions` (PG) + `cache:catalogs:v1:*` (Redis) | Módulos sin importación cruzada; `users` es la entidad referenciada por los demás dominios | Permanece en `apps/api` |
| **Campus Radar** | Estado en vivo de servicios y pabellones por consenso de 3 votos | `radar` (`apps/api`), `packages/radar-domain`, `apps/radar` | Exclusivamente Redis (`radar:*`, `TTL 15 min`) | **Fuerte:** cero consultas SQL y cero acoplamiento con tablas de otros módulos | **Extraído en código y CI**; embebido en prod (`RADAR_MODE=local`, ADR-012) |
| **Comunidad · Feed** | Publicaciones académicas, fotografías adjuntas, reacciones y comentarios | `feed` (`apps/api`), `packages/feed-domain`, `apps/feed` | `feed_posts`, `feed_post_media`, `feed_reactions`, `feed_comments`; lee `users` y `media_objects` | **Parcial:** lógica de núcleo pura en paquete separado, pero comparte PostgreSQL y lee `users` | **Extraído en código y CI**; embebido en prod (`FEED_MODE=local`, ADR-012) |
| **Comunidad · Matchmaking** | Descubrimiento de compañeros por habilidades normalizadas y reciprocidad | `matchmaking` (`apps/api`) | `matchmaking_profiles`, `matchmaking_skills`, `matchmaking_interactions`, `matchmaking_matches`, `user_blocks` | Modular en código; `JOIN` con `users` | Permanece en `apps/api` (ADR-011) |
| **Mensajería Privada** | Conversaciones 1 a 1 gobernadas por origen y transporte WebSocket en tiempo real | `chat` (`apps/api`) + `/ws/chat` | `chat_conversations`, `chat_messages`, `chat_context_links`, `chat_reports` + `ChatRealtimeHub` en memoria | Modular en código; verifica precondiciones de match, artículo o viaje en PostgreSQL | Permanece en `apps/api` (ADR-011) |
| **Comercio Estudiantil · Marketplace** | Compraventa en céntimos exactos o trueque dentro del campus | `marketplace` (`apps/api`) | `marketplace_items`, `marketplace_item_media`, `marketplace_reports` | Modular en código; referencia `media_objects` (`ON DELETE RESTRICT`) y `users` | Permanece en `apps/api` (ADR-011) |
| **Recursos Académicos · Wiki-Files** | Repositorio de apuntes/exámenes con huella SHA-256 y economía auditable de créditos | `wiki` (`apps/api`) | `academic_files`, `file_downloads`, `wiki_credits_log`, `users.credits_balance` + bucket privado `social-unsch-wiki` | Modular en código; transacción atómica e idempotente sobre el saldo en `users` | Permanece en `apps/api` (ADR-011) |
| **Medios y Almacenamiento** | Cuotas por usuario/global, inspección de *magic bytes* y entrega por URLs firmadas HMAC | `media` (`apps/api`), `shared/storage` | `media_objects` (PG) + bucket privado `social-unsch-media` (Supabase Storage) | Puerto `StorageProvider` desacoplado; protege referencias desde Feed y Marketplace | Permanece en `apps/api` |
| **Movilidad · Carpooling** | Rutas compartidas hacia el campus y reserva transaccional sin sobreventa | `carpooling` (`apps/api`) | `carpooling_routes`, `carpooling_requests`; lee `users` y `professional_schools` | Modular en código; bloqueo `SELECT ... FOR UPDATE` en PostgreSQL | Permanece en `apps/api` (ADR-011) |

**Dos dominios extraídos a paquetes/servicios independientes, y ahí se cierra deliberadamente la extracción.** Radar y Feed cuentan con ejecutables propios (`apps/radar` y `apps/feed`) verificados en integración continua; el resto opera como módulos aislados dentro de `apps/api` conforme al [ADR-011](../06-decisiones-arquitectonicas/ADR-011-cierre-de-la-migracion-y-alcance-final.md).

La distinción técnica entre ambos dominios extraídos se mantiene intacta: **Radar alcanzó separación completa de datos** (opera solo sobre Redis), mientras que **Feed comparte la base PostgreSQL** con la API principal. Por ello el sistema se documenta con rigor como un **monolito modular con dominios extraídos selectivamente**, nunca como una arquitectura de microservicios puros.

## Áreas fuera del alcance de backend (prototipos declarados)

| Área | Situación actual |
|---|---|
| Moderación administrativa (`/moderation`) | Tablas SQL reservadas y pantalla UI con `PrototypeNotice` en `localStorage`; reportes de usuarios sí se persisten desde `chat` y `marketplace` |
| Bolsa de empleo (`/jobs`) y Ajustes extendidos (`/settings`) | Pantallas prototipo señalizadas explícitamente con `PrototypeNotice` |

## Relaciones de datos y verificación entre dominios

```mermaid
flowchart LR
    ID["Identidad y Catálogos<br/>(auth, users, catalogs)"]
    RA["Campus Radar<br/>(Redis exclusivo)"]
    FE["Feed Académico"]
    MA["Matchmaking"]
    CH["Chat Privado + WS"]
    MK["Marketplace"]
    WI["Wiki-Files + Créditos"]
    ME["Medios + Storage"]
    MO["Carpooling"]

    RA -. "Solo clave pública RS256" .-> ID
    FE & MA & CH & MK & MO -- "Lectura relacional de users" --> ID
    WI -- "Transacción atómica sobre credits_balance" --> ID
    FE & MK -- "Referencias protegidas a media_objects" --> ME
    CH -- "Verifica match, artículo o ruta autorizada" --> MA & MK & MO
```

Línea discontinua: verificación criptográfica del JWT sin compartir base de datos. Línea continua: integridad referencial dentro del mismo esquema PostgreSQL.

## Estado verificado de las fronteras arquitectónicas

| Regla / Límite | Estado | Evidencia automática |
|---|---|---|
| Módulos de `apps/api/src/modules/*` sin importaciones cruzadas | **IMPLEMENTADO** | Regla `modulos-aislados` en [`scripts/check-boundaries.js`](../../scripts/check-boundaries.js) |
| Radar sin acceso a PostgreSQL ni conexiones directas indebidas | **IMPLEMENTADO** | Reglas `radar-sin-conexiones`, `radar-sin-pg` y `radar-domain-puro` |
| Dominio de Feed puro, sin `express` ni `pg` en tiempo de ejecución | **IMPLEMENTADO** | Regla `feed-domain-puro` en [`scripts/check-boundaries.js`](../../scripts/check-boundaries.js) |
| Frontend aislado de la topología interna de servicios extraídos | **IMPLEMENTADO** | Prueba en [`scripts/check-boundaries.test.js`](../../scripts/check-boundaries.test.js) y caso 13 de `radar.e2e.test.js` |
| Paridad estricta entre rutas Express y contrato OpenAPI 3.0.3 | **IMPLEMENTADO** | `npm run openapi:validate` y `apps/api/tests/integration/openapi.test.ts` (`57` rutas / `72` operaciones) |
| Propiedad física de base de datos separada por cada dominio | **DIFERIDO / PROPUESTO** | Una única `DATABASE_URL` en Supabase Free ([Datos y propiedad por dominio](06-datos-y-propiedad-por-dominio.md)) |

Ver también: [Arquitectura final y 10 secuencias](../09-entrega-final/03-arquitectura-final.md) · [Especificaciones SDD-01 a SDD-11](../03-diseño-de-software/07-especificacion-sdd.md) · [Trazabilidad C4](../04-modelo-c4/07-trazabilidad-c4.md)

[← Índice](../README.md)
