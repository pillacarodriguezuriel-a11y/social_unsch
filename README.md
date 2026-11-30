# SOCIAL-UNSCH 🎓

**SOCIAL-UNSCH** es una plataforma de red social y banco de archivos académicos exclusiva y cooperativa diseñada para la comunidad universitaria de la **Universidad Nacional de San Cristóbal de Huamanga (UNSCH)**.

La plataforma está diseñada con una arquitectura moderna y robusta para mejorar la interacción entre estudiantes, centralizar recursos y ofrecer utilidades críticas de la vida universitaria en tiempo real.

---

## 📌 Estado actual y documentación

> Release académico gratuito vigente: [ADR-012](docs/06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md) (verificado al 2026-11-29). Última comprobación externa de producción: 2026-11-29 ([mapa de despliegue](docs/05-despliegue-y-operacion/01-mapa-de-despliegue.md)).

SOCIAL-UNSCH es una **API modular en producción** (`apps/api` con Radar y Feed alojados internamente) acompañada de servicios independientes implementados y validados localmente (`apps/radar` y `apps/feed`), bajo una arquitectura de presupuesto cero:

| Pieza | Qué es | Dónde está |
|---|---|---|
| `apps/web` | Aplicación web Next.js 14 ([`vercel.json`](apps/web/vercel.json)) | **Desplegada** (Vercel Hobby) |
| `apps/api` | API Express modular con Auth, Users, Catalogs, Radar, Feed, Matchmaking, Carpooling, OpenAPI y Swagger UI ([`render.yaml`](render.yaml)) | **Desplegada** (Render Free) |
| `apps/radar` | Servicio independiente de Campus Radar (Redis) | Implementado, consolidado y validado localmente (**sin desplegar**) |
| `apps/feed` | Servicio independiente del Feed (PostgreSQL) | Implementado, consolidado y validado localmente (**sin desplegar**) |
| PostgreSQL | Datos relacionales (500 MB) | **Desplegado** (Supabase Free Nano); compartido entre API y Feed |
| Redis | Estado efímero del radar | **Desplegado** (Upstash Free) |

Por decisión deliberada ([ADR-012](docs/06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md)), producción opera en modo local (`RADAR_MODE=local`, `FEED_MODE=local`, `TRUST_PROXY=1`, `DB_POOL_MAX=15`) para evitar arranques en frío encadenados y respetar la cuota mensual de 750 h-instancia compartidas en Render Free. La activación distribuida en producción queda **diferida** explícitamente.

**No es una arquitectura de microservicios independientes:** `apps/feed` comparte PostgreSQL con la API y lee la tabla `users` ([detalle](docs/02-arquitectura-software/06-datos-y-propiedad-por-dominio.md#acceso-a-datos-de-los-servicios-extraídos)).

| Área funcional | Estado |
|---|---|
| Registro, inicio de sesión, catálogos, aceptación de términos (`ERR_TERMS_NOT_ACCEPTED`) | Implementado y verificado end-to-end |
| Campus Radar | Implementado en `@social-unsch/radar-domain`. En producción corre en `apps/api`; `apps/radar` validado localmente |
| Feed de publicaciones | Implementado en `@social-unsch/feed-domain`. En producción corre en `apps/api`; `apps/feed` validado localmente |
| Matchmaking | Parcial: descubrir (`GET /profiles`), afinidad (`POST /score`) e interactuar (`POST /interact`) funcionan en API; tarjetas web muestran aviso demostrativo en habilidades |
| Carpooling | Parcial: API transaccional probada (`/api/v1/carpooling*`); pantalla web señalizada como vista previa en `localStorage` |
| Wiki-banco, moderación, marketplace, empleo, ajustes | Prototipos locales en `localStorage` con avisos explícitos (`PrototypeNotice`) en UI |

- **[Entrega Sprint 3 — Integración y Despliegue](docs/sprints/sprint-3/README.md)**: acceso rápido para la docente, URLs públicas verificadas, matriz de evidencias, despliegue gratuito (`0 USD`), flujo funcional y guion de demostración de 5 minutos.
- **[Documentación arquitectónica](docs/README.md)**: análisis, arquitectura, C4, SDD, despliegue, decisiones, OpenAPI y métricas.
- **[Especificación OpenAPI y Swagger UI](docs/api/openapi.json)**: especificación exportada en `docs/api/openapi.json`; con la API en ejecución (`npm run dev`), abrir Swagger UI en `http://localhost:3000/api/docs` y obtener el JSON en bruto desde `http://localhost:3000/api/openapi.json` (regenerar/validar con `npm run openapi:export` y `npm run openapi:validate`).
- [Inventario de implementación](docs/07-evaluacion-y-evolucion/01-inventario-de-implementacion.md) y [pendientes](docs/07-evaluacion-y-evolucion/08-pendientes.md).
- Decisiones arquitectónicas: [ADR-008 (Radar)](docs/06-decisiones-arquitectonicas/ADR-008-extraccion-radar-servicio-independiente.md), [ADR-010 (Feed)](docs/06-decisiones-arquitectonicas/ADR-010-extraccion-feed-servicio-independiente.md), [ADR-011](docs/06-decisiones-arquitectonicas/ADR-011-cierre-de-la-migracion-y-alcance-final.md) y [ADR-012 (Cierre gratuito)](docs/06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md).

### Estructura del repositorio

Monorepo con npm workspaces y lockfile único:

| Ruta | Contenido |
|---|---|
| `apps/web` | Aplicación web Next.js (`@social-unsch/web`) |
| `apps/api` | API Express (`@social-unsch/api`), OpenAPI/Swagger, rate limit, auth y modos local/proxy |
| `apps/radar` | Servicio independiente de Campus Radar (`@social-unsch/radar`) |
| `apps/feed` | Servicio independiente de Feed (`@social-unsch/feed`) |
| `packages/contracts` | Contratos compartidos de Radar, Feed y error (Zod) |
| `packages/radar-domain` | Dominio Radar compartido (validación estricta, servicio, Lua Redis y manejadores HTTP puros) |
| `packages/feed-domain` | Dominio Feed compartido (puertos, servicio, SQL y manejadores HTTP puros) |
| `scripts` | Límites arquitectónicos, benchmarks, sondas, respaldo (`backup-postgres.js`) y prueba de restauración (`test-backup-restore.js`) |
| `docs` | Documentación arquitectónica, OpenAPI JSON e informes |

---

## 🚀 Módulos y Características Principales

### 📡 1. Campus Radar (Crowdsourcing en Tiempo Real)
*   **Monitoreo de Afluencia**: Estado del comedor universitario y aforo por niveles de la Biblioteca Central (Sótano a 3er Piso) administrado mediante Redis con TTL de 15 minutos.
*   **Alertas del Campus**: Reporte de incidencias físicas (pérdida de DNI/llaves, eventos culturales, suspensión de clases) validados mediante un sistema de consenso crowdsourcing (mínimo 3 reportes coincidentes).

### 🤝 2. Conexión Sancristobalina (Matchmaking Académico)
*   **Algoritmo de Afinidad (UNSCH-301)**: Mide la compatibilidad de habilidades deseadas y ofrecidas para formar equipos de tesis, proyectos de curso, círculos de estudios o voluntariados.
*   **Búsqueda Curricular**: Filtros avanzados por facultades y un catálogo cerrado de tags organizados por áreas (Ingenierías, Salud, Sociales, Económicas).
*   **Privacidad (Ley N° 29733)**: Interacciones anonimizadas; la información de contacto y canales de chat solo se revelan ante un Match mutuo.

### 📁 3. Wiki-Banco de Archivos Académicos
*   **Economía de Créditos**: Descarga de exámenes, prácticas y apuntes del ciclo.
*   **Estructura Académica**: Organizado conforme a las 9 facultades y 31 escuelas profesionales oficiales de la UNSCH.

### 🚗 4. Ruta Sancristobalina (Carpooling)
*   **Rutas Seguras**: Publicación y reserva de asientos de vehículos particulares con validación obligatoria de distritos de origen (San Juan Bautista, Carmen Alto, etc.) y destino al campus.

### 🛡️ 5. Moderación Automática
*   **Filtros de Contenido**: Detección de acoso, spam político y ventas no autorizadas con supresión automática al alcanzar un umbral de reportes.

---

## 🛠️ Stack Tecnológico

*   **Frontend**: Next.js, React, TailwindCSS, Lucide Icons.
*   **Backend**: Node.js, Express, TypeScript, Zod.
*   **Persistencia**: PostgreSQL (Base de Datos relacional para usuarios, proyectos, publicaciones).
*   **Afluencia en Vivo**: Redis (Estructuras Hash y Sets para votaciones de radar eficientes y efímeras).
*   **Autenticación**: JSON Web Tokens (JWT) firmados con algoritmo asimétrico RS256 de 24h de duración.

---

## 💻 Configuración del Proyecto

### Requisitos Previos
*   **Node.js** 20.14+, 22.11+ o 24 (ver `engines`) y **npm** 10.8+
*   **PostgreSQL**
*   **Redis Server**

### Pasos para iniciar localmente

1.  **Instalar dependencias** (un solo lockfile para todo el monorepo) y crear los archivos de entorno a partir de las plantillas:
    ```bash
    npm ci
    cp apps/api/.env.example apps/api/.env
    cp apps/web/.env.example apps/web/.env.local
    ```
    Un `.env` existente en la raíz sigue funcionando para la API, por compatibilidad.
    Las variables se explican en [Configuración y entornos](docs/05-despliegue-y-operacion/02-configuracion-y-entornos.md).

2.  **Iniciar servicios de desarrollo**:
    La plataforma provee scripts integrados para levantar el entorno de desarrollo local:
    *   **Frontend**: `npm run dev:frontend` (corre en el puerto `3001`)
    *   **Backend**: `npm run dev:backend` (corre en el puerto `3000`)
    *   **Ambos a la vez**: `npm run dev:all` (`npm run dev` levanta solo el backend)

3.  **Gestión de Base de Datos y Catálogos**:
    *   **Evolución del Esquema (DDL Idempotente)**:
        ```bash
        npm run db:migrate
        ```
    *   **Sincronización de Catálogos Canónicos (Facultades, Escuelas, Pabellones)**:
        ```bash
        npm run db:catalogs
        ```
    *   **Estado de Migraciones**:
        ```bash
        npm run db:migrate:status
        ```
    *   **Carga de Datos Demo (Solo Local / Opcional)**:
        ```bash
        ALLOW_DEMO_SEED=true npm run db:seed:demo
        ```

4.  **Pruebas Automatizadas y Documentación API**:
    *   **Suite con dobles de prueba, contrato de Radar/Feed, OpenAPI y componentes web (umbral >= 90 %)**:
        ```bash
        npm test
        npm run test:coverage
        npm run openapi:validate
        ```
    *   **Verificación completa** (límites, tipos, cobertura, frontend y compilaciones):
        ```bash
        npm run verify
        ```
    *   **Suites con PostgreSQL y Redis reales en Docker** (API, pool de Feed, E2E HTTP, navegador Chromium y respaldo/restauración):
        ```bash
        npm run test:real
        npm run test:real:feed
        npm run test:e2e
        npm run test:e2e:feed
        npm run test:browser
        npm run test:backup
        ```
    *   **Swagger UI y OpenAPI en bruto**: al ejecutar `npm run dev` (o contra producción en `https://social-unsch.onrender.com`), abrir `GET /api/docs` para Swagger UI y `GET /api/openapi.json` para la especificación JSON sin secretos; exportar/validar offline con `npm run openapi:export` y `npm run openapi:validate`.

5.  **Compilación y salud**:
    *   `npm run build` (API), `npm run build:frontend` (web) o `npm run build:all`.
    *   `GET /health/live` y `GET /health/ready` en la API.
    *   Despliegue gratuito reproducible en [`render.yaml`](render.yaml) y [`apps/web/vercel.json`](apps/web/vercel.json) ([ADR-012](docs/06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md)).

---

## EXPOSICIÓN PARA DEFENDER EL CURSO
https://canva.link/b26bvy2rx25ldmx
