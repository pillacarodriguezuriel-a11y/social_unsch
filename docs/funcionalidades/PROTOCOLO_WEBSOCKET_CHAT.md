# Protocolo WebSocket del Chat Privado (`/ws/chat`)

> Complementa la especificación HTTP OpenAPI 3.0.3 publicada en [`../api/openapi.json`](../api/openapi.json) y Swagger UI (`/api/docs`).

## 1. Arquitectura y transporte

- **Endpoint:** `wss://<API_HOST>/ws/chat` en producción (`ws://localhost:3000/ws/chat` en local), montado sobre el servidor HTTP existente de `apps/api` (`src/modules/chat/chat.ws.ts` + `src/bootstrap.ts`).
- **Persistencia autoritativa:** PostgreSQL (`conversations`, `conversation_participants`, `conversation_contexts`, `chat_messages`). Redis no almacena el historial de mensajes.
- **Privacidad y cifrado:** Los mensajes se cifran en tránsito mediante HTTPS/WSS y el acceso se restringe en servidor a los dos participantes de cada conversación. **No existe cifrado de extremo a extremo (E2E)** en esta primera versión.
- **Compatibilidad con capa gratuita (Render Free):**
  - No se envían pings periódicos artificiales para mantener despierto el servicio.
  - Cuando Render entra en reposo o la red cae, el cliente reconecta únicamente mientras la pestaña está activa usando backoff exponencial moderado (hasta 30 s) y recupera mensajes perdidos mediante HTTP con cursor hacia adelante (`GET /api/v1/chat/conversations/{id}/messages?after_created_at=...&after_id=...`).

## 2. Autenticación, origen y expiración de sesión

- **Validación de origen (`Origin`):** Rechaza conexiones desde orígenes fuera de `ALLOWED_ORIGINS` con cierre `4403`.
- **Autenticación:**
  1. Cabecera `Authorization: Bearer <JWT>` durante el upgrade HTTP (clientes no navegador), o
  2. Primer frame JSON dentro de los primeros **5 segundos**:
     ```json
     { "type": "auth", "token": "<JWT_RS256>" }
     ```
  - **Nunca** se envían ni se aceptan tokens en query strings (`?token=...`) para evitar fugas en logs de proxy.
- **Verificación:** Firma RS256 (`JWT_PUBLIC_KEY`), `user_id` válido y `has_accepted_terms === true`.
- **Expiración de sesión:** Al autenticar se programa el vencimiento según `exp` del JWT y se vuelve a comprobar en cada mensaje entrante/saliente. Al expirar, el servidor envía `{ "type": "error", "code": "ERR_AUTH_TOKEN_EXPIRED" }` y cierra inmediatamente la conexión con código **`4401`**.

## 3. Eventos cliente → servidor

| Evento (`type`) | Campos | Reglas y respuesta |
|---|---|---|
| `auth` | `token: string` | Devuelve `auth.ok` con `user_id` o cierra `4401`/`4403`. |
| `subscribe` | `conversation_id: uuid` | Verifica pertenencia en PostgreSQL (`assertParticipant`). Devuelve `subscribed` o `error` (`ERR_CHAT_FORBIDDEN`). |
| `unsubscribe` | `conversation_id: uuid` | Cancela la suscripción local de ese hilo en el socket. |
| `message.send` | `conversation_id`, `body` (1..2000), `client_message_id?`, `origin?`, `reference_id?` | Aplica límite de tasa (40 mensajes/min por conexión), verifica pertenencia, bloqueos y permisos por origen, persiste primero en PostgreSQL (idempotente por `client_message_id`) y luego responde `message.ack` y emite `message.new` a los participantes conectados. |

## 4. Eventos servidor → cliente

- `auth.ok`: `{ "type": "auth.ok", "user_id": "<uuid>" }`
- `subscribed`: `{ "type": "subscribed", "conversation_id": "<uuid>" }`
- `message.ack`: `{ "type": "message.ack", "client_message_id": "...", "deduplicated": false, "message": { ... } }`
- `message.new`: `{ "type": "message.new", "conversation_id": "<uuid>", "message": { ... } }`
- `conversation.read`: `{ "type": "conversation.read", "conversation_id": "<uuid>", "reader_id": "<uuid>", "read_at": "<ISO>" }`
- `error`: `{ "type": "error", "code": "ERR_...", "message": "...", "client_message_id"?: "..." }`

## 5. Alcance de la primera versión

- Soportado: texto plano persistente 1 a 1, permisos independientes por origen (`profile`, `matchmaking`, `marketplace`, `carpooling`), cursores de historial/reconexión, contadores de no leídos, lectura, reintentos idempotentes, bloqueo y reporte.
- Excluido explícitamente: videollamadas, notas de voz, grupos, archivos adjuntos de chat y cifrado E2E.
