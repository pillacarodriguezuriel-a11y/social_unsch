<div align="center">

<img src="apps/web/public/images/logos/logo-social-unsch.svg" alt="SOCIAL-UNSCH" height="84" />

# SOCIAL-UNSCH

**La red social cooperativa, radar del campus en vivo y ecosistema académico exclusivo para la comunidad de la Universidad Nacional de San Cristóbal de Huamanga (UNSCH).**

[![Producción Web](https://img.shields.io/badge/Web_en_Vivo-socialunsch.me-5C0000?style=for-the-badge)](https://www.socialunsch.me)
[![Swagger API](https://img.shields.io/badge/OpenAPI_3.0-57_rutas_%C2%B7_72_ops-001586?style=for-the-badge)](https://social-unsch.onrender.com/api/docs)
[![Pruebas](https://img.shields.io/badge/Pruebas-909_en_verde_(85_suites)-1f7a3f?style=for-the-badge)](#calidad-pruebas-y-evidencias-verificables)
[![Cobertura](https://img.shields.io/badge/Cobertura_API-%E2%89%A5_90%25_(4_ejes)-2ea44f?style=for-the-badge)](#calidad-pruebas-y-evidencias-verificables)
[![Presupuesto](https://img.shields.io/badge/Operaci%C3%B3n-%240_USD_%2F_mes-A6665C?style=for-the-badge)](#arquitectura-y-decisiones-de-ingenier%C3%ADa)

[Explorar aplicación en vivo](https://www.socialunsch.me) · [Probar API en Swagger UI](https://social-unsch.onrender.com/api/docs) · [Estado de salud `/health/ready`](https://social-unsch.onrender.com/health/ready) · [Documentación de arquitectura](docs/README.md) · [Presentación del proyecto](https://canva.link/b26bvy2rx25ldmx)

</div>

---

## ¿Por qué explorar SOCIAL-UNSCH?

En la vida universitaria diaria de la UNSCH, la información crítica suele fragmentarse en decenas de grupos dispersos: *¿hay cola en el comedor?, ¿en qué piso de la Biblioteca Central quedan mesas libres?, ¿quién tiene apuntes de este curso?, ¿con quién armo grupo de tesis complementando habilidades reales?, ¿alguien sale en auto desde San Juan Bautista hacia la ciudad universitaria?*

**SOCIAL-UNSCH** reúne todas esas necesidades en una única plataforma verificada por correo institucional **`@unsch.edu.pe`**, construida con rigor de ingeniería de software: persistencia real multiusuario, mensajería instantánea por WebSocket, almacenamiento privado con inspección binaria de archivos, control de concurrencia transaccional en PostgreSQL, consenso efímero en Redis y operación sostenible a **costo cero (S/ 0 · 0 USD/mes)**.

> **Nota sobre arranque en frío:** la API corre en la capa gratuita de Render (`Render Free`). Si estuvo inactiva varios minutos, la primera petición puede tardar ~40–50 segundos en despertar la instancia; a partir de ahí responde en milisegundos.

---

## Enlaces públicos en vivo

| Recurso | Dirección | Qué puedes explorar |
|---|---|---|
| **Aplicación Web (Dominio oficial)** | https://www.socialunsch.me | Interfaz completa Next.js 14 conectada a producción (respaldo Vercel: https://social-unsch-lemon.vercel.app) |
| **Swagger UI interactivo** | https://social-unsch.onrender.com/api/docs | Explorador en vivo de las **57 rutas y 72 operaciones** documentadas |
| **Especificación OpenAPI 3.0.3** | https://social-unsch.onrender.com/api/openapi.json | Contrato JSON generado desde esquemas Zod ([copia versionada](docs/api/openapi.json)) |
| **Readiness de infraestructura** | https://social-unsch.onrender.com/health/ready | Estado real de PostgreSQL (Supabase) y Redis (Upstash) |
| **Métricas de caché de catálogos** | https://social-unsch.onrender.com/health/cache | Aciertos, fallos, estado del cortacircuitos y TTL en Redis |
| **Exposición / Defensa académica** | https://canva.link/b26bvy2rx25ldmx | Presentación visual de arquitectura, diseño y resultados |

---

## Recorrido guiado: explora el sistema por dentro en 3 minutos

Si entras con una cuenta institucional `@unsch.edu.pe` (o levantas el proyecto en local con dos cuentas de prueba siguiendo la [guía de demostración a dos cuentas](docs/funcionalidades/DESPLIEGUE_REVERSION_Y_DEMO_DOS_CUENTAS.md)), esto es todo lo que ocurre detrás de cada pantalla:

### 1. Inicio: Feed Comunitario + Panel Lateral Fijo
* **Lo que ves:** un muro académico filtrable por las **31 escuelas profesionales reales**, con visor ampliado accesible (`Escape`), edición/eliminación por autor, reacciones y comentarios persistentes, acompañado de un panel lateral derecho estático (**Campus Radar + Accesos Directos**) que te acompaña mientras recorres publicaciones.
* **Lo que pasa por dentro:** el navegador redimensiona y comprime tus fotografías a **WebP (<= 1600 px, <= 1 MB)** antes de subirlas; el backend reserva cuota bajo bloqueo transaccional (`pg_advisory_xact_lock`), inspecciona los **bytes mágicos** reales del binario (rechazando ejecutables, SVG o HTML disfrazados), guarda el objeto en un bucket privado de **Supabase Storage** y lo sirve mediante firmas temporales HMAC (`?sig=`). Además, `client_request_id` evita publicaciones duplicadas ante reintentos de red.

### 2. Campus Radar (Crowdsourcing en Tiempo Real)
* **Lo que ves:** estado actual del **Comedor Universitario**, **Rectorado**, aforo por pisos de la **Biblioteca Central** (Sótano a 3.er piso) y **Alertas del Campus** (pérdida de DNI/llaves, eventos culturales, suspensión de actividades).
* **Lo que pasa por dentro:** cada voto se procesa atómicamente en **Redis** mediante scripts Lua con ventana efímera (TTL de 15 minutos) y regla anti-ruido: un estado solo se consolida públicamente cuando alcanza **consenso de al menos 3 estudiantes distintos**.

### 3. Conexión Sancristobalina (Matchmaking Académico)
* **Lo que ves:** tarjetas de proyectos de tesis, investigación, cursos o círculos de estudio con habilidades ofrecidas/buscadas, catálogo con autocompletado y un indicador transparente de compatibilidad (o `"Información insuficiente"` cuando faltan habilidades declaradas).
* **Lo que pasa por dentro:** normalización Unicode/diacríticos que evita habilidades duplicadas (`"Estadística"` = `"estadistica"` conservando el nombre visible), cálculo de afinidad determinista en servidor y **privacidad estricta**: un interés unilateral jamás abre contacto; solo dos intereses recíprocos generan un único *match* (protegido contra carreras con índice `LEAST/GREATEST`) que habilita el canal privado.

### 4. Mensajería Privada 1 a 1 (`/chat` + WebSocket `/ws/chat`)
* **Lo que ves:** bandeja estilo Messenger con contador de no leídos, estados de envío/reintento, historial paginado por cursor, vista móvil adaptable, bloqueo bilateral y reporte.
* **Lo que pasa por dentro:** reglas de permiso diferenciadas según el **origen** de la conversación:
  * **Perfil / Inicio:** solicitud previa con introducción acotada hasta que el destinatario acepte.
  * **Matchmaking:** exige *match* mutuo activo verificado en servidor.
  * **Marketplace / Ruta Sancristobalina:** vincula el contexto del artículo o del viaje autorizado.
  El transporte combina persistencia inmediata en PostgreSQL antes del ACK, idempotencia por `client_message_id` y **WebSocket autenticado con RS256** que cierra automáticamente la sesión (`4401`) cuando expira el JWT, sin generar pings artificiales.

### 5. Wiki-Files (Banco Académico Cooperativo con Economía de Créditos)
* **Lo que ves:** repositorio académico organizado por facultad, escuela, ciclo, curso y tipo de material (`examen`, `apuntes`, `silabo`, `guia`, etc.) con balance y movimientos de créditos.
* **Lo que pasa por dentro:** lista blanca estricta de formatos académicos (<= 10 MB), cálculo de huella **SHA-256** para impedir auto-duplicados y evitar bonificaciones repetidas sin revelar la existencia de archivos privados de terceros, y descarga gobernada por un *trigger* transaccional e idempotente (`fn_process_file_download`) que evita cobros dobles en reintentos.

### 6. Marketplace Estudiantil
* **Lo que ves:** compra, venta o **trueque (`is_barter`)** de libros, calculadoras, materiales y equipos con entrega segura dentro de pabellones del campus, estados (`available`, `reserved`, `sold`) y botón directo para conversar con el vendedor.
* **Lo que pasa por dentro:** representación monetaria exacta en céntimos enteros (`price_cents BIGINT`, sin errores de punto flotante), hasta 4 fotos validadas con referencias `ON DELETE RESTRICT` y control estricto de propietario.

### 7. Ruta Sancristobalina (Carpooling Universitario)
* **Lo que ves:** rutas compartidas entre distritos de Ayacucho (San Juan Bautista, Carmen Alto, Jesús Nazareno, Andrés Avelino Cáceres, Ayacucho) y pabellones de la UNSCH, con gestión completa para conductor y pasajero.
* **Lo que pasa por dentro:** validación de zona horaria explícita, bloqueo de fila `SELECT ... FOR UPDATE` para impedir sobreventa cuando varios estudiantes compiten por el **último asiento**, rechazo de solicitudes en viajes vencidos o cerrados y restauración atómica del asiento si un pasajero cancela su reserva confirmada.

---

## Arquitectura y decisiones de ingeniería

```mermaid
flowchart LR
    U["Comunidad UNSCH<br/>Navegador Desktop / Móvil"]
    W["apps/web · Next.js 14<br/>Vercel Hobby<br/>www.socialunsch.me"]
    A["apps/api · Express + WS<br/>Render Free<br/>Monolito Modular"]
    PG[("PostgreSQL 16<br/>Supabase Free<br/>11 migraciones + RLS")]
    ST[("Supabase Storage<br/>Buckets privados<br/>media + wiki")]
    RD[("Redis<br/>Upstash Free<br/>Radar Lua + Caché Catálogos")]

    U -- "HTTPS / WSS" --> W
    W -- "REST /api/v1 + WSS /ws/chat<br/>JWT RS256" --> A
    A -- "Pool acotado (DB_POOL_MAX=15)" --> PG
    A -- "Service Role (solo servidor)" --> ST
    A -- "Consenso TTL 15m + Circuit Breaker" --> RD
```

### Estado real del despliegue ([ADR-012](docs/06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md))

SOCIAL-UNSCH opera en producción como una **API modular unificada** (`apps/api` con `RADAR_MODE=local` y `FEED_MODE=local`) acompañada de dos servicios independientes extraídos, consolidados y validados localmente (`apps/radar` y `apps/feed`):

| Pieza | Tecnología y rol | Estado actual |
|---|---|---|
| `apps/web` | Aplicación web Next.js 14, React 18 y Tailwind CSS v4 ([`vercel.json`](apps/web/vercel.json)) | **Desplegada en producción** (`www.socialunsch.me` · Vercel Hobby) |
| `apps/api` | API Express + WebSocket `/ws/chat`, Auth RS256, OpenAPI/Swagger, Rate Limit ([`render.yaml`](render.yaml)) | **Desplegada en producción** (`social-unsch.onrender.com` · Render Free) |
| `apps/radar` | Servicio independiente de Campus Radar sobre `@social-unsch/radar-domain` | Implementado y verificado en CI/E2E (**diferido en prod** por presupuesto 0 USD) |
| `apps/feed` | Servicio independiente de Feed sobre `@social-unsch/feed-domain` | Implementado y verificado en CI/E2E (**diferido en prod** por presupuesto 0 USD) |
| PostgreSQL | Datos relacionales (500 MB) con 11 migraciones incrementales | **Desplegado en producción** (Supabase Free Nano) |
| Storage | Buckets privados `social-unsch-media` y `social-unsch-wiki` (cuota preventiva 800 MB) | **Desplegado en producción** (Supabase Storage Free) |
| Redis | Estado efímero de Campus Radar + caché resiliente de catálogos | **Desplegado en producción** (Upstash Free) |

> **Transparencia arquitectónica:** por decisión deliberada ([ADR-012](docs/06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md)), mantener `RADAR_MODE=local` y `FEED_MODE=local` en Render Free evita arranques en frío encadenados y respeta las 750 horas-instancia mensuales gratuitas. Tampoco se presenta como "microservicios totalmente independientes", dado que `apps/feed` comparte PostgreSQL con la API ([propiedad de datos por dominio](docs/02-arquitectura-software/06-datos-y-propiedad-por-dominio.md#acceso-a-datos-de-los-servicios-extraídos)).

### Matriz funcional honesta (`57 rutas y 72 operaciones` en [`docs/api/openapi.json`](docs/api/openapi.json))

| Área funcional | Estado real en producción |
|---|---|
| Identidad institucional (`@unsch.edu.pe`), JWT RS256 (24 h), catálogos y aceptación obligatoria de términos (`ERR_TERMS_NOT_ACCEPTED`) | **Producción** — verificado end-to-end |
| Caché del catálogo institucional en Redis (TTL, invalidación y cortacircuitos en `/health/cache`) | **Producción** — resiliente ante caídas de Redis |
| Campus Radar (`@social-unsch/radar-domain`: comedor, biblioteca 4 niveles, rectorado y alertas) | **Producción** (modo local en `apps/api`; `apps/radar` validado en CI) |
| Feed comunitario (`@social-unsch/feed-domain` + `feed.extras`: hasta 4 imágenes, edición, borrado, reacciones y comentarios) | **Producción** (modo local en `apps/api`; paridad exacta con `apps/feed`) |
| Almacenamiento compartido (`/api/v1/media*`: cuotas por usuario/global, *magic bytes*, URLs firmadas, borrado seguro) | **Producción** — 6 operaciones sobre Supabase Storage privado |
| Matchmaking académico (`/api/v1/matchmaking*`: habilidades normalizadas, afinidad determinista, reciprocidad concurrente, bloqueo) | **Producción** — pantalla conectada y 11 operaciones |
| Chat privado 1 a 1 (`/api/v1/chat*` + `/ws/chat`: permisos por origen, cursor HTTP, idempotencia, bloqueo y reporte) | **Producción** — pantalla conectada y 11 operaciones + WebSocket |
| Marketplace estudiantil (`/api/v1/marketplace*`: precio en céntimos o trueque, fotos, estados, reporte y contacto por chat) | **Producción** — pantalla conectada y 6 operaciones |
| Wiki-Files (`/api/v1/wiki*`: lista blanca académica, SHA-256 y créditos transaccionales/idempotentes) | **Producción** — pantalla conectada y 7 operaciones |
| Ruta Sancristobalina (`/api/v1/carpooling*`: viajes con zona horaria, reserva sin sobreventa, confirmación, cancelación y cierre) | **Producción** — pantalla conectada y 11 operaciones |
| Bolsa de trabajo (*Job Board*), panel UI de moderación y ajustes extendidos | **Prototipos locales** etiquetados explícitamente con `PrototypeNotice` (fuera del alcance actual) |

---

## Bajo el capó: detalles para desarrolladores curiosos

* **Fronteras arquitectónicas verificadas en CI:** [`scripts/check-boundaries.js`](scripts/check-boundaries.js) bloquea cualquier importación ilegal entre `apps/web`, `apps/api`, `apps/radar`, `apps/feed` y `packages/*`.
* **Paridad estricta Express ↔ OpenAPI:** una prueba de integración recorre el router real de Express y falla si una sola ruta difiere de [`docs/api/openapi.json`](docs/api/openapi.json).
* **Seguridad por diseño:** claves asimétricas **RS256** (los servicios extraídos solo reciben clave pública), cabeceras `Helmet` con `Cross-Origin-Resource-Policy` selectivo para multimedia firmada, sanitización XSS, consultas SQL 100 % parametrizadas, *Row Level Security (RLS)* en Supabase y limitadores de tasa acotados en memoria (`maxEntries = 10_000`) para no agotar comandos de Upstash Free.
* **Cero datos falsos encubiertos:** sin porcentajes inventados, sin afirmaciones falsas de cifrado E2E ni antivirus inexistente, y sin etiquetas engañosas de *"conductor verificado"* cuando solo se validó el correo institucional.

---

## Estructura del monorepo

Monorepo gestionado con **npm workspaces** y un único `package-lock.json`:

| Ruta | Contenido |
|---|---|
| `apps/web` | Frontend Next.js 14 (`@social-unsch/web`), optimizador Canvas/WebP en cliente y diseño *Crimson Heritage* |
| `apps/api` | API modular Express + WebSocket (`@social-unsch/api`), migrador DDL con `pg_advisory_lock` y Swagger UI |
| `apps/radar` | Servicio HTTP independiente de Campus Radar (`@social-unsch/radar`) |
| `apps/feed` | Servicio HTTP independiente de Feed (`@social-unsch/feed`) |
| `packages/contracts` | Contratos Zod compartidos de Radar, Feed y errores estándar |
| `packages/radar-domain` | Lógica pura, repositorio y scripts Lua de Campus Radar |
| `packages/feed-domain` | Puertos, sanitización, servicio y manejadores HTTP puros del Feed |
| `scripts` | Verificador de límites, benchmarks, campaña de carga (`run-load-tests.js`), escalabilidad SQL (`db-scalability.js`) y backups (`backup-postgres.js`) |
| `tests/e2e` | Pruebas E2E con procesos compilados reales: Radar, Feed y flujo multiusuario de dos cuentas con Storage real (`two-accounts.e2e.test.js`) |
| `tests/load` | Banco de carga aislado con guiones **k6** (`k6/`) sobre pila Docker desechable |
| `docs` | Modelo C4 (niveles 1–4), SDD, ADRs, protocolos, métricas, rendimiento (`08-rendimiento/`) y entregables por sprint |

---

## Inicio rápido en local

### Requisitos previos
* **Node.js** `^20.14.0 || ^22.11.0 || ^24.0.0` y **npm** `>= 10.8.0`
* **PostgreSQL 16+** y **Redis 7+** (locales o mediante `docker-compose.yml`)

### 1. Instalar dependencias y configurar variables
```bash
npm ci
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
```
Consulta el detalle de cada variable (incluyendo claves RSA de desarrollo y cuotas de almacenamiento) en [Configuración y entornos](docs/05-despliegue-y-operacion/02-configuracion-y-entornos.md). En local, `STORAGE_DRIVER=memory` permite probar subidas sin depender de una cuenta externa de Supabase.

### 2. Preparar base de datos y catálogos oficiales UNSCH
```bash
npm run db:migrate          # Aplica migraciones DDL idempotentes (001 a 011)
npm run db:catalogs         # Sincroniza las 9 facultades, 31 escuelas y pabellones
npm run db:migrate:status   # Verifica estado y checksums SHA-256 del esquema
```
*(Opcional solo en entorno local)* Cargar datos demostrativos iniciales:
```bash
ALLOW_DEMO_SEED=true npm run db:seed:demo
```

### 3. Levantar el entorno de desarrollo
```bash
npm run dev:all             # Levanta API (http://localhost:3000) + Web (http://localhost:3001)
```
También puedes iniciarlos por separado con `npm run dev:backend` (`:3000`, Swagger en `http://localhost:3000/api/docs`) y `npm run dev:frontend` (`:3001`).

---

## Calidad, pruebas y evidencias verificables

El repositorio exige un umbral estricto de **cobertura global >= 90 % en las 4 dimensiones** (sentencias, ramas, funciones y líneas) en la API y valida contratos, límites arquitectónicos, infraestructura real en contenedores y navegador real Chromium:

```bash
# Verificación integral estática + unitaria + contratos + cobertura >= 90% + builds
npm run verify
npm run openapi:validate

# Suites contra PostgreSQL, Redis, Storage y Chromium reales (requieren Docker local)
npm run test:real
npm run test:real:feed
npm run test:e2e
npm run test:e2e:feed
npm run test:e2e:accounts
npm run test:browser
npm run test:browser:accounts
npm run test:backup

# Campañas aisladas de carga (k6) y escalabilidad SQL (EXPLAIN ANALYZE hasta 200k filas)
npm run load
npm run db:scalability
```

### Resumen verificado de suites automatizadas

Ejecución completa sobre pila local aislada (`2026-12-14`, Windows 11 / i5-12450H / Docker): **85 suites y 909 pruebas en verde**, `0` infracciones de límites y `57` rutas OpenAPI sincronizadas ([evidencia JSON](docs/09-entrega-final/evidencias/resultados-pruebas-2026-12-14.json)):

| Suite | Comando | Suites | Pruebas |
|---|---|---:|---:|
| Dominio de Radar (`@social-unsch/radar-domain`) | `npm run test:coverage` | 2 | 14 |
| Dominio de Feed (`@social-unsch/feed-domain`) | `npm run test:coverage` | 4 | 79 |
| API principal (unitarias, integración, contratos, OpenAPI, caché, WS) | `npm run test:coverage` | 43 | 564 |
| Servicio independiente Radar (`apps/radar`) | `npm run test:coverage` | 12 | 66 |
| Servicio independiente Feed (`apps/feed`) | `npm run test:coverage` | 5 | 59 |
| Componentes frontend (`apps/web`, Testing Library) | `npm run test:web` | 3 | 20 |
| API con PostgreSQL 15 y Redis 7 reales | `npm run test:real` | 7 | 43 |
| Pool de Feed con PostgreSQL 15 real | `npm run test:real:feed` | 1 | 3 |
| E2E HTTP de Radar (local, proxy y resiliencia) | `npm run test:e2e` | 1 | 14 |
| E2E HTTP de Feed y matriz de modos | `npm run test:e2e:feed` | 1 | 16 |
| E2E HTTP multiusuario (dos cuentas + Supabase Storage real) | `npm run test:e2e:accounts` | 1 | 7 |
| Trayectos críticos base en navegador Chromium | `npm run test:browser` | 1 | 4 |
| E2E multi-cuenta en navegador Chromium (3 cuentas + Storage + WS) | `npm run test:browser:accounts` | 1 | 12 |
| Reglas de límites arquitectónicos | `npm run test:boundaries` | 1 | 5 |
| Sonda operativa y cálculo de percentiles | `npm run test:operations` | 1 | 2 |
| Respaldo cifrado AES-256-GCM y restauración (11 migraciones) | `npm run test:backup` | 1 | 1 |
| **Total** | | **85** | **909** |

---

## Mapa de documentación

* **Entrega académica final (16 criterios IS-488):** [`docs/09-entrega-final/README.md`](docs/09-entrega-final/README.md) — [Matriz oficial de los 16 criterios](docs/09-entrega-final/02-matriz-de-evaluacion.md) · [Arquitectura C4 y 10 secuencias](docs/09-entrega-final/03-arquitectura-final.md) · [Especificaciones `SDD-01`..`SDD-11`](docs/03-diseño-de-software/07-especificacion-sdd.md) · [Guion de sustentación](docs/09-entrega-final/12-guion-sustentacion.md) · [28 preguntas y respuestas de defensa](docs/09-entrega-final/13-preguntas-y-respuestas.md).
* **Índice general de ingeniería:** [`docs/README.md`](docs/README.md) — análisis de requisitos, atributos de calidad, patrones de diseño, SDD y **Modelo C4 (niveles 1 a 4)**.
* **Funcionalidades multiusuario y operación:**
  * [Protocolo WebSocket del Chat (`/ws/chat`)](docs/api/websocket-chat.md) · [Detalle funcional WS](docs/funcionalidades/PROTOCOLO_WEBSOCKET_CHAT.md)
  * [Almacenamiento compartido, cuotas y permisos](docs/funcionalidades/ALMACENAMIENTO_CUOTAS_Y_PERMISOS.md)
  * [Dominio oficial, DNS, HTTPS y CDN (`socialunsch.me`)](docs/05-despliegue-y-operacion/05-dominio-dns-cdn.md)
  * [Despliegue, reversión y guía de demostración con dos cuentas](docs/funcionalidades/DESPLIEGUE_REVERSION_Y_DEMO_DOS_CUENTAS.md)
  * [Matriz de trazabilidad funcional](docs/funcionalidades/MATRIZ_TRAZABILIDAD.md)
* **Rendimiento y escalabilidad:** [`docs/08-rendimiento/README.md`](docs/08-rendimiento/README.md) — campañas reproducibles de [Grafana k6](docs/08-rendimiento/k6/README.md), [Caché Redis A/B](docs/08-rendimiento/cache/README.md), [PostgreSQL hasta 200 000 filas](docs/08-rendimiento/postgresql/README.md), [Backend 1 vs. 2 instancias](docs/08-rendimiento/backend/README.md) y [Laboratorio Frontend](docs/08-rendimiento/frontend/README.md).
* **Decisiones arquitectónicas (ADR):** [ADR-008 (Radar)](docs/06-decisiones-arquitectonicas/ADR-008-extraccion-radar-servicio-independiente.md) · [ADR-010 (Feed)](docs/06-decisiones-arquitectonicas/ADR-010-extraccion-feed-servicio-independiente.md) · [ADR-011 (Alcance de cierre)](docs/06-decisiones-arquitectonicas/ADR-011-cierre-de-la-migracion-y-alcance-final.md) · [ADR-012 (Release en capa gratuita)](docs/06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md).
* **Entregables académicos y evaluación:** [Entrega Sprint 3](docs/sprints/sprint-3/README.md) · [Mapa de despliegue](docs/05-despliegue-y-operacion/01-mapa-de-despliegue.md) · [Inventario de implementación](docs/07-evaluacion-y-evolucion/01-inventario-de-implementacion.md) · [Pendientes y evolución](docs/07-evaluacion-y-evolucion/08-pendientes.md).

---

## Autoría académica

Desarrollado en la **Escuela Profesional de Ingeniería de Sistemas** de la **Universidad Nacional de San Cristóbal de Huamanga (UNSCH)** — Ayacucho, Perú.
