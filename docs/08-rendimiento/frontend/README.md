# Escalabilidad y Rendimiento de Laboratorio del Frontend (`apps/web`)

Este directorio documenta la evidencia cuantitativa de construcción estática, caché inmutable en CDN, compresión de imágenes en cliente (`Canvas → WebP`) y métricas de laboratorio por ruta de **Next.js 14.2.35 (`apps/web`)**, generada de manera automatizada mediante [`../../../scripts/audit-frontend-ux-perf.js`](../../../scripts/audit-frontend-ux-perf.js).

- **Evidencia JSON reproducible:** [`frontend-rendimiento-2026-12-14.json`](frontend-rendimiento-2026-12-14.json)
- **Evidencia complementaria de CDN en producción (`www.socialunsch.me`):** [`../../09-entrega-final/evidencias/dns-cdn-produccion-2026-12-14.json`](../../09-entrega-final/evidencias/dns-cdn-produccion-2026-12-14.json)

> [!IMPORTANT]
> **Distinción metodológica estricta (Laboratorio vs. Campo RUM):** Las métricas `TTFB`, `FCP`, `LCP` y `CLS` de este directorio provienen de una ejecución controlada de **laboratorio local** (`next start` en modo producción sobre `127.0.0.1` + Chromium headless vía `playwright-core` contra `apps/api`, PostgreSQL 15 y Redis 7 reales). **No constituyen telemetría RUM (*Real User Monitoring*) de campo**, la cual depende del ancho de banda móvil, latencia geográfica hacia Vercel/Render y heterogeneidad de dispositivos estudiantiles.

---

## 1. Arquitectura de escalabilidad del frontend bajo presupuesto cero

1. **Pre-renderizado 100 % estático (`Static ○`):** Las **13 rutas** de `apps/web` compilan como HTML y fragmentos JS/CSS estáticos sin funciones *Serverless* SSR por petición. Esto elimina por completo tiempos de cómputo de servidor en Vercel Hobby y permite absorber picos de lectura desde nodos de borde (*Edge CDN*).
2. **Caché inmutable de 1 año en `/_next/static/*`:** Verificado tanto en `next start` local como en `https://www.socialunsch.me/_next/static/*` con cabecera `Cache-Control: public, max-age=31536000, immutable` y compresión Brotli (`content-encoding: br`), logrando aciertos directos `x-vercel-cache: HIT` en el borde.
3. **Endurecimiento de cabeceras:** `poweredByHeader: false` en [`apps/web/next.config.mjs`](../../../apps/web/next.config.mjs) (`x-powered-by: null`), además de cabeceras de seguridad en [`apps/web/vercel.json`](../../../apps/web/vercel.json).
4. **Descarga computacional al cliente (*Client-Side Image Compression*):** [`apps/web/app/lib/image-optimizer.ts`](../../../apps/web/app/lib/image-optimizer.ts) redimensiona fotografías de alta resolución a un lado máximo de `1 600 px` y las transcodifica a `image/webp` (`calidad 0,80`) directamente en el navegador antes de transmitirlas a la API y a Supabase Storage, protegiendo simultáneamente la RAM de `512 MB` de Render Free y la cuota de `1 GB` de Supabase Free.

---

## 2. Tamaño de paquetes de producción (`next build`)

- **First Load JS compartido por todas las rutas:** **`87,3 kB`**

| Ruta | Tipo de generación | Peso propio de ruta | First Load JS total |
|---|---|---:|---:|
| `/` (Feed Principal + Campus Radar) | `Static` | `10,3 kB` | `123 kB` |
| `/_not-found` | `Static` | `873 B` | `88,2 kB` |
| `/login` | `Static` | `3,26 kB` | `121 kB` |
| `/register` | `Static` | `4,91 kB` | `123 kB` |
| `/radar` | `Static` | `9,03 kB` | `122 kB` |
| `/matchmaking` | `Static` | `13,1 kB` | `122 kB` |
| `/chat` | `Static` | `8,84 kB` | `118 kB` |
| `/marketplace` | `Static` | `9,47 kB` | `119 kB` |
| `/wiki-files` | `Static` | `9,03 kB` | `118 kB` |
| `/carpooling` | `Static` | `8,66 kB` | `118 kB` |
| `/settings` | `Static` | `8,12 kB` | `117 kB` |
| `/jobs` | `Static` | `8,24 kB` | `95,5 kB` |
| `/moderation` | `Static` | `6,55 kB` | `93,9 kB` |

---

## 3. Benchmark real de compresión de imágenes en navegador (`Canvas → WebP`)

Medido dentro de Chromium real sobre un lienzo PNG sintético de alta resolución (`2400 × 1800 px`):

| Métrica | Valor medido |
|---|---|
| Formato y dimensiones de entrada | `image/png` (`2400 × 1800 px`) |
| Peso original antes de optimizar | `4 245 070 bytes` (`4,05 MiB`) |
| Formato y dimensiones de salida | `image/webp` (`1600 × 1200 px`) |
| Peso optimizado listo para subida | `23 364 bytes` (`22,82 KiB`) |
| **Reducción neta de tráfico y almacenamiento** | **`-99,45 %`** |
| **Tiempo de cómputo en navegador del cliente** | **`107,1 ms`** (`~105 ms` promedio entre corridas) |

---

## 4. Métricas de laboratorio por pantalla (`1366 × 768`, `next start` producción)

| Ruta | Pantalla | TTFB (ms) | FCP (ms) | LCP (ms) | CLS | Nodos DOM | Peticiones API iniciales |
|---|---|---:|---:|---:|---:|---:|---:|
| `/login` | Inicio de Sesión | `4,6` | `372` | `372` | `0,0002` | `73` | `0` |
| `/register` | Registro Institucional | `2,7` | `132` | `132` | `0,0000` | `137` | `1` (`GET /catalogs`) |
| `/` | Feed Principal + Panel Radar | `14,0` | `104` | `232` | `0,1280` | `346` | `3` (`catalogs`, `radar/status`, `feed`) |
| `/radar` | Campus Radar | `3,0` | `200` | `624` | `0,0909` | `320` | `1` (`radar/status`) |
| `/matchmaking` | Matchmaking Académico | `2,9` | `148` | `224` | `0,0251` | `270` | `6` (`catalogs`, `profile/me`, `profiles`, `skills`, `matches`) |
| `/chat` | Mensajería Privada | `2,1` | `140` | `140` | `0,0128` | `134` | `1` (`chat/conversations`) |
| `/marketplace` | Marketplace Sancristobalino | `2,1` | `124` | `124` | `0,0262` | `181` | `1` (`marketplace`) |
| `/wiki-files` | Wiki-Banco de Archivos | `2,1` | `124` | `124` | `0,0205` | `208` | `2` (`catalogs`, `wiki/files`) |
| `/carpooling` | Ruta Sancristobalina | `2,3` | `124` | `124` | `0,0132` | `173` | `3` (`my/trips`, `my/bookings`, `carpooling`) |
| `/settings` | Ajustes (Preferencias Locales) | `2,0` | `132` | `132` | `0,0252` | `255` | `1` (`catalogs`) |
| `/jobs` | Job Board (Demostración) | `2,1` | `176` | `176` | `0,0243` | `495` | `0` |
| `/moderation` | Moderación (Prototipo Local) | `12,3` | `104` | `216` | `0,1217` | `275` | `0` |

### Oportunidades identificadas con honestidad técnica

1. **Deduplicación de consulta inicial en `/matchmaking`:** La pantalla y su barra de filtros disparan `GET /api/v1/matchmaking/skills` en paralelo al montar (`6` solicitudes iniciales en total). Un contexto compartido o caché en memoria del cliente reduciría la carga inicial de `/matchmaking` a `5` solicitudes.
2. **Estabilidad visual (`CLS`) en `/` (`0,1280`) y `/moderation` (`0,1217`):** Diez de las doce pantallas mantienen `CLS < 0,10` (umbral óptimo de Core Web Vitals); en `/` la hidratación asíncrona de tarjetas del feed después del esqueleto de carga genera un desplazamiento leve (`0,128`), mitigable reservando `min-height` fijo en el contenedor de tarjetas.

---

## 5. Reproducción

```powershell
node scripts/audit-frontend-ux-perf.js
```
