# Dominio, Subdominio, DNS, TLS y CDN en Producción

Este documento registra la configuración real y verificada mediante sonda de solo lectura (`scripts/verify-dns-cdn-readonly.js`) del dominio oficial **`socialunsch.me`**, su subdominio canónico **`www.socialunsch.me`**, el certificado TLS 1.3, la distribución mediante **Vercel Edge CDN** y la política CORS del backend en **Render Free** (resolviendo el hallazgo `P-33` sin alterar registros DNS ni variables de producción).

- **Evidencia JSON reproducible:** [`../../09-entrega-final/evidencias/dns-cdn-produccion-2026-12-14.json`](../09-entrega-final/evidencias/dns-cdn-produccion-2026-12-14.json)
- **Script de verificación (solo lectura):** [`../../../scripts/verify-dns-cdn-readonly.js`](../../scripts/verify-dns-cdn-readonly.js)

---

## 1. Adquisición del dominio bajo política de presupuesto cero

| Atributo | Valor verificado |
|---|---|
| Dominio raíz | `socialunsch.me` |
| Subdominio canónico de producción | `https://www.socialunsch.me` |
| Dominio de respaldo del proveedor | `https://social-unsch-lemon.vercel.app` |
| Registrador | Namecheap (`Namecheap BasicDNS`) |
| Modalidad de adquisición (Año 1) | **0,00 USD (S/ 0)** mediante **GitHub Student Developer Pack + Namecheap for Education** |
| Vigencia verificada en panel | `2026-12-11` al `2027-12-12` (incluye protección WHOIS *WithheldforPrivacy* sin costo) |
| Renovación automática (`Auto-Renew`) | **Desactivada (`OFF`)** para evitar cobros futuros no autorizados (la tarifa estándar referencial de renovación de `.me` en Namecheap tras el primer año estudiantil ronda 18–24 USD/año si en el futuro se decidiera renovar comercialmente) |
| Servidores de nombres (`NS`) | `dns1.registrar-servers.com`, `dns2.registrar-servers.com` |

---

## 2. Arquitectura de resolución DNS, redirección canónica y CDN

```mermaid
flowchart LR
    U(["Navegador de Usuario UNSCH"])
    DNS["Namecheap BasicDNS<br/>dns1 / dns2.registrar-servers.com"]
    EDGE["Vercel Edge Network CDN<br/>TLS 1.3 Let's Encrypt + Brotli"]
    STATIC["Activos /_next/static/*<br/>Cache-Control: immutable 1 año"]
    APP["Frontend Next.js 14<br/>https://www.socialunsch.me"]
    CF["Cloudflare Edge (Render)<br/>TLS 1.3 Google Trust Services"]
    API["API Modular Express<br/>https://social-unsch.onrender.com"]
    PG[("Supabase PostgreSQL")]
    RD[("Upstash Redis")]

    U -- "1. Consulta DNS A / CNAME" --> DNS
    U -- "2. GET https://socialunsch.me" --> EDGE
    EDGE -- "308 Permanent Redirect" --> APP
    U -- "3. GET https://www.socialunsch.me" --> EDGE
    EDGE -- "x-vercel-cache: HIT" --> APP
    EDGE -- "x-vercel-cache: HIT" --> STATIC
    U -- "4. HTTPS REST + WSS (/ws/chat)<br/>CORS: Origin https://www.socialunsch.me" --> CF
    CF --> API
    API --> PG
    API --> RD
```

---

## 3. Registros DNS públicos verificados (`2026-12-14`)

Consultados contra resolutores públicos autoritativos (`1.1.1.1` y `8.8.8.8`):

| Hostname | Tipo | Valor resuelto | Propósito arquitectónico |
|---|---|---|---|
| `socialunsch.me` | `NS` | `dns1.registrar-servers.com`, `dns2.registrar-servers.com` | Zona DNS autoritativa en Namecheap BasicDNS |
| `socialunsch.me` | `A` | `216.198.79.1` | Anycast IPv4 de Vercel para el ápice (`@`), encargado de emitir `308` hacia `www` |
| `www.socialunsch.me` | `CNAME` | `72e6ee34dba8e4ce.vercel-dns-017.com` | Registro canónico dedicado de Vercel Edge CDN (resuelve a `64.29.17.65`, `216.198.79.65`) |
| `social-unsch-lemon.vercel.app` | `A` | `216.198.79.195`, `64.29.17.195` | Subdominio predeterminado de Vercel conservado como respaldo operativo |
| `social-unsch.onrender.com` | `CNAME` | `gcp-us-west1-1.origin.onrender.com` | Punto de entrada gestionado de Render detrás de Cloudflare (`216.24.57.16`, `216.24.57.18`) |

---

## 4. Verificación de certificados TLS 1.3 y seguridad de transporte

| Endpoint | Protocolo | Autoridad emisora (CA) | SAN (`Subject Alternative Name`) | Vigencia verificada | Cabecera HSTS |
|---|---|---|---|---|---|
| `https://socialunsch.me` | `TLSv1.3` | Let's Encrypt (`YE2`) | `DNS:socialunsch.me` | `2026-12-12` → `2027-03-12` | `max-age=63072000` (2 años) |
| `https://www.socialunsch.me` | `TLSv1.3` | Let's Encrypt (`YE1`) | `DNS:www.socialunsch.me` | `2026-12-12` → `2027-03-12` | `max-age=63072000` (2 años) |
| `https://social-unsch.onrender.com` | `TLSv1.3` | Google Trust Services (`WE1`) | `DNS:onrender.com, DNS:*.onrender.com` | `2026-11-19` → `2027-02-17` | `max-age=15552000; includeSubDomains` |

Todos los certificados superaron la validación criptográfica estricta (`authorized: true`) en Node.js TLS.

---

## 5. Cadena de redirecciones HTTP/HTTPS y comportamiento real de CDN

| Petición verificada | Estado HTTP | Cabeceras clave observadas | Interpretación técnica |
|---|---|---|---|
| `GET http://socialunsch.me/` | `308` | `Location: https://socialunsch.me/` | Elevación obligatoria de HTTP en texto plano a HTTPS |
| `GET https://socialunsch.me/` | `308` | `Location: https://www.socialunsch.me/`, `Strict-Transport-Security: max-age=63072000` | Consolidación canónica del dominio raíz en `www.socialunsch.me` evitando duplicidad de origen (`localStorage`/CORS) |
| `GET http://www.socialunsch.me/` | `308` | `Location: https://www.socialunsch.me/` | Elevación directa a HTTPS en el subdominio oficial |
| `GET https://www.socialunsch.me/login` | `200` | `x-vercel-cache: HIT`, `content-encoding: br`, `cache-control: public, max-age=0, must-revalidate` | Página estática pre-renderizada servida directamente desde el nodo de borde de Vercel con compresión Brotli y revalidación instantánea tras cada despliegue |
| `HEAD https://www.socialunsch.me/_next/static/chunks/webpack-5e131d9fba27a5e7.js` | `200` | 1.ª consulta: `x-vercel-cache: MISS` → 2.ª consulta: `x-vercel-cache: HIT`, `cache-control: public,max-age=31536000,immutable`, `content-encoding: br` | Activos JS/CSS con hash criptográfico en el nombre cacheados de forma inmutable por 1 año (31 536 000 s) en CDN y navegador |

---

## 6. Verificación de CORS y sincronización con el backend en Render Free

Las pruebas `OPTIONS /api/v1/catalogs` contra `https://social-unsch.onrender.com` confirmaron la lista blanca estricta `ALLOWED_ORIGINS`:

1. **`Origin: https://www.socialunsch.me`** → `204 No Content`, `access-control-allow-origin: https://www.socialunsch.me`, `access-control-allow-credentials: true`.
2. **`Origin: https://socialunsch.me`** → `204 No Content`, `access-control-allow-origin: https://socialunsch.me`, `access-control-allow-credentials: true`.
3. **`Origin: https://sitio-no-autorizado.example.org`** → Rechazado (`500` por callback de bloqueo CORS sin emitir `access-control-allow-origin`), impidiendo consumo cruzado desde orígenes externos no autorizados.

### Estado de endpoints del backend observado en la sonda (`2026-12-14`)

- `GET /health/live` → `200 OK` (`27 308,8 ms` en la primera petición por *cold start* de Render Free tras inactividad; `< 510 ms` en peticiones subsecuentes ya en caliente).
- `GET /health/ready` → `200 OK` (`{"status":"ready","checks":{"database":"up","radar":"up"}}` en `509,0 ms`).
- `GET /api/docs/` → `200 OK` (`302,2 ms`) y `GET /api/openapi.json` → `200 OK` (`207,6 ms`, reportando `56` rutas y `71` operaciones correspondientes al commit `2577b8a` actualmente activo en Render).
- `GET /health/cache` → `404` antes de fusionar el Pull Request de esta entrega, dado que Render despliega desde `main` (`2577b8a`). Una vez aprobado y fusionado el PR en `main`, el redespliegue automático activará la ruta n.° 57 (`GET /health/cache`, `72` operaciones totales).

---

## 7. Evaluación de factibilidad del subdominio opcional `api.socialunsch.me`

Sin modificar los registros DNS actuales (conforme a la política de no mutar producción sin autorización explícita), se documenta el análisis arquitectónico sobre `api.socialunsch.me`:

- **Factibilidad técnica en plan gratuito:** Render Free permite asociar un *Custom Domain* (`api.socialunsch.me`) mediante un registro `CNAME` (`api` → `social-unsch.onrender.com`) en Namecheap BasicDNS con emisión automática de certificado TLS Let's Encrypt/Google Trust Services a costo **0,00 USD**.
- **Motivo por el cual se mantiene `https://social-unsch.onrender.com` en el release actual:**
  1. `NEXT_PUBLIC_API_URL` en Vercel y `ALLOWED_ORIGINS` en Render ya operan de extremo a extremo con TLS 1.3, CORS verificado y WebSocket `wss://social-unsch.onrender.com/ws/chat` sin errores.
  2. Cambiar la URL base del backend exigiría recompilar las variables de entorno de producción en Vercel y Render simultáneamente, introduciendo una ventana innecesaria de desincronización antes de la sustentación académica.
  3. La separación explícita entre `www.socialunsch.me` (Vercel CDN) y `social-unsch.onrender.com` (Render Free) hace visible y auditable en demostración la frontera entre el frontend estático distribuido en CDN y el monolito modular de backend.
