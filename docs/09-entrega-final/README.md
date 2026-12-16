# 09 · Paquete Consolidado de Entrega Académica Final — SOCIAL-UNSCH

- **Universidad:** Universidad Nacional de San Cristóbal de Huamanga (UNSCH)
- **Escuela Profesional:** Ingeniería de Sistemas
- **Asignatura:** Arquitectura de Software (`IS-488`)
- **Estudiante:** Uriel Carlos Pillaca Rodríguez (`Código: 27222120`)
- **Dominio oficial en producción:** https://www.socialunsch.me (`https://socialunsch.me` → `308`)
- **Backend y Swagger UI:** https://social-unsch.onrender.com · https://social-unsch.onrender.com/api/docs/
- **OpenAPI 3.0.3 (`57` rutas / `72` operaciones):** [`../api/openapi.json`](../api/openapi.json) · **WebSocket `/ws/chat`:** [`../api/websocket-chat.md`](../api/websocket-chat.md)
- **Presentación de sustentación (Canva):** https://canva.link/b26bvy2rx25ldmx
- **Fecha de consolidación:** `2026-12-14` · **Rama:** `feat/final-academic-release-social-unsch`

---

## 1. Índice de Entregables por Responsabilidad y Criterio

| Documento | Criterios de Evaluación Cubiertos | Resumen de Contenido Verificable |
|---|---|---|
| **[`01-auditoria-y-sincronizacion.md`](01-auditoria-y-sincronizacion.md)** | Transversal (`Fase 1`) | Diagnóstico raíz de discrepancias previas entre árbol local, `origin/main` (`eb05358`), informe v1.0 (`59d8913`) y producción (`2577b8a`), recuperación e inventario de reconciliación completa. |
| **[`02-matriz-de-evaluacion.md`](02-matriz-de-evaluacion.md)** | **Criterios `01` al `16`** | **Matriz maestra oficial de evaluación** con los 16 criterios, estados permitidos, explicación técnica, rutas de código y documentación, pruebas, resultados medidos, limitaciones, enlaces GitHub, guía de demostración y casilla de puntaje en blanco para el docente. |
| **[`03-arquitectura-final.md`](03-arquitectura-final.md)** | `02` Análisis y diseño · `03` Arquitectura | Modelo C4 completo (Niveles 1 a 4), diagrama de clases de Puertos y Adaptadores y los **10 diagramas de secuencia** validados en Mermaid compatible con GitHub. |
| **[`04-especificaciones-sdd.md`](04-especificaciones-sdd.md)** | `01` Requerimientos · `04` SDD (`P-32`) | Resumen ejecutivo y matriz completa de trazabilidad de las **11 especificaciones formales (`SDD-01` a `SDD-11`)** consolidadas en [`../03-diseño-de-software/07-especificacion-sdd.md`](../03-diseño-de-software/07-especificacion-sdd.md). |
| **[`05-pruebas-y-cobertura.md`](05-pruebas-y-cobertura.md)** | `05` Unitarias/Integración · `06` E2E | Resultados verificados de las **85 suites y 909 pruebas automatizadas (`100 %` en verde)**, cobertura `>= 90 %` en las 4 dimensiones y los 12 trayectos Playwright multi-cuenta con Supabase Storage real. |
| **[`06-validacion-ui-ux.md`](06-validacion-ui-ux.md)** | `07` Interfaz, UX y Accesibilidad | Auditoría automatizada en Chromium sobre **72/72 combinaciones** (`12` rutas × `6` resoluciones `360..1920 px`) con `0` desbordamientos y `0` controles sin etiqueta accesible. |
| **[`07-escalabilidad.md`](07-escalabilidad.md)** | `08` Escalabilidad App · `09` Base de Datos | Frontend estático + compresión `Canvas → WebP` (`-99,45 %`), experimento `1 vs 2` instancias de backend (`+30,20 %` en caudal) y PostgreSQL hasta `200 000` filas en 7 áreas (`-96,15 %` con migración `011`). |
| **[`08-dominio-dns-cdn.md`](08-dominio-dns-cdn.md)** | `10` Dominio, DNS, HTTPS y CDN (`P-33`) | Verificación de solo lectura de `https://www.socialunsch.me` (`0,00 USD` Año 1 vía GitHub Student Pack), Namecheap BasicDNS, TLS 1.3, redirecciones `308`, Vercel Edge CDN `HIT` y CORS. |
| **[`09-cache-y-rendimiento.md`](09-cache-y-rendimiento.md)** | `11` Caché Redis (`P-23`, `P-30`) · `13` k6 | Doble rol de Redis, *Cache-Aside* + *Single-Flight* + *Circuit Breaker* (`0` errores de arranque, `-100 %` conexiones PG a `200 req/s`) y campaña Grafana k6 de 9 fases con `0` iteraciones descartadas. |
| **[`10-ci-cd-y-recuperacion.md`](10-ci-cd-y-recuperacion.md)** | `12` CI/CD y Respaldos (`P-31`) · `14` GitHub | Pipeline bloqueante `ci.yml` de 5 trabajos, `k6-load.yml` manual, despliegue continuo Vercel/Render y respaldos cifrados **`AES-256-GCM`** (`SUNSCHBK`) con restauración automatizada. |
| **[`11-informe-final.md`](11-informe-final.md)** | `15` Informe Técnico y Académico Final | Versión íntegra en Markdown del informe académico corregido (espejo de `SOCIAL-UNSCH_Informe_Final_Corregido.docx` / `.pdf` generados localmente). |
| **[`12-guion-sustentacion.md`](12-guion-sustentacion.md)** | `16` Presentación y Defensa Técnica | Estructura de diapositivas para Canva, exposición de 15 minutos, demostración funcional en vivo de 5 minutos a dos navegadores y defensa extendida de 30 minutos. |
| **[`13-preguntas-y-respuestas.md`](13-preguntas-y-respuestas.md)** | `16` Presentación y Defensa Técnica | Banco de **28 preguntas y respuestas técnicas profundas** respaldadas por código real y mediciones reproducibles. |

---

## 2. Directorio de Evidencias Sanitizadas (`evidencias/`)

- [`evidencias/resultados-pruebas-2026-12-14.json`](evidencias/resultados-pruebas-2026-12-14.json) — Salida verificada de las 20 compuertas de calidad (`85` suites, `909` pruebas, cobertura 4 ejes y OpenAPI `57`/`72`).
- [`evidencias/dns-cdn-produccion-2026-12-14.json`](evidencias/dns-cdn-produccion-2026-12-14.json) — Registros DNS, cadena TLS 1.3, cabeceras Vercel CDN `MISS/HIT`, CORS y salud de Render.
- [`evidencias/e2e-capturas/`](evidencias/e2e-capturas/) — `9` capturas reales generadas por Playwright durante la suite multi-cuenta (`01` a `11`, sin tokens ni datos personales reales).
- [`evidencias/ui-ux/`](evidencias/ui-ux/) — `18` capturas multi-resolución (`360 px`, `768 px`, `1366 px`, `1920 px`) verificadas sin desbordamientos horizontales.
- [`../08-rendimiento/`](../08-rendimiento/README.md) — Evidencias JSON y gráficos PNG reproducibles de `k6/`, `cache/`, `postgresql/`, `backend/` y `frontend/`, más la línea base histórica del `2026-12-10` en `evidencias/`.

[← Volver a la documentación general](../README.md) · [← README principal del repositorio](../../README.md)
