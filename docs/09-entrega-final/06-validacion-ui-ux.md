# 06 · Validación de Interfaz de Usuario, Responsividad Multi-Viewport y Accesibilidad

**Criterio evaluado:** `07. Interfaz y experiencia de usuario (UI/UX)`.

---

## 1. Alcance metodológico y declaración de honestidad

La validación de interfaz y experiencia de usuario se ejecutó de manera automatizada sobre el sistema real compilado (`next start` de producción + `apps/api` + PostgreSQL 15 + Redis 7 con datos institucionales sembrados) utilizando **Chromium real (`playwright-core`)** mediante el script reproducible [`../../scripts/audit-frontend-ux-perf.js`](../../scripts/audit-frontend-ux-perf.js).

- **Matriz evaluada:** **12 rutas funcionales × 6 anchos de viewport = 72 combinaciones verificadas**.
- **Anchos evaluados (`px`):** `360×800` (*móvil compacto*), `390×844` (*móvil estándar*), `768×1024` (*tablet*), `1024×768` (*laptop compacta*), `1366×768` (*escritorio HD*) y `1920×1080` (*escritorio Full HD*).
- **Evidencia JSON completa:** [`evidencias/ui-ux/auditoria-ui-ux-2026-12-14.json`](evidencias/ui-ux/auditoria-ui-ux-2026-12-14.json).
- **Capturas responsivas generadas (`18` archivos PNG sanitizados):** [`evidencias/ui-ux/`](evidencias/ui-ux/).

> [!NOTE]
> **Lo que NO se reclama:** Conforme a la política de integridad académica del proyecto, esta validación **no reclama pruebas manuales sobre dispositivos físicos móviles iOS/Android** ni **estudios formales de usabilidad con participantes humanos externos** (como cuestionarios SUS o sesiones grabadas con usuarios). Los resultados corresponden estrictamente a inspección programática del DOM renderizado, geometría de layout y árbol de accesibilidad en Chromium real.

---

## 2. Resultado consolidado de las 72 evaluaciones (`12 rutas × 6 viewports`)

| Verificación automatizada | Total evaluado | Defectos finales | Resultado |
|---|---:|---:|---|
| Ausencia de desbordamiento horizontal (`scrollWidth <= innerWidth`) | `72 / 72` | **`0`** | **CUMPLE** |
| Controles de formulario visibles con etiqueta programática (`label[for]` / `<label>` / `aria-label`) | `72 / 72` | **`0`** | **CUMPLE** |
| Botones visibles con nombre accesible (`innerText`, `aria-label` o `title`) | `72 / 72` | **`0`** | **CUMPLE** |
| Imágenes visibles con atributo `alt` | `72 / 72` | **`0`** | **CUMPLE** |
| Recorrido de foco por teclado (`Tab`) hacia controles interactivos | `72 / 72` | **`0`** | **CUMPLE** |
| Apertura y cierre de *drawer* de navegación móvil (`360 px` y `390 px`) | Verificado en `/` | **`0`** | **CUMPLE** |
| Sidebar persistente en `>= 768 px` y riel derecho *sticky* de Campus Radar en `>= 1024 px` | Verificado en rutas autenticadas | **`0`** | **CUMPLE** |
| Aviso explícito `PrototypeNotice` en pantallas sin persistencia en servidor (`/settings`, `/jobs`, `/moderation`) | `18 / 18` (`3 rutas × 6 viewports`) | **`0`** | **CUMPLE** |

---

## 3. Defectos reales detectados por la auditoría y corregidos en código

Durante la ejecución de la matriz de 72 combinaciones se detectaron y corrigieron **en el código fuente de `apps/web`** los siguientes defectos reales antes de emitir la evidencia final:

1. **Asociación programática `htmlFor`/`id` e indicadores ARIA en formularios y modales:**
   - [`Input.tsx`](../../apps/web/components/ui/Input.tsx): generación determinista de `id` con `React.useId()` vinculando automáticamente `<label htmlFor={inputId}>` con `<input id={inputId} aria-invalid={Boolean(error)}>`.
   - Formularios en [`register/page.tsx`](../../apps/web/app/%28auth%29/register/page.tsx), [`marketplace/page.tsx`](../../apps/web/app/%28dashboard%29/marketplace/page.tsx), [`wiki-files/page.tsx`](../../apps/web/app/%28dashboard%29/wiki-files/page.tsx), [`CarpoolingDashboard.tsx`](../../apps/web/components/ui/CarpoolingDashboard.tsx), [`settings/page.tsx`](../../apps/web/app/%28dashboard%29/settings/page.tsx), [`jobs/page.tsx`](../../apps/web/app/%28dashboard%29/jobs/page.tsx) y [`TermsAgreementModal.tsx`](../../apps/web/components/ui/TermsAgreementModal.tsx): adición de `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, etiquetas explícitas y cierre por tecla `Escape`.
2. **Botón de recarga sin nombre accesible en Campus Radar (`12` ocurrencias en `/` y `/radar`):**
   - [`CampusRadar.tsx`](../../apps/web/components/ui/CampusRadar.tsx): el botón de actualización con ícono `RefreshCw` carecía de texto o `aria-label`; se añadió `type="button"`, `aria-label="Actualizar estado de Campus Radar"`, `title` y anillo de foco visible `focus-visible:ring-2`.
3. **Desbordamiento horizontal (`29–40 px`) en `/matchmaking` a `768 px`, `1024 px` y `1366 px`:**
   - [`Button.tsx`](../../apps/web/components/ui/Button.tsx): la clase base fija `w-full` tenía la misma especificidad CSS que `w-auto` y la sobrescribía en la hoja compilada de Tailwind, provocando que botones con `w-auto shrink-0` dentro de filas flexibles desbordaran el contenedor en el banner de configuración inicial de perfil. Se corrigió `Button.tsx` para omitir `w-full` cuando `className` declara un ancho explícito (`w-auto`, `w-fit`, etc.) y se ajustó el punto de quiebre de la cabecera/banner en [`matchmaking/page.tsx`](../../apps/web/app/%28dashboard%29/matchmaking/page.tsx) y `min-w-0` en [`MatchmakingFilters.tsx`](../../apps/web/components/ui/MatchmakingFilters.tsx) y [`ProfileSplitCard.tsx`](../../apps/web/components/ui/ProfileSplitCard.tsx).

---

## 4. Sistema de diseño institucional (*Crimson Heritage*) y arquitectura de información

- **Identidad visual UNSCH:** Paleta institucional de alto contraste (`primary: #6D1A2A` / guinda sancristobalino, `surface: #FAF6F0`, `secondary` y tipografía jerárquica clara), iconografía consistente con `lucide-react` y estados vacíos, de carga y de error expresados en español profesional.
- **Adaptación estructural por punto de quiebre:**
  - **`360 px` – `390 px` (Móvil):** Barra superior compacta `sticky` con botón accesible `Abrir menú de navegación`, *drawer* lateral deslizable con cierre automático al navegar o tocar el fondo oscuro, tarjetas apiladas a 1 columna y tablas con contenedor `overflow-x-auto` interno sin desbordar el documento.
  - **`768 px` (Tablet):** Activación del `Sidebar` izquierdo fijo (`256 px`) con indicador `aria-current="page"` y grillas principales en 1–2 columnas adaptadas al ancho útil (`512 px`).
  - **`1024 px` – `1920 px` (Laptop y Escritorio):** Disposición de tres columnas en `/` (Sidebar izquierdo persistente + columna central del Feed + riel derecho *sticky* con **Campus Radar** y accesos directos a Matchmaking y Mensajes).
- **Transparencia de alcance al usuario:** Las tres pantallas cuyo almacenamiento opera deliberadamente en el navegador (`/settings`, `/jobs`, `/moderation`) exhiben en la parte superior el componente `PrototypeNotice` advirtiendo con total honestidad que sus cambios se guardan en `localStorage` o corresponden a catálogo demostrativo.

---

## 5. Índice de capturas responsivas generadas

Ubicadas en [`evidencias/ui-ux/`](evidencias/ui-ux/):

| Módulo / Ruta | Móvil (`360 px`) | Tablet (`768 px`) | Escritorio (`1366 px`) |
|---|---|---|---|
| **Login (`/login`)** | [`vista-login-360px.png`](evidencias/ui-ux/vista-login-360px.png) | [`vista-login-768px.png`](evidencias/ui-ux/vista-login-768px.png) | [`vista-login-1366px.png`](evidencias/ui-ux/vista-login-1366px.png) |
| **Feed + Radar (`/`)** | [`vista-feed-360px.png`](evidencias/ui-ux/vista-feed-360px.png) | [`vista-feed-768px.png`](evidencias/ui-ux/vista-feed-768px.png) | [`vista-feed-1366px.png`](evidencias/ui-ux/vista-feed-1366px.png) |
| **Campus Radar (`/radar`)** | [`vista-radar-360px.png`](evidencias/ui-ux/vista-radar-360px.png) | [`vista-radar-768px.png`](evidencias/ui-ux/vista-radar-768px.png) | [`vista-radar-1366px.png`](evidencias/ui-ux/vista-radar-1366px.png) |
| **Matchmaking (`/matchmaking`)** | [`vista-matchmaking-360px.png`](evidencias/ui-ux/vista-matchmaking-360px.png) | [`vista-matchmaking-768px.png`](evidencias/ui-ux/vista-matchmaking-768px.png) | [`vista-matchmaking-1366px.png`](evidencias/ui-ux/vista-matchmaking-1366px.png) |
| **Marketplace (`/marketplace`)** | [`vista-marketplace-360px.png`](evidencias/ui-ux/vista-marketplace-360px.png) | [`vista-marketplace-768px.png`](evidencias/ui-ux/vista-marketplace-768px.png) | [`vista-marketplace-1366px.png`](evidencias/ui-ux/vista-marketplace-1366px.png) |
| **Wiki-Files (`/wiki-files`)** | [`vista-wiki-files-360px.png`](evidencias/ui-ux/vista-wiki-files-360px.png) | [`vista-wiki-files-768px.png`](evidencias/ui-ux/vista-wiki-files-768px.png) | [`vista-wiki-files-1366px.png`](evidencias/ui-ux/vista-wiki-files-1366px.png) |
