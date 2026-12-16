# 05 · Pruebas Automatizadas, Infraestructura Real y Cobertura

**Criterios evaluados:** `05. Pruebas unitarias e integración` y `06. Pruebas End-to-End`.

- **Evidencia JSON verificable:** [`evidencias/resultados-pruebas-2026-12-14.json`](evidencias/resultados-pruebas-2026-12-14.json)
- **Capturas sanitizadas de trayectos E2E en navegador:** [`evidencias/e2e-capturas/`](evidencias/e2e-capturas/)
- **Resultado global (`2026-12-14`):** **`85 / 85` suites aprobadas y `909 / 909` pruebas automatizadas en verde (`0` fallos, `0` pruebas omitidas, `0` rebajas de umbral)**.

---

## 1. Desglose Exacto de las 85 Suites y 909 Pruebas Automatizadas

| Nivel | Suite / Espacio de trabajo | Comando reproducible | Suites | Pruebas | Duración | Estado |
|---|---|---|---:|---:|---:|---|
| Dominio puro | `@social-unsch/radar-domain` | `npm run test:coverage -w @social-unsch/radar-domain` | `2` | `14` | `7,1 s` | **En verde** |
| Dominio puro | `@social-unsch/feed-domain` | `npm run test:coverage -w @social-unsch/feed-domain` | `4` | `79` | `4,4 s` | **En verde** |
| Unitarias, rutas y contratos | `@social-unsch/api` (incluye caché, WS y paridad OpenAPI) | `npm run test:coverage -w @social-unsch/api` | `43` | `564` | `10,6 s` | **En verde** |
| Servicio extraído | `@social-unsch/radar` | `npm run test:coverage -w @social-unsch/radar` | `12` | `66` | `3,1 s` | **En verde** |
| Servicio extraído | `@social-unsch/feed` | `npm run test:coverage -w @social-unsch/feed` | `5` | `59` | `2,3 s` | **En verde** |
| Componentes UI | `@social-unsch/web` (Jest + Testing Library) | `npm run test:web` | `3` | `20` | `7,4 s` | **En verde** |
| Infraestructura real | `@social-unsch/api` contra PostgreSQL 15 y Redis 7 en Docker | `npm run test:real` | `7` | `43` | `60,2 s` | **En verde** |
| Infraestructura real | `@social-unsch/feed` pool contra PostgreSQL 15 en Docker | `npm run test:real:feed` | `1` | `3` | `6,0 s` | **En verde** |
| E2E HTTP | Radar compilado (`local` y `proxy` + caída PG/Redis) | `npm run test:e2e` | `1` | `14` | `52,7 s` | **En verde** |
| E2E HTTP | Feed compilado (`local`, `proxy` y matriz `RADAR × FEED`) | `npm run test:e2e:feed` | `1` | `16` | `49,8 s` | **En verde** |
| E2E HTTP + Storage | Dos cuentas reales + `supabase/storage-api` en contenedor | `npm run test:e2e:accounts` | `1` | `7` | `41,2 s` | **En verde** |
| E2E Navegador | Trayectos críticos base en Chromium (`playwright-core`) | `npm run test:browser` | `1` | `4` | `60,5 s` | **En verde** |
| **E2E Navegador Multi-Cuenta** | **3 contextos Chromium + WebSocket + `supabase/storage-api`** | `npm run test:browser:accounts` | **`1`** | **`12`** | `86,3 s` | **En verde** |
| Gobernanza arquitectónica | Pruebas del verificador de fronteras (`check-boundaries`) | `npm run test:boundaries` | `1` | `5` | `0,8 s` | **En verde** |
| Operaciones | Sonda operativa y percentiles (`measurement.test.js`) | `npm run test:operations` | `1` | `2` | `1,3 s` | **En verde** |
| Recuperación | Respaldo cifrado `AES-256-GCM` y restauración (`11` migraciones) | `npm run test:backup` | `1` | `1` | `9,9 s` | **En verde** |
| **Total** | | | **`85`** | **`909`** | | **`100 %` en verde** |

> **Reconciliación exacta frente a las `886` pruebas (`82` suites) del informe del `2026-12-10`:** el incremento neto de **`+23` pruebas y `+3` suites** (`886 → 909`, `82 → 85`) proviene exactamente de: **`+7`** pruebas unitarias/integración de caché anti-estampida y observabilidad en `apps/api` (`557 → 564`), **`+3`** escenarios reales Redis/PG en `catalogs.cache.real.test.ts` (`40 → 43`, `+1` suite), **`+12`** trayectos multi-cuenta en navegador Chromium en `tests/browser/two-accounts.e2e.test.js` (`+1` suite) y **`+1`** verificación integral de respaldo cifrado `AES-256-GCM` en `test:backup` (`+1` suite).

---

## 2. Cobertura Verificada en las Cuatro Dimensiones (`Umbral >= 90 %`)

Ninguna configuración `coverageThreshold` de Jest fue debilitada. Todos los espacios de trabajo instrumentados superan el `90 %` exigido en cada uno de los cuatro ejes:

| Espacio de trabajo | Suites | Pruebas | Sentencias (`Statements`) | Ramas (`Branches`) | Funciones (`Functions`) | Líneas (`Lines`) | Cumple `>= 90 %` |
|---|---:|---:|---:|---:|---:|---:|---|
| `@social-unsch/radar-domain` | `2` | `14` | **`100,00 %`** | **`100,00 %`** | **`100,00 %`** | **`100,00 %`** | **Sí** |
| `@social-unsch/feed-domain` | `4` | `79` | **`98,93 %`** | **`95,94 %`** | **`100,00 %`** | **`100,00 %`** | **Sí** |
| `@social-unsch/api` | `43` | `564` | **`96,42 %`** | **`90,35 %`** | **`97,37 %`** | **`97,03 %`** | **Sí** |
| `@social-unsch/radar` | `12` | `66` | **`98,63 %`** | **`92,92 %`** | **`97,05 %`** | **`99,05 %`** | **Sí** |
| `@social-unsch/feed` | `5` | `59` | **`98,91 %`** | **`94,04 %`** | **`95,83 %`** | **`99,43 %`** | **Sí** |

---

## 3. Los 12 Trayectos E2E Multi-Cuenta en Navegador Real (`tests/browser/two-accounts.e2e.test.js`)

Ejecutados con **Playwright (`playwright-core`)** sobre **Chromium real** utilizando **tres contextos de navegador independientes** (Ana, Bruno y Carla), `apps/web` compilado (`next start`), `apps/api` compilado, PostgreSQL 15, Redis 7 y el contenedor oficial **`supabase/storage-api`**:

| # | Trayecto ejecutado | Validaciones positivas, negativas y de concurrencia | Captura de evidencia |
|---:|---|---|---|
| `01` | Registro institucional y catálogos | Carga real de escuelas desde PostgreSQL y bloqueo en UI/API de correo externo no `@unsch.edu.pe` | [`01-registro-institucional.png`](evidencias/e2e-capturas/01-registro-institucional.png) |
| `02` | Login y términos (`Ley N° 29733`) | Inicio de sesión y aceptación obligatoria con renovación de JWT en los 3 contextos aislados | — |
| `03` | Publicación y persistencia en Feed | Publicación por Ana, recarga completa de navegador y visibilidad inmediata desde la sesión de Bruno | [`03-feed-sincronizado-usuario-b.png`](evidencias/e2e-capturas/03-feed-sincronizado-usuario-b.png) |
| `04` | Consenso real en Campus Radar | Tres votos desde cuentas distintas (Ana, Bruno y Carla) sobre Rectorado hasta consolidar `Colapsado` en Redis | [`04-campus-radar-consenso.png`](evidencias/e2e-capturas/04-campus-radar-consenso.png) |
| `05` | Perfiles y skills en Matchmaking | Creación de perfiles y habilidades personalizadas normalizadas desde UI por Ana y Bruno | — |
| `06` | Match mutuo y habilitación de chat | Interés unilateral bloquea chat (`403 ERR_CHAT_MATCH_REQUIRED`); interés recíproco confirma match y abre conversación | [`06-match-mutuo-confirmado.png`](evidencias/e2e-capturas/06-match-mutuo-confirmado.png) |
| `07` | Chat WebSocket e idempotencia | Entrega en tiempo real por `/ws/chat`, persistencia tras reconexión y deduplicación por `client_message_id` (`deduplicated: true`) | [`07-chat-privado-persistente.png`](evidencias/e2e-capturas/07-chat-privado-persistente.png) |
| `08` | Compresión WebP y Supabase Storage | Rechazo de `.txt` inválido; redimensionado/compresión PNG `2000×1400 → WebP` en navegador, verificación binaria `RIFF:WEBP` en bucket privado, rechazo anónimo/`anon` (`>= 400`) y lectura firmada en Bruno | [`08-feed-imagen-webp-storage.png`](evidencias/e2e-capturas/08-feed-imagen-webp-storage.png) |
| `09` | Marketplace y contacto vendedor | Publicación de artículo por Ana y apertura contextualizada de conversación (`origin=marketplace`) desde Bruno | [`09-marketplace-catalogo.png`](evidencias/e2e-capturas/09-marketplace-catalogo.png) |
| `10` | Wiki-Files y economía de créditos | Subida de PDF real por Ana, rechazo `402` sin créditos en Bruno, aporte de Bruno (`+2 cr`), descarga (`-1 cr`) y re-descarga idempotente (`0 cr`) | [`10-wiki-files-economia-creditos.png`](evidencias/e2e-capturas/10-wiki-files-economia-creditos.png) |
| `11` | Carpooling y último asiento | Ruta de `1` asiento creada por Ana, reservas concurrentes de Bruno y Carla, confirmación transaccional para Bruno y bloqueo de sobreventa para Carla | [`11-carpooling-control-asientos.png`](evidencias/e2e-capturas/11-carpooling-control-asientos.png) |
| `12` | Aislamiento de privacidad en Chat | Carla (tercero autenticado no participante) es rechazada con `403 ERR_CHAT_FORBIDDEN` al intentar acceder al chat privado entre Ana y Bruno | — |

> **Delimitación honesta sobre Storage local frente a nube:** Las suites `test:e2e:accounts` y `test:browser:accounts` ejecutan el mismo `SupabaseStorageProvider` de producción contra un contenedor oficial autoalojado `supabase/storage-api` con buckets privados (`public: false`) y verificación de rechazo a lecturas sin credenciales o con clave `anon`. Como se documenta en todo el informe, dicho contenedor local no replica el motor de políticas RLS del panel alojado en la nube de Supabase.

[← Volver al índice de entrega final](README.md)
