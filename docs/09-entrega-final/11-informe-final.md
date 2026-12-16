# 11 · Informe Técnico y Académico Final Consolidado — SOCIAL-UNSCH

- **Universidad:** Universidad Nacional de San Cristóbal de Huamanga (UNSCH)
- **Facultad:** Ingeniería de Minas, Geología y Civil — **Escuela Profesional:** Ingeniería de Sistemas
- **Asignatura:** Arquitectura de Software (`IS-488`) · **Docente:** Mg. Ing. Richard Zapata Casaverde
- **Estudiante:** Uriel Carlos Pillaca Rodríguez (`Código: 27222120`)
- **Dominio oficial:** https://www.socialunsch.me · **Backend / Swagger:** https://social-unsch.onrender.com/api/docs/
- **Versión:** `2.0 Corregida y verificada` (`2026-12-14`, rama `feat/final-academic-release-social-unsch`)

> **Nota editorial:** Este documento constituye la versión canónica en Markdown versionada en GitHub del informe académico corregido (`SOCIAL-UNSCH_Informe_Final_Corregido.docx` y `SOCIAL-UNSCH_Informe_Final_Corregido.pdf`, conservados localmente fuera de Git conforme a `.gitignore`). Para evitar duplicación innecesaria dentro del repositorio, sintetiza de forma estructurada los **16 criterios oficiales de calificación** y enlaza directamente a cada documento y archivo JSON de evidencia reproducible.

---

## Resumen Ejecutivo

**SOCIAL-UNSCH** es una plataforma web social, académica y colaborativa exclusiva para miembros con correo institucional `@unsch.edu.pe` de la Universidad Nacional de San Cristóbal de Huamanga. Construida como un monorepo TypeScript con **npm workspaces** (`4` aplicaciones y `3` paquetes compartidos) bajo una política estricta de **presupuesto operativo `0,00 USD`**, integra once capacidades persistentes de extremo a extremo: autenticación RS256 y términos (`Ley N° 29733`), catálogos institucionales cacheados en Redis, **Campus Radar** por consenso Lua, **Feed académico** enriquecido con imágenes comprimidas a WebP, **Matchmaking** por habilidades normalizadas, **Chat privado 1 a 1** con WebSocket en tiempo real, **Marketplace** en céntimos exactos o trueque, **Wiki-Files** con economía auditable de créditos, **Carpooling** con bloqueo pesimista contra sobreventa, **Medios/Storage privado** y observabilidad OpenAPI 3.0.3.

### Cifras Maestras Verificadas (`2026-12-14`)

| Indicador | Resultado Verificado | Evidencia en el Repositorio |
|---|---|---|
| **Dominio oficial, DNS y CDN (`P-33`)** | `https://www.socialunsch.me` (`TLSv1.3`, `308`, Brotli, `x-vercel-cache: HIT`, `0,00 USD` Año 1) | [`evidencias/dns-cdn-produccion-2026-12-14.json`](evidencias/dns-cdn-produccion-2026-12-14.json) |
| **Superficie de contratos API** | **`57` rutas y `72` operaciones HTTP** OpenAPI 3.0.3 + protocolo WebSocket `/ws/chat` | [`../api/openapi.json`](../api/openapi.json), [`../api/websocket-chat.md`](../api/websocket-chat.md) |
| **Especificaciones formales SDD (`P-32`)** | **`11 / 11` áreas funcionales (`100 %`, `SDD-01`..`SDD-11`)** en 17 dimensiones | [`../03-diseño-de-software/07-especificacion-sdd.md`](../03-diseño-de-software/07-especificacion-sdd.md) |
| **Suites y pruebas automatizadas** | **`85` suites y `909` pruebas — `100 %` en verde** (`53` E2E, `46` PG/Redis reales) | [`evidencias/resultados-pruebas-2026-12-14.json`](evidencias/resultados-pruebas-2026-12-14.json) |
| **Cobertura Jest (4 dimensiones)** | **`96,42 %` a `100 %`** en sentencias y **`>= 90,35 %`** en ramas en los 5 workspaces | [`05-pruebas-y-cobertura.md`](05-pruebas-y-cobertura.md) |
| **Auditoría UI/UX y Accesibilidad** | **`72 / 72` vistas aprobadas** (`12` rutas × `6` anchos `360..1920 px`, `0` desbordamientos) | [`06-validacion-ui-ux.md`](06-validacion-ui-ux.md) |
| **Caché Redis de catálogos (`P-23`, `P-30`)** | **`0` errores de arranque**; a `200 req/s`: **`-100 %` consultas y conexiones PG** (`15,0 → 0,0`) | [`../08-rendimiento/cache/README.md`](../08-rendimiento/cache/README.md) |
| **Escalabilidad PostgreSQL (`200 000` filas)** | **`25,749 → 0,992 ms` (`-96,15 %`)**, bloques `6 136 → 17`; **`34,7×`** en pool concurrente | [`../08-rendimiento/postgresql/README.md`](../08-rendimiento/postgresql/README.md) |
| **Escalabilidad Backend y Frontend** | `1 vs 2` instancias: **`+30,20 %` caudal (`1 758,40 req/s`)**; WebP cliente: **`-99,45 %`** peso | [`07-escalabilidad.md`](07-escalabilidad.md) |
| **Campaña Grafana k6** | **`9` fases + verificación `429`** con **`0` iteraciones descartadas** (100 % local aislado) | [`../08-rendimiento/k6/README.md`](../08-rendimiento/k6/README.md) |
| **CI/CD y Respaldos Cifrados (`P-31`)** | **`5` jobs CI** + `k6-load.yml` manual + respaldo `gzip` + **`AES-256-GCM`** (`SUNSCHBK`) | [`10-ci-cd-y-recuperacion.md`](10-ci-cd-y-recuperacion.md) |

---

## Desarrollo Síntesis por los 16 Criterios de Evaluación

### Criterio 01 · Identificación del problema y requerimientos (`CUMPLE`)
Resuelve la dispersión e inseguridad de canales informales en la UNSCH mediante validación institucional `@unsch.edu.pe` en doble capa (Zod + `CHECK` SQL), consentimiento verificable (`Ley N° 29733`), `15` historias de usuario, `23` requisitos funcionales (`RF-001`..`RF-023`) y `5` familias de atributos de calidad con escenarios medibles ([`docs/01-analisis-de-sistema/`](../01-analisis-de-sistema/03-requisitos-funcionales.md)).

### Criterio 02 · Análisis y diseño del sistema (`CUMPLE`)
Implementa un esquema relacional de `30` tablas y `35` índices en `11` migraciones versionadas con suma SHA-256, bloqueos transaccionales `SELECT ... FOR UPDATE`, representación monetaria exacta en céntimos enteros (`BIGINT`), idempotencia de cara al usuario, manejo uniforme de errores (`AppError`) y **10 diagramas de secuencia** completos ([`03-arquitectura-final.md`](03-arquitectura-final.md)).

### Criterio 03 · Arquitectura de bajo y alto nivel (`CUMPLE`)
Documentada en los **4 niveles del Modelo C4** ([`docs/04-modelo-c4/`](../04-modelo-c4/README.md)) y `12` ADRs. Opera en producción como **monolito modular** (`ADR-012`: `RADAR_MODE=local`, `FEED_MODE=local`) para evitar cascadas de arranque en frío en Render Free, manteniendo dominios extraídos puros (`@social-unsch/radar-domain`, `@social-unsch/feed-domain`), cuatro puertos hexagonales y fronteras vigiladas automáticamente por [`scripts/check-boundaries.js`](../../scripts/check-boundaries.js).

### Criterio 04 · Desarrollo basado en SDD (`CUMPLE`)
Se cerró al `100 %` el pendiente `P-32`: las **11 áreas funcionales (`SDD-01` a `SDD-11`)** cuentan con especificación formal en 17 apartados con criterios *Given/When/Then* y matriz completa de trazabilidad ([`07-especificacion-sdd.md`](../03-diseño-de-software/07-especificacion-sdd.md), [`04-especificaciones-sdd.md`](04-especificaciones-sdd.md)), sincronizada automáticamente con OpenAPI 3.0.3 (`npm run openapi:validate`).

### Criterio 05 · Pruebas unitarias e integración (`CUMPLE`)
Las **`85` suites y `909` pruebas** pasan al `100 %` en verde, cumpliendo cobertura `>= 90 %` en sentencias (`96,42 %`–`100 %`), ramas (`90,35 %`–`100 %`), funciones (`95,83 %`–`100 %`) y líneas (`97,03 %`–`100 %`), más `46` pruebas de integración contra contenedores PostgreSQL 15 y Redis 7 reales ([`05-pruebas-y-cobertura.md`](05-pruebas-y-cobertura.md)).

### Criterio 06 · Pruebas End-to-End (`CUMPLE`)
Cinco suites E2E (`53` pruebas) validan procesos compilados independientes, incluyendo **`12` trayectos multi-cuenta en navegador Chromium con Playwright** (`tests/browser/two-accounts.e2e.test.js`) con tres sesiones simultáneas, WebSocket `/ws/chat`, compresión WebP verificada por cabecera binaria `RIFF:WEBP` y el contenedor oficial `supabase/storage-api` ([`evidencias/e2e-capturas/`](evidencias/e2e-capturas/)).

### Criterio 07 · Interfaz, experiencia de usuario y accesibilidad (`CUMPLE`)
Tras corregir un defecto de especificidad de ancho en `Button.tsx` y etiquetado ARIA en `CampusRadar.tsx`, el auditor automatizado sobre Chromium verificó **`72/72` combinaciones** (`12` pantallas × `6` anchos de `360` a `1920 px`) con **`0` desbordamientos horizontales y `0` controles sin nombre accesible**. Nueve pantallas consumen la API real y tres vistas fuera de alcance muestran `PrototypeNotice` ([`06-validacion-ui-ux.md`](06-validacion-ui-ux.md)).

### Criterio 08 · Escalabilidad del Frontend y Backend (`CUMPLE`)
En frontend, las `13` rutas son estáticas (`87,3 kB` JS compartido) y el optimizador `Canvas → WebP` reduce una imagen de `4,05 MiB` a `22,82 KiB` (`-99,45 %` en `107,1 ms`). En backend, la comparación experimental de **`1` frente a `2` instancias locales** detrás de proxy inverso demostró un incremento de **`+30,20 %` en caudal (`1 350,55 → 1 758,40 req/s`)** y **`-23,0 %` en `p95` (`85,01 → 65,50 ms`)** al acompañar cómputo con conexiones SQL ([`07-escalabilidad.md`](07-escalabilidad.md)).

### Criterio 09 · Escalabilidad de Base de Datos (`CUMPLE`)
Evaluada con `EXPLAIN (ANALYZE, BUFFERS)` en `1k`, `10k`, `50k`, `100k` y `200k` filas sobre **7 dominios de consulta**. La migración `011_feed_scalability_index.sql` transformó el `Parallel Seq Scan + Sort` del Feed en `Index Scan`, reduciendo la mediana a `200k` filas de **`25,749 ms` a `0,992 ms` (`-96,15 %`, `6 136 → 17` bloques)** y acelerando **`34,7 veces`** (`629,59 → 18,17 ms`) una ráfaga de 50 lecturas concurrentes ([`../08-rendimiento/postgresql/README.md`](../08-rendimiento/postgresql/README.md)).

### Criterio 10 · Configuración de Dominio, DNS, HTTPS y CDN (`CUMPLE`)
Cerrado el pendiente `P-33`: **`https://www.socialunsch.me`** opera con Namecheap BasicDNS (`A` y `CNAME`), TLS 1.3 (`Let's Encrypt` y `Google Trust Services`), HSTS, redirecciones `308`, caché inmutable de 1 año en Vercel Edge CDN (`x-vercel-cache: HIT`) y CORS verificado hacia Render, a costo **`0,00 USD` en el primer año** mediante GitHub Student Developer Pack ([`08-dominio-dns-cdn.md`](08-dominio-dns-cdn.md)).

### Criterio 11 · Implementación de Caché (`CUMPLE`)
Distingue Redis como fuente primaria efímera en Radar frente a la caché *Cache-Aside* del catálogo (`TTL 300 s`, invalidación explícita, coalescencia *single-flight*, cortacircuitos y `GET /health/cache`). Eliminó al `100 %` los errores de arranque (`P-30`: `0` errores) y liberó el **`100 %` de las `11 786` consultas SQL y de las `15,0` conexiones del pool PostgreSQL** a `200 req/s` ([`09-cache-y-rendimiento.md`](09-cache-y-rendimiento.md)).

### Criterio 12 · Integración Continua, Despliegue Continuo y Respaldos (`CUMPLE`)
`.github/workflows/ci.yml` ejecuta **5 trabajos bloqueantes** (incluyendo `test:backup` y `test:browser:accounts`), complementados por `k6-load.yml` manual y CD automático en Vercel/Render. `scripts/backup-postgres.js` genera respaldos comprimidos y cifrados con **`AES-256-GCM`** (`SUNSCHBK`) con restauración verificada de las 11 migraciones y asistente de programación local segura (`P-31` resuelto, [`10-ci-cd-y-recuperacion.md`](10-ci-cd-y-recuperacion.md)).

### Criterio 13 · Pruebas de Carga con Grafana k6 (`CUMPLE`)
Ejecutada exclusivamente sobre `127.0.0.1` con guarda anti-producción, cubriendo **9 fases** (`humo`, `catálogos con/sin caché`, `mezcla 10/25/50/100 VU`, `pico corto 100 VU`, `recuperación 10 VU`) más verificación de `HTTP 429` (`15 OK / 10 limitadas / 0 errores 5xx`), con **`0` iteraciones descartadas** y reporte íntegro de la saturación a `50/100 VU` sin alterar umbrales ([`../08-rendimiento/k6/README.md`](../08-rendimiento/k6/README.md)).

### Criterio 14 · Código fuente y esquema de base de datos en GitHub (`CUMPLE`)
Código, contratos, 11 migraciones SQL y evidencias sanitizadas publicados de forma organizada en GitHub, con `.gitignore` endurecido y `0` credenciales o tokens expuestos ([`01-auditoria-y-sincronizacion.md`](01-auditoria-y-sincronizacion.md)).

### Criterio 15 · Informe técnico y académico final (`CUMPLE`)
Consolidado sin contradicciones en este paquete `docs/09-entrega-final/`, en la matriz oficial de 16 criterios ([`02-matriz-de-evaluacion.md`](02-matriz-de-evaluacion.md)) y en los documentos locales `SOCIAL-UNSCH_Informe_Final_Corregido.docx` y `.pdf`, manteniendo separación explícita entre mediciones históricas (`2026-12-10`) y vigentes (`2026-12-13` / `2026-12-14`).

### Criterio 16 · Presentación y defensa técnica (`EVALUACIÓN PRESENCIAL`)
Respaldado por la presentación visual en Canva (`https://canva.link/b26bvy2rx25ldmx`), el guion cronometrado de exposición y demostración en vivo a dos cuentas ([`12-guion-sustentacion.md`](12-guion-sustentacion.md)) y el banco de **28 preguntas y respuestas técnicas** ([`13-preguntas-y-respuestas.md`](13-preguntas-y-respuestas.md)).

---

## Conclusiones y Limitaciones Técnicas Honestas

1. **Coherencia verificada extremo a extremo:** cada afirmación arquitectónica o funcional del proyecto está respaldada por una compuerta automática en CI (`check:boundaries`, `openapi:validate`, `85` suites / `909` pruebas, `test:backup`) o por un archivo JSON reproducible de laboratorio.
2. **Operación sostenible a presupuesto `0,00 USD`:** las decisiones de `ADR-012` permiten mantener el sistema vivo y seguro en producción bajo el dominio oficial `www.socialunsch.me`, asumiendo con transparencia sus compromisos inherentes: arranque en frío de `~27–50 s` en Render Free tras inactividad, instancia única con despachador WebSocket y limitador de tasa en memoria, token JWT en `localStorage` por separación de orígenes, tres pantallas prototipo señalizadas (`PrototypeNotice`) y alcance local de las pruebas de Storage/emulación Chromium.

[← Volver al índice de entrega final](README.md)
