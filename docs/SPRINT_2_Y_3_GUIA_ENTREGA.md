# Guía de Entrega: Sprint 2 y Sprint 3 + Guion de Sustentación (5 minutos)

**Repositorio GitHub (público):** https://github.com/pillacarodriguezuriel-a11y/social_unsch  
**Rama principal verificada:** `main` (commit `a3dd94e`, fusión de `PR #13`)  
**Nota de acceso docente:** El repositorio es público (`private: false`). En caso de cambiarse a privado antes de la revisión, invitar como colaboradora a `Lizbeth.jaico@unsch.edu.pe` desde *Settings → Collaborators*.

---

## 1. Matriz de cumplimiento — Sprint 2 (Implementación y Validación)

| Actividad / Entregable del Sprint 2 | Dónde se evidencia en el proyecto |
|---|---|
| **1. Estilo arquitectónico** | Monolito modular en producción ([ADR-012](06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md)) con extracción validada en local para Radar (`@social-unsch/radar-domain`, `apps/radar`) y Feed (`@social-unsch/feed-domain`, `apps/feed`). Ver [Estilo arquitectónico](02-arquitectura-software/estilo-arquitectonico.md) |
| **2. Enfoque o patrón arquitectónico** | Arquitectura por capas con puertos/adaptadores e inversión de dependencias ([enfoque-arquitectonico.md](02-arquitectura-software/enfoque-arquitectonico.md) y [composition.ts](../apps/api/src/composition.ts)), verificada automáticamente con `npm run check:boundaries` |
| **3. Especificaciones SDD** | [07-especificacion-sdd.md](03-diseño-de-software/07-especificacion-sdd.md), junto con [04-flujos-principales.md](03-diseño-de-software/04-flujos-principales.md) y [05-reglas-de-negocio.md](03-diseño-de-software/05-reglas-de-negocio.md) |
| **4. API REST documentada con OpenAPI / Swagger** | **Desplegada en vivo:** [Swagger UI](https://social-unsch.onrender.com/api/docs/) · [JSON OpenAPI 3.0.3](https://social-unsch.onrender.com/api/openapi.json) · Archivo versionado [docs/api/openapi.json](api/openapi.json) (`18` rutas verificadas con `npm run openapi:validate`). Importable directamente en **Postman** vía URL o archivo JSON |
| **5. Análisis de BD y estrategia de caché** | PostgreSQL en Supabase Nano (`DB_POOL_MAX=15`, restricciones, índices únicos parciales y transacciones ACID en `carpooling`/`matchmaking`) y caché Redis en Upstash con TTL de 15 min (900 s), *pipelines* en lecturas, consenso atómico de 3 votos y limitador de tasa en memoria para ahorrar cuota ([06-datos-y-propiedad-por-dominio.md](02-arquitectura-software/06-datos-y-propiedad-por-dominio.md), [07-especificacion-sdd.md](03-diseño-de-software/07-especificacion-sdd.md)) |
| **6. Principios SOLID y patrones** | [principios-de-diseño.md](03-diseño-de-software/diseño-interno/principios-de-diseño.md) y [patrones-de-diseño.md](03-diseño-de-software/diseño-interno/patrones-de-diseño.md) (Repositorios, DI, Strategy/Adapter local-proxy, middlewares) |
| **7. Pruebas automatizadas Jest + CI/CD** | `npm run verify` ejecuta **709 pruebas** con umbral >= 90 % en los 4 ejes de todos los workspaces backend/dominio (`682` Jest backend + `20` Jest RTL web + `7` scripts), complementado con `test:real` (`38`), `test:real:feed` (`3`), `test:e2e` (`14`), `test:e2e:feed` (`16`) y `test:browser` (`4`). CI en verde: [46349289586](https://github.com/pillacarodriguezuriel-a11y/social_unsch/actions/runs/46349289586) |
| **8. Pruebas de calidad y carga (`benchmark` / `k6` / `Postman`)** | Escenarios `EC-01` a `EC-07+` cubiertos ([08-escenarios-atributos-calidad.md](01-analisis-de-sistema/08-escenarios-atributos-calidad.md)) y medidos con `scripts/benchmark-radar.js` y `scripts/benchmark-feed.js` ([06-metricas.md](07-evaluacion-y-evolucion/06-metricas.md)). **Aclaración importante sobre `k6` (2 000 VUs):** no se ejecuta contra Render Free / Supabase Free porque excede la capacidad de 0,1 CPU / 512 MB RAM y agotaría la cuota gratuita; si el docente solicita observar `k6`, debe ejecutarse únicamente contra `localhost` con Docker local activo |

---

## 2. Matriz de cumplimiento — Sprint 3 (Integración y Despliegue)

| Entregable del Sprint 3 | Evidencia verificada al 2026-11-29 |
|---|---|
| **1. Proyecto integrado y desplegado (URLs públicas)** | • **Frontend Web:** https://social-unsch-lemon.vercel.app (probado `/login` y `/register` en HTTP 200)<br>• **Backend API:** https://social-unsch.onrender.com (`GET /health/live` 200, `GET /health/ready` 200 `database: up, radar: up`)<br>• **Swagger UI:** https://social-unsch.onrender.com/api/docs/ y especificación https://social-unsch.onrender.com/api/openapi.json<br>• **Integración CORS verificada:** `GET /api/v1/catalogs` desde `Origin: https://social-unsch-lemon.vercel.app` responde `200` con `access-control-allow-origin` habilitado y datos reales de Supabase |
| **2. Plataformas de despliegue (capa gratuita `0 USD`)** | • **Vercel (Hobby):** alojamiento y build de Next.js (`apps/web`, [vercel.json](../apps/web/vercel.json))<br>• **Render (Free Web Service):** API Express unificada (`apps/api`, [render.yaml](../render.yaml), `RADAR_MODE=local`, `FEED_MODE=local`, `TRUST_PROXY=1`)<br>• **Supabase (Free Nano):** base de datos PostgreSQL (facultades, escuelas, usuarios, feed, matchmaking, carpooling)<br>• **Upstash (Free):** Redis gestionado para Campus Radar |
| **3. Documentación técnica actualizada** | [C4 Contenedores](04-modelo-c4/Nivel2-DiagramadeContenedores.md) · [Mapa de despliegue](05-despliegue-y-operacion/01-mapa-de-despliegue.md) · [Proceso de entrega](05-despliegue-y-operacion/03-proceso-de-entrega.md) · [Observabilidad y recuperación](05-despliegue-y-operacion/04-observabilidad-y-recuperacion.md) · [ADR-012](06-decisiones-arquitectonicas/ADR-012-release-academico-capa-gratuita.md) |
| **4. Repositorio Git actualizado** | Código, `render.yaml`, `apps/web/vercel.json`, `docker-compose.yml`, migraciones, scripts de respaldo/verificación y workflows de CI sincronizados en `main` |

---

## 3. Guion de presentación en vivo (máximo 5 minutos)

> **Consejo previo (importante por Render Free):** abrir `https://social-unsch.onrender.com/health/ready` y `https://social-unsch-lemon.vercel.app/login` **2 minutos antes de empezar** para evitar el arranque en frío (~17–33 s) durante la exposición.

- **0:00 – 0:45 · Contexto, arquitectura y plataformas (45 s)**  
  Mostrar brevemente [Nivel2-DiagramadeContenedores.md](04-modelo-c4/Nivel2-DiagramadeContenedores.md) o la pestaña de arquitectura: explicar que **SOCIAL-UNSCH** usa un enfoque modular por capas con presupuesto cero (`Vercel Hobby` para Next.js, `Render Free` para la API Express, `Supabase Free Nano` para PostgreSQL y `Upstash Free` para Redis), y por qué Radar y Feed operan internamente en producción (`ADR-012`) manteniendo paquetes desacoplados (`@social-unsch/radar-domain`, `@social-unsch/feed-domain`).
- **0:45 – 2:15 · Documentación OpenAPI/Swagger y Postman (1 min 30 s)**  
  Abrir `https://social-unsch.onrender.com/api/docs/`. Mostrar los grupos de endpoints implementados (`Auth`, `Users`, `Catalogs`, `Radar`, `Feed`, `Matchmaking`, `Carpooling`, `Health`), probar `GET /health/ready` (`database: up`, `radar: up`) y `GET /api/v1/catalogs` directamente desde *Try it out* (o mostrar `/api/openapi.json`), destacando la validación automática de contratos en CI.
- **2:15 – 3:45 · Flujo funcional integrado en producción (1 min 30 s)**  
  Abrir `https://social-unsch-lemon.vercel.app`.  
  1. Mostrar en `/register` o en la pestaña *Network* del navegador cómo el frontend en **Vercel** consume en tiempo real las facultades y escuelas desde **Render → Supabase** (`/api/v1/catalogs`).  
  2. Iniciar sesión con cuenta institucional `@unsch.edu.pe` (mostrando aceptación de términos respaldada por JWT en backend), publicar o consultar el **Feed** (persistencia en **Supabase**) y consultar/reportar en **Campus Radar** (estado consolidado desde **Upstash Redis**). Mencionar con honestidad que módulos aún etiquetados como `Demo UI` (`marketplace`, `jobs`, `wiki-files`, `moderation`) operan localmente mientras las 5 capacidades núcleo usan backend real.
- **3:45 – 5:00 · Repositorio Git, CI en GitHub Actions y cierre de calidad (1 min 15 s)**  
  Mostrar `https://github.com/pillacarodriguezuriel-a11y/social_unsch`:  
  1. Estructura del monorepo (`apps/`, `packages/`, `docs/`, `render.yaml`, `apps/web/vercel.json`).  
  2. Pestaña **Actions** con los **4 jobs en verde** de `main` (verificación estática/OpenAPI/cobertura >= 90 %, pruebas reales contra PG/Redis, E2E HTTP y pruebas en navegador Chromium).  
  3. Confirmar repositorio público y cierre dentro de los 5 minutos.
