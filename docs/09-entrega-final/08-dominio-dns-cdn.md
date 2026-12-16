# 08 · Dominio, Subdominio, DNS, TLS y CDN (`socialunsch.me`)

**Criterio evaluado:** `10. Configuración de dominio y/o subdominio, DNS y CDN` (resuelve `P-33`).

---

## 1. Resumen ejecutivo

El sistema **SOCIAL-UNSCH** opera en producción sobre el dominio propio **`socialunsch.me`**, utilizando **`https://www.socialunsch.me`** como origen canónico del frontend sobre **Vercel Edge Network (CDN global)** y **`https://social-unsch.onrender.com`** como punto de entrada HTTPS/WSS del backend modular.

Toda la verificación se efectuó en modo **estrictamente de solo lectura** mediante [`../../scripts/verify-dns-cdn-readonly.js`](../../scripts/verify-dns-cdn-readonly.js), almacenando las respuestas reales en [`evidencias/dns-cdn-produccion-2026-12-14.json`](evidencias/dns-cdn-produccion-2026-12-14.json).

---

## 2. Cumplimiento de presupuesto cero

- **Costo de adquisición (Año 1):** **0,00 USD (S/ 0)** mediante el beneficio académico **GitHub Student Developer Pack + Namecheap for Education**.
- **Control financiero:** Renovación automática (`Auto-Renew`) **deshabilitada (`OFF`)** tanto en el dominio como en la privacidad WHOIS (*WithheldforPrivacy*), garantizando cero cargos futuros automáticos.
- **Vigencia registrada:** `2026-12-11` al `2027-12-12`.

---

## 3. Matriz de evidencia verificada (`2026-12-14`)

| Dimensión | Prueba ejecutada | Resultado observado | Estado |
|---|---|---|---|
| **DNS Autoritativo (`NS`)** | `resolveNs('socialunsch.me')` | `dns1.registrar-servers.com`, `dns2.registrar-servers.com` (Namecheap BasicDNS) | Verificado |
| **DNS Ápice (`A`)** | `resolve4('socialunsch.me')` | `216.198.79.1` (Anycast IPv4 de Vercel) | Verificado |
| **DNS Subdominio (`CNAME`)** | `resolveCname('www.socialunsch.me')` | `72e6ee34dba8e4ce.vercel-dns-017.com` (`64.29.17.65`, `216.198.79.65`) | Verificado |
| **Redirección HTTP → HTTPS** | `GET http://socialunsch.me/` y `GET http://www.socialunsch.me/` | `308 Permanent Redirect` hacia `https://...` | Verificado |
| **Redirección Ápice → `www`** | `GET https://socialunsch.me/` | `308 Permanent Redirect` → `Location: https://www.socialunsch.me/` | Verificado |
| **Certificados TLS** | Handshake TLS en puerto `443` (`socialunsch.me`, `www.socialunsch.me`, `social-unsch.onrender.com`) | `TLSv1.3`, `authorized: true`, Let's Encrypt (`YE1`/`YE2`) en Vercel y Google Trust Services (`WE1`) en Render, HSTS activo | Verificado |
| **Caché CDN HTML estático** | `GET https://www.socialunsch.me/login` | `200 OK`, `x-vercel-cache: HIT`, `content-encoding: br` (Brotli) | Verificado |
| **Caché CDN inmutable JS/CSS** | `HEAD /_next/static/chunks/webpack-5e131d9fba27a5e7.js` (2 consultas consecutivas) | Transición `x-vercel-cache: MISS` → `HIT` con `cache-control: public,max-age=31536000,immutable` | Verificado |
| **Dominio de respaldo** | `GET https://social-unsch-lemon.vercel.app/login` | `200 OK`, `x-vercel-cache: PRERENDER` | Verificado |
| **CORS en Backend** | `OPTIONS /api/v1/catalogs` con `Origin: https://www.socialunsch.me` vs. origen externo | `204` con `access-control-allow-origin: https://www.socialunsch.me`; origen externo bloqueado | Verificado |
| **Salud Backend + Cold Start** | `GET /health/live` y `GET /health/ready` en Render Free | `200 OK` (`27,3 s` en arranque en frío inicial; `509 ms` en `/health/ready` con `database: up`, `radar: up`) | Verificado |

---

## 4. Flujo de tráfico DNS y CDN

```mermaid
sequenceDiagram
    autonumber
    actor U as Estudiante UNSCH
    participant NS as Namecheap BasicDNS
    participant CDN as Vercel Edge CDN (www.socialunsch.me)
    participant API as Render Free API (social-unsch.onrender.com)

    U->>NS: Consulta DNS socialunsch.me / www.socialunsch.me
    NS-->>U: A 216.198.79.1 / CNAME 72e6ee34dba8e4ce.vercel-dns-017.com
    U->>CDN: GET https://socialunsch.me/ (TLS 1.3)
    CDN-->>U: 308 Permanent Redirect -> https://www.socialunsch.me/
    U->>CDN: GET https://www.socialunsch.me/login
    CDN-->>U: 200 OK (HTML estático, Brotli, x-vercel-cache: HIT)
    U->>CDN: GET /_next/static/chunks/*.js
    CDN-->>U: 200 OK (Cache-Control: public, max-age=31536000, immutable)
    U->>API: OPTIONS + GET /api/v1/catalogs (Origin: https://www.socialunsch.me)
    API-->>U: 200 OK (CORS permitido + HSTS)
```

---

## 5. Referencias cruzadas

- Detalle operativo completo y análisis del subdominio opcional `api.socialunsch.me`: [`../05-despliegue-y-operacion/05-dominio-dns-cdn.md`](../05-despliegue-y-operacion/05-dominio-dns-cdn.md).
- Evidencia cruda sanitizada: [`evidencias/dns-cdn-produccion-2026-12-14.json`](evidencias/dns-cdn-produccion-2026-12-14.json).
