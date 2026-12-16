# C1 · Contexto del sistema

**Pregunta:** ¿qué es SOCIAL-UNSCH, quién lo utiliza y con qué sistemas externos interactúa?
**Describe:** la realidad vigente en producción y en la rama de entrega final (`2026-12-14`), verificada mediante sondas de solo lectura sobre `https://www.socialunsch.me` y `https://social-unsch.onrender.com`.

> **Nota histórica:** la versión original de este documento (`2026-10-30`, commit `b763885`) reflejaba un estado previo en el que aún no existían el dominio oficial `socialunsch.me`, el almacenamiento de archivos en Supabase Storage ni la caché de catálogos en Redis. Esos tres elementos están hoy operativos o verificados de extremo a extremo.

## Propósito

SOCIAL-UNSCH es una plataforma web social, académica y colaborativa exclusiva para la comunidad de la Universidad Nacional de San Cristóbal de Huamanga (UNSCH). Reúne, con acceso restringido a cuentas `@unsch.edu.pe`, publicaciones académicas con fotografías optimizadas, estado del campus por consenso en tiempo casi real (**Campus Radar**), emparejamiento de proyectos (**Matchmaking**), mensajería privada 1 a 1 en tiempo real (**Chat + WebSocket**), compraventa y trueque estudiantil (**Marketplace**), repositorio de apuntes y exámenes con economía de créditos (**Wiki-Files**) y viajes compartidos (**Ruta Sancristobalina / Carpooling**).

**Límite del sistema:** incluye la aplicación web (`apps/web`), la API modular con WebSocket (`apps/api`), los servicios extraídos validados en CI (`apps/radar` y `apps/feed`) y las herramientas CLI de migración, catálogos y respaldos cifrados. Los proveedores de DNS, CDN, cómputo y almacenamiento son servicios externos gestionados bajo política de costo `0,00 USD`.

## Diagrama

```mermaid
flowchart TB
    EST(["Miembro de la comunidad UNSCH<br/>Estudiante, egresado o docente (@unsch.edu.pe)"])
    ADM(["Administrador<br/>Rol reservado en esquema; consola UI prototipo"])
    OPE(["Propietario y operador<br/>Despliegue, migraciones y respaldos AES-256-GCM"])

    SYS["SOCIAL-UNSCH<br/>Plataforma web social y académica universitaria<br/>https://www.socialunsch.me"]

    DNS["Namecheap BasicDNS<br/>Dominio oficial socialunsch.me<br/>(GitHub Student Developer Pack · 0,00 USD Año 1)"]
    CDN["Vercel Hobby + Edge CDN<br/>Alojamiento estático, TLS 1.3 y compresión Brotli"]
    RND["Render Free<br/>Ejecución Node.js HTTPS + WebSocket WSS"]
    PGS[("Supabase PostgreSQL Free<br/>Persistencia relacional (11 migraciones)")]
    STO[("Supabase Storage Free<br/>Buckets privados social-unsch-media y social-unsch-wiki")]
    RDS[("Upstash Redis Free<br/>Consenso efímero Radar + Caché de catálogos")]
    GH["GitHub + GitHub Actions<br/>Repositorio, 5 jobs CI y despliegue continuo"]

    EST -- "Usa desde navegador (HTTPS / WSS)" --> DNS
    ADM -- "Usa desde navegador (HTTPS)" --> DNS
    DNS -- "Registros A y CNAME" --> CDN
    CDN -- "Entrega interfaz Next.js" --> SYS
    RND -- "Ejecuta API y WebSocket" --> SYS
    SYS -- "SQL parametrizado (pg Pool max=15)" --> PGS
    SYS -- "API privada con service_role" --> STO
    SYS -- "Scripts Lua, pipelines y Cache-Aside" --> RDS
    OPE -- "Publica código y Pull Requests" --> GH
    OPE -- "Ejecuta migraciones y respaldos cifrados" --> PGS
    GH -- "Origen de despliegues automáticos" --> CDN
    GH -- "Origen de despliegues automáticos" --> RND
```

## Elementos

| Elemento | Tipo | Responsabilidad |
|---|---|---|
| Miembro de la comunidad (`student`, `alumnus`, `professor`) | Persona | Se registra con `@unsch.edu.pe`, acepta términos (`Ley N° 29733`), publica en el Feed, reporta en Campus Radar, hace match, chatea en privado, publica en Marketplace, comparte PDFs en Wiki-Files y reserva asientos en Carpooling |
| Administrador (`administrator`) | Persona | Rol bloqueado en el registro público (`400`); la consola `/moderation` permanece etiquetada como prototipo local (`PrototypeNotice`) |
| Propietario y operador | Persona | Mantiene el monorepo, supervisa GitHub Actions, aplica migraciones incrementales y ejecuta respaldos cifrados AES-256-GCM |
| SOCIAL-UNSCH | Sistema de software | Autentica institucionalmente y articula las 11 áreas funcionales con contratos OpenAPI 3.0.3 (`57` rutas / `72` operaciones) y WebSocket `/ws/chat` |
| Namecheap BasicDNS | Sistema externo | Resuelve `socialunsch.me` (`A -> 216.198.79.1`) y `www.socialunsch.me` (`CNAME -> 72e6ee34dba8e4ce.vercel-dns-017.com`) |
| Vercel Hobby + Edge CDN | Sistema externo | Compila `apps/web`, gestiona TLS 1.3 (`Let's Encrypt`), redirige `socialunsch.me -> www.socialunsch.me` (`308`) y distribuye activos inmutables en caché de borde |
| Render Free | Sistema externo | Ejecuta `apps/api` (`https://social-unsch.onrender.com`) con TLS 1.3 (`Google Trust Services`) |
| Supabase PostgreSQL | Sistema externo | Persiste usuarios, catálogos, feed, matchmaking, chat, marketplace, wiki, créditos, medios y carpooling |
| Supabase Storage | Sistema externo | Almacena objetos binarios verificados (imágenes WebP y documentos académicos) en buckets privados sin acceso anónimo directo |
| Upstash Redis | Sistema externo | Mantiene el estado efímero de Campus Radar (`TTL 15 min`) y la caché Cache-Aside de catálogos (`TTL 300 s`) |
| GitHub + GitHub Actions | Sistema externo | Aloja el código fuente y el esquema SQL, ejecuta las compuertas de calidad en CI y dispara despliegues hacia Vercel y Render |

El detalle de actores y roles está en [Actores](../01-analisis-de-sistema/01-actores.md).

## Estado de verificación de los sistemas externos (`2026-12-14`)

Evidencia completa registrada en [`dns-cdn-produccion-2026-12-14.json`](../09-entrega-final/evidencias/dns-cdn-produccion-2026-12-14.json) y [`05-dominio-dns-cdn.md`](../05-despliegue-y-operacion/05-dominio-dns-cdn.md).

| Sistema | Evidencia de solo lectura | Estado |
|---|---|---|
| Dominio `socialunsch.me` y DNS | Registros `NS`, `A` y `CNAME` resueltos públicamente; redirecciones `http -> https` y `apex -> www` con `308 Permanent Redirect` | **VERIFICADO EN PRODUCCIÓN** |
| Vercel Hobby + CDN | `https://www.socialunsch.me/login` responde `200` con `x-vercel-cache: HIT`, TLS 1.3, HSTS y `cache-control: public,max-age=31536000,immutable` en chunks estáticos | **VERIFICADO EN PRODUCCIÓN** |
| Render Free | `https://social-unsch.onrender.com/health/live` (`200`), `/health/ready` (`200`), `/api/docs/` (`200`) y CORS autorizado para `https://www.socialunsch.me` (`204`) | **VERIFICADO EN PRODUCCIÓN** |
| Supabase PostgreSQL | `/health/ready` informa `database: up` y `/api/v1/catalogs` sirve las 9 facultades y 31 escuelas | **VERIFICADO EN PRODUCCIÓN** |
| Upstash Redis | `/health/ready` informa `radar: up`; caché de catálogos y `/health/cache` verificados en la rama lista para despliegue al fusionar el PR | **VERIFICADO** (`2577b8a` en prod; `/health/cache` entra en este PR) |
| Supabase Storage | Integración completa verificada con `SupabaseStorageProvider` contra `supabase/storage-api` real en suites HTTP y Playwright multi-cuenta | **VERIFICADO EN INFRAESTRUCTURA REAL AISLADA** |
| GitHub y GitHub Actions | Repositorio público con flujo `ci.yml` de 5 trabajos y `k6-load.yml` manual | **VERIFICADO** |

## Lo que deliberadamente no existe en el contexto

- **Sistemas académicos internos de la UNSCH (SIMA / intranet):** no existe integración oficial; la pertenencia se valida por dominio `@unsch.edu.pe`.
- **Pasarela de pagos o cobros reales:** Marketplace coordina acuerdos presenciales o trueque dentro del campus, y Wiki-Files opera con créditos internos no monetarios.
- **Servidor SMTP o notificaciones push externas:** la comunicación en tiempo real ocurre dentro de la plataforma vía WebSocket (`/ws/chat`).

**Siguiente nivel:** [C2 · Contenedores actuales](Nivel2-DiagramadeContenedores.md)

[← Guía del modelo C4](README.md) · [← Índice](../README.md)
