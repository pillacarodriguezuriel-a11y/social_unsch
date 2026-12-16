'use strict';
/**
 * Extremo a extremo con DOS CUENTAS REALES y ALMACENAMIENTO REAL.
 *
 * Qué añade respecto de las suites existentes:
 *  - Todo ocurre por HTTP contra `apps/api` compilada, con cuentas registradas, autenticadas y con
 *    términos aceptados a través de las rutas públicas. No se inyectan UUID sintéticos ni se llaman
 *    servicios por dentro.
 *  - El almacenamiento NO es el proveedor en memoria: es el servidor oficial `supabase/storage-api`
 *    en un contenedor, detrás de una pasarela que reproduce el prefijo `/storage/v1` de Kong. Se
 *    comprueba que los bytes quedan en el servidor de almacenamiento, que el bucket es privado y
 *    que un tercero sin credenciales no puede leerlos.
 *  - Se verifica el cruce entre cuentas: lo que publica A lo ve y lo usa B, y lo que no debería ver
 *    un tercero (C) devuelve el error correspondiente.
 *
 * Trayectos cubiertos (los cinco exigidos):
 *   1. match mutuo → chat
 *   2. imagen → publicación → lectura desde otra cuenta
 *   3. artículo → contacto
 *   4. archivo → descarga
 *   5. viaje → reserva
 *
 * Uso: npm run test:e2e:accounts   (requiere Docker)
 */

const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const st = require('../../scripts/lib/radar-stack');
const { SupabaseStorageStack } = require('./lib/supabase-storage');

const API_PORT = 3810;
const PG_PORT = 55472;
const REDIS_PORT = 56419;
const PASSWORD = 'DosCuentas#2026';

const MEDIA_BUCKET = 'social-unsch-media';
const WIKI_BUCKET = 'social-unsch-wiki';

/** PNG mínimo válido: la API inspecciona los bytes mágicos, no la extensión. */
function pngDe(ancho, alto) {
  const buf = Buffer.alloc(64);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(ancho, 16);
  buf.writeUInt32BE(alto, 20);
  return buf;
}

function pdfDe(texto) {
  return Buffer.from(`%PDF-1.7\n${texto}\n%%EOF\n`);
}

class Cliente {
  constructor(baseUrl, etiqueta) {
    this.baseUrl = baseUrl;
    this.etiqueta = etiqueta;
    this.token = null;
    this.userId = null;
    this.email = null;
  }

  async pedir(metodo, ruta, { body, raw, headers = {}, sinAuth = false } = {}) {
    const cabeceras = { ...headers };
    if (!sinAuth && this.token) cabeceras.Authorization = `Bearer ${this.token}`;
    let cuerpo;
    if (raw !== undefined) {
      cuerpo = raw;
      cabeceras['Content-Type'] = cabeceras['Content-Type'] || 'application/octet-stream';
    } else if (body !== undefined) {
      cuerpo = JSON.stringify(body);
      cabeceras['Content-Type'] = 'application/json';
    }
    const res = await fetch(`${this.baseUrl}${ruta}`, { method: metodo, headers: cabeceras, body: cuerpo });
    const tipo = res.headers.get('content-type') || '';
    let datos = null;
    if (tipo.includes('application/json')) datos = await res.json().catch(() => null);
    else datos = Buffer.from(await res.arrayBuffer());
    return { status: res.status, headers: res.headers, datos };
  }

  async registrarYEntrar({ nombre, escuelaId, ciclo }) {
    this.email = `${this.etiqueta}.${Date.now().toString(36)}.${Math.floor(Math.random() * 1e6)}@unsch.edu.pe`;
    const reg = await this.pedir('POST', '/api/v1/auth/register', {
      sinAuth: true,
      body: {
        full_name: nombre,
        email: this.email,
        password: PASSWORD,
        role: 'student',
        professional_school_id: escuelaId,
        current_academic_cycle: ciclo,
      },
    });
    assert.equal(reg.status, 201, `registro de ${this.etiqueta}: ${JSON.stringify(reg.datos)}`);

    const login = await this.pedir('POST', '/api/v1/auth/login', {
      sinAuth: true,
      body: { email: this.email, password: PASSWORD },
    });
    assert.equal(login.status, 200, `login de ${this.etiqueta}`);
    this.token = login.datos.access_token;
    this.userId = login.datos.user.id;
    assert.equal(login.datos.user.has_accepted_terms, false, 'una cuenta nueva no tiene términos aceptados');

    const acepta = await this.pedir('PATCH', '/api/v1/users/accept-terms');
    assert.equal(acepta.status, 200, `aceptación de términos de ${this.etiqueta}`);
    this.token = acepta.datos.access_token || this.token;
    return this;
  }

  /** Reserva, sube y devuelve el identificador de un objeto almacenado de verdad. */
  async subirArchivo({ purpose, filename, buffer }) {
    const reserva = await this.pedir('POST', '/api/v1/media/reserve', {
      body: { purpose, original_filename: filename, declared_size_bytes: buffer.length },
    });
    assert.equal(reserva.status, 201, `reserva de ${filename}: ${JSON.stringify(reserva.datos)}`);
    const mediaId = reserva.datos.data.id;

    const subida = await this.pedir('PUT', `/api/v1/media/${mediaId}/content`, {
      raw: buffer,
      headers: { 'Content-Type': 'application/octet-stream' },
    });
    assert.equal(subida.status, 200, `subida de ${filename}: ${JSON.stringify(subida.datos)}`);
    return { mediaId, detalle: subida.datos.data };
  }
}

describe('E2E con dos cuentas reales y Supabase Storage real', () => {
  const infra = new st.Infra({ prefix: 'social_unsch_2cuentas', pgPort: PG_PORT, redisPort: REDIS_PORT });
  const almacenamiento = new SupabaseStorageStack({ prefix: 'social_unsch_2cuentas_storage' });
  const keys = st.generateKeys();

  let apiProc;
  let A;
  let B;
  let C;
  let escuela;
  const estado = {};

  before(async () => {
    await infra.start();
    infra.migrate();
    await almacenamiento.start();

    apiProc = new st.AppProcess(
      'api-dos-cuentas',
      path.join(st.ROOT, 'apps', 'api'),
      path.join(st.ROOT, 'apps', 'api', 'dist', 'server.js'),
      {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        NODE_ENV: 'production',
        PORT: String(API_PORT),
        DATABASE_URL: infra.databaseUrl,
        REDIS_URL: infra.redisUrl,
        JWT_PRIVATE_KEY: keys.privateKey,
        JWT_PUBLIC_KEY: keys.publicKey,
        ALLOWED_ORIGINS: 'http://localhost:3001',
        RADAR_MODE: 'local',
        FEED_MODE: 'local',
        TRUST_PROXY: 'false',
        RATE_LIMIT_ENABLED: 'false',
        // Almacenamiento REAL: el mismo proveedor que en producción, contra storage-api local.
        STORAGE_DRIVER: 'supabase',
        SUPABASE_URL: almacenamiento.supabaseUrl,
        SUPABASE_SERVICE_ROLE_KEY: almacenamiento.serviceKey,
        SUPABASE_MEDIA_BUCKET: MEDIA_BUCKET,
        SUPABASE_WIKI_BUCKET: WIKI_BUCKET,
        MEDIA_SIGNING_SECRET: 'secreto-de-firma-para-pruebas-e2e-de-dos-cuentas',
      },
      API_PORT
    );
    await apiProc.start({ readyPath: '/health/ready', timeoutMs: 60000 });

    const catalogos = await fetch(`http://127.0.0.1:${API_PORT}/api/v1/catalogs`).then((r) => r.json());
    escuela = catalogos.data.schools[0];

    const base = `http://127.0.0.1:${API_PORT}`;
    A = await new Cliente(base, 'ana').registrarYEntrar({ nombre: 'Ana Quispe Huaman', escuelaId: escuela.id, ciclo: 7 });
    B = await new Cliente(base, 'bruno').registrarYEntrar({ nombre: 'Bruno Ramos Ccaccya', escuelaId: escuela.id, ciclo: 6 });
    C = await new Cliente(base, 'carla').registrarYEntrar({ nombre: 'Carla Ayala Prado', escuelaId: escuela.id, ciclo: 5 });
  }, { timeout: 300000 });

  after(async () => {
    if (apiProc) await apiProc.stop().catch(() => {});
    await almacenamiento.stop().catch(() => {});
    infra.removeContainers();
  }, { timeout: 120000 });

  test('0. el proveedor de almacenamiento activo es Supabase y no el de memoria', async () => {
    // Comprobación directa contra el servidor de almacenamiento: responde y el bucket existe.
    const vacio = await almacenamiento.readObjectDirect(MEDIA_BUCKET, 'no-existe.png');
    assert.equal(vacio, null, 'un objeto inexistente debe devolver null, no un error de conexión');
    assert.deepEqual(almacenamiento.listStoredObjects(), [], 'el almacenamiento arranca vacío');
  });

  test('1. match mutuo habilita el chat y un tercero queda fuera', async () => {
    const perfilA = await A.pedir('PUT', '/api/v1/matchmaking/profile/me', {
      body: {
        title: 'Tesis de vision artificial aplicada al campus',
        description: 'Busco apoyo en diseno de interfaz y frontend para la tesis de pregrado en la UNSCH.',
        project_type: 'undergraduate_thesis',
        availability: 'Tardes',
        school_id: escuela.id,
        skills_offered: ['Python', 'SQL'],
        skills_needed: ['Diseno Grafico', 'React'],
      },
    });
    assert.equal(perfilA.status, 200, JSON.stringify(perfilA.datos));

    const perfilB = await B.pedir('PUT', '/api/v1/matchmaking/profile/me', {
      body: {
        title: 'Plataforma estudiantil para la comunidad UNSCH',
        description: 'Busco apoyo en backend con Python y base de datos para un proyecto de curso.',
        project_type: 'course_project',
        availability: 'Fines de semana',
        school_id: escuela.id,
        skills_offered: ['Diseno Grafico', 'React'],
        skills_needed: ['Python', 'SQL'],
      },
    });
    assert.equal(perfilB.status, 200, JSON.stringify(perfilB.datos));
    estado.perfilBId = perfilB.datos.data.id;
    estado.perfilAId = perfilA.datos.data.id;

    // A descubre a B con afinidad calculada por la API, no simulada en el cliente.
    const descubre = await A.pedir('GET', `/api/v1/matchmaking/profiles?school_id=${escuela.id}`);
    assert.equal(descubre.status, 200);
    const visto = descubre.datos.data.find((p) => p.id === estado.perfilBId);
    assert.ok(visto, 'A debe ver el perfil de B');
    assert.equal(visto.affinity_score, 100, 'habilidades exactamente complementarias dan 100');

    // Interés unilateral: el chat de matchmaking todavía no está permitido.
    const like1 = await A.pedir('POST', '/api/v1/matchmaking/interact', {
      body: { receiver_profile_id: estado.perfilBId, action: 'like' },
    });
    assert.equal(like1.status, 200, JSON.stringify(like1.datos));
    assert.equal(like1.datos.status, 'pending');
    assert.equal(like1.datos.match, false);

    const chatPrematuro = await A.pedir('POST', '/api/v1/chat/conversations', {
      body: { peer_user_id: B.userId, origin: 'matchmaking' },
    });
    assert.equal(chatPrematuro.status, 403, 'sin match recíproco el chat de matchmaking debe rechazarse');
    assert.equal(chatPrematuro.datos.code, 'ERR_CHAT_MATCH_REQUIRED');

    // Reciprocidad: B devuelve el interés y se forma el match.
    const like2 = await B.pedir('POST', '/api/v1/matchmaking/interact', {
      body: { receiver_profile_id: estado.perfilAId, action: 'like' },
    });
    assert.equal(like2.status, 200, JSON.stringify(like2.datos));
    assert.equal(like2.datos.status, 'accepted', 'el segundo like debe cerrar el match');
    assert.equal(like2.datos.match, true);

    const conv = await A.pedir('POST', '/api/v1/chat/conversations', {
      body: { peer_user_id: B.userId, origin: 'matchmaking', intro_message: 'Hola Bruno, coordinemos la tesis.' },
    });
    assert.equal(conv.status, 201, JSON.stringify(conv.datos));
    estado.conversacionMatch = conv.datos.data.conversation_id;
    assert.ok(estado.conversacionMatch, 'la conversación debe tener identificador');

    const envio = await A.pedir('POST', `/api/v1/chat/conversations/${estado.conversacionMatch}/messages`, {
      body: { body: 'Te comparto el cronograma esta semana.', client_message_id: 'e2e-match-1' },
    });
    assert.equal(envio.status, 201, JSON.stringify(envio.datos));

    // Idempotencia real: el mismo client_message_id no duplica el mensaje.
    const reenvio = await A.pedir('POST', `/api/v1/chat/conversations/${estado.conversacionMatch}/messages`, {
      body: { body: 'Te comparto el cronograma esta semana.', client_message_id: 'e2e-match-1' },
    });
    assert.equal(reenvio.status, 200);
    assert.equal(reenvio.datos.deduplicated, true, JSON.stringify(reenvio.datos));

    // B, la otra cuenta, lee el mensaje de A.
    const lecturaB = await B.pedir('GET', `/api/v1/chat/conversations/${estado.conversacionMatch}/messages`);
    assert.equal(lecturaB.status, 200);
    const cuerpos = lecturaB.datos.data.map((m) => m.body);
    assert.ok(cuerpos.includes('Te comparto el cronograma esta semana.'), 'B debe ver el mensaje de A');

    // C, ajena a la conversación, no puede leerla.
    const lecturaC = await C.pedir('GET', `/api/v1/chat/conversations/${estado.conversacionMatch}/messages`);
    assert.equal(lecturaC.status, 403, 'un tercero no puede leer la conversación');
    assert.equal(lecturaC.datos.code, 'ERR_CHAT_FORBIDDEN');
  });

  test('2. imagen → publicación → lectura desde la otra cuenta, con bytes en el almacenamiento real', async () => {
    const png = pngDe(240, 160);
    const { mediaId, detalle } = await A.subirArchivo({
      purpose: 'feed_image',
      filename: 'campus-unsch.png',
      buffer: png,
    });
    estado.mediaFeed = mediaId;
    estado.objectKeyFeed = detalle.object_key || detalle.objectKey;

    // El objeto existe de verdad en el servidor de almacenamiento, no en memoria del proceso.
    const objetos = almacenamiento.listStoredObjects();
    assert.equal(objetos.length, 1, `se esperaba un objeto almacenado, hay ${objetos.length}`);
    assert.ok(objetos[0].startsWith(`${MEDIA_BUCKET}/`), `el objeto debe vivir en ${MEDIA_BUCKET}: ${objetos[0]}`);
    const claveReal = objetos[0].slice(MEDIA_BUCKET.length + 1);
    estado.claveObjetoFeed = claveReal;

    const bytes = await almacenamiento.readObjectDirect(MEDIA_BUCKET, claveReal);
    assert.ok(
      bytes && bytes.length > 0,
      `el almacenamiento debe devolver los bytes subidos (clave ${claveReal}; respuesta ${almacenamiento.ultimoErrorLectura})`
    );

    // Bucket privado: la misma URL que acaba de devolver bytes con la clave de servicio
    // debe ser rechazada sin credenciales y con la clave anónima de un navegador.
    const anonimo = await almacenamiento.readObjectAnonymous(MEDIA_BUCKET, claveReal);
    assert.ok(anonimo >= 400, `el bucket privado debe rechazar al anónimo, devolvió ${anonimo}`);
    const conClaveAnon = await almacenamiento.readObjectWithAnonKey(MEDIA_BUCKET, claveReal);
    assert.ok(
      conClaveAnon >= 400,
      `el rol anon no debe leer un bucket privado, devolvió ${conClaveAnon}`
    );

    // A publica con el adjunto.
    const publicacion = await A.pedir('POST', '/api/v1/feed', {
      body: {
        content: 'Foto real del campus para la comunidad UNSCH.',
        media_ids: [mediaId],
        client_request_id: 'e2e-feed-1',
      },
    });
    assert.equal(publicacion.status, 201, JSON.stringify(publicacion.datos));
    assert.equal(publicacion.datos.deduplicated, false);
    estado.postId = publicacion.datos.post_id;
    assert.ok(estado.postId, 'la respuesta debe traer el identificador de la publicación');

    // B ve la publicación de A en el feed.
    const feedB = await B.pedir('GET', '/api/v1/feed?limit=20');
    assert.equal(feedB.status, 200);
    const listado = Array.isArray(feedB.datos.data) ? feedB.datos.data : feedB.datos.data?.posts || [];
    const post = listado.find((p) => String(p.content).includes('Foto real del campus'));
    assert.ok(post, `B debe ver en el feed la publicación de A; recibido: ${JSON.stringify(feedB.datos).slice(0, 400)}`);

    // B descarga el contenido del archivo con su propia credencial y recibe los mismos bytes.
    const contenido = await B.pedir('GET', `/api/v1/media/${mediaId}/content`);
    assert.equal(contenido.status, 200, 'B debe poder leer la imagen adjunta de A');
    assert.equal(contenido.headers.get('content-type'), 'image/png');
    assert.ok(Buffer.isBuffer(contenido.datos) && contenido.datos.length === png.length,
      'los bytes recibidos por B deben coincidir en tamaño con los subidos por A');
    assert.ok(contenido.datos.equals(png), 'los bytes recibidos por B deben ser idénticos a los subidos por A');

    // Sin credencial alguna, la descarga se rechaza.
    const sinToken = await B.pedir('GET', `/api/v1/media/${mediaId}/content`, { sinAuth: true });
    assert.equal(sinToken.status, 401, 'sin token ni firma la descarga debe devolver 401');
  });

  test('3. artículo del marketplace → contacto por chat entre las dos cuentas', async () => {
    const foto = await A.subirArchivo({
      purpose: 'marketplace_image',
      filename: 'libro.png',
      buffer: pngDe(120, 120),
    });

    const articulo = await A.pedir('POST', '/api/v1/marketplace', {
      body: {
        title: 'Libro de Estructuras de Datos',
        description: 'En buen estado, entrega dentro del campus universitario de la UNSCH.',
        category: 'Libros / Copias',
        condition: 'like_new',
        is_barter: false,
        price_cents: 3500,
        currency: 'PEN',
        delivery_location: 'Pabellon W',
        media_ids: [foto.mediaId],
      },
    });
    assert.equal(articulo.status, 201, JSON.stringify(articulo.datos));
    estado.articuloId = articulo.datos.data.id;

    // B encuentra el artículo publicado por A.
    const listado = await B.pedir('GET', '/api/v1/marketplace?limit=20');
    assert.equal(listado.status, 200);
    const items = listado.datos.data || [];
    assert.ok(
      items.some((i) => i.id === estado.articuloId),
      `B debe ver el artículo publicado por A; recibido: ${JSON.stringify(listado.datos).slice(0, 300)}`
    );

    // B contacta a A a partir del artículo; el origen queda registrado con su referencia.
    const contacto = await B.pedir('POST', '/api/v1/chat/conversations', {
      body: {
        peer_user_id: A.userId,
        origin: 'marketplace',
        reference_id: estado.articuloId,
        intro_message: 'Hola, sigue disponible el libro?',
      },
    });
    assert.equal(contacto.status, 201, JSON.stringify(contacto.datos));
    estado.conversacionMarketplace = contacto.datos.data.conversation_id;
    estado.contextoMarketplace = contacto.datos.data.context?.id;

    // A ve la solicitud entre sus conversaciones y la acepta.
    const conversacionesA = await A.pedir('GET', '/api/v1/chat/conversations');
    assert.equal(conversacionesA.status, 200);
    const lista = conversacionesA.datos.data || [];
    assert.ok(
      lista.some((c) => (c.id || c.conversation_id) === estado.conversacionMarketplace),
      `A debe ver la conversación iniciada por B desde el marketplace; recibido: ${JSON.stringify(lista).slice(0, 400)}`
    );

    // El contexto de marketplace puede quedar ya aceptado al crearse (solo 'profile' exige
    // confirmación explícita). Se acepta si sigue pendiente y, si no, se comprueba el motivo.
    if (estado.contextoMarketplace) {
      const acepta = await A.pedir('PATCH', `/api/v1/chat/contexts/${estado.contextoMarketplace}`, {
        body: { action: 'accept' },
      });
      assert.ok(
        acepta.status === 200 || acepta.datos?.code === 'ERR_CHAT_CONTEXT_ALREADY_PROCESSED',
        `la aceptación debe prosperar o indicar que el contexto ya estaba resuelto: ${JSON.stringify(acepta.datos)}`
      );
    }

    const respuesta = await A.pedir('POST', `/api/v1/chat/conversations/${estado.conversacionMarketplace}/messages`, {
      body: { body: 'Si, disponible. Nos vemos en el Pabellon W.' },
    });
    assert.equal(respuesta.status, 201, JSON.stringify(respuesta.datos));

    const leeB = await B.pedir('GET', `/api/v1/chat/conversations/${estado.conversacionMarketplace}/messages`);
    assert.equal(leeB.status, 200);
    assert.ok(
      leeB.datos.data.some((m) => m.body.includes('Pabellon W')),
      'B debe recibir la respuesta de A sobre el artículo'
    );
  });

  test('4. archivo académico → descarga por la otra cuenta con cobro de créditos', async () => {
    const pdf = pdfDe('Examen Parcial de Algoritmos - UNSCH');
    const subida = await A.subirArchivo({
      purpose: 'wiki_document',
      filename: 'examen-algoritmos.pdf',
      buffer: pdf,
    });

    // El documento va al bucket de wiki, separado del de imágenes.
    const objetos = almacenamiento.listStoredObjects();
    assert.ok(
      objetos.some((o) => o.startsWith(`${WIKI_BUCKET}/`)),
      `el PDF debe almacenarse en ${WIKI_BUCKET}: ${objetos.join(', ')}`
    );

    const creditosAntes = await B.pedir('GET', '/api/v1/wiki/credits');
    assert.equal(creditosAntes.status, 200);
    assert.equal(creditosAntes.datos.data.credits_balance, 0, 'una cuenta nueva empieza sin créditos');

    const publicado = await A.pedir('POST', '/api/v1/wiki/files', {
      body: {
        media_object_id: subida.mediaId,
        title: 'Examen Parcial de Algoritmos',
        description: 'Solucionario revisado del semestre.',
        course_name: 'Algoritmos',
        school_id: escuela.id,
        academic_cycle: 4,
        material_type: 'examen',
        credit_cost: 1,
      },
    });
    assert.equal(publicado.status, 201, JSON.stringify(publicado.datos));
    estado.archivoWikiId = publicado.datos.data.id;
    assert.equal(publicado.datos.data.credits_awarded, 2, 'publicar otorga 2 créditos');

    // B ve el archivo en el catálogo.
    const catalogo = await B.pedir('GET', '/api/v1/wiki/files?limit=20');
    assert.equal(catalogo.status, 200);
    const archivos = catalogo.datos.data || [];
    assert.ok(
      archivos.some((f) => f.id === estado.archivoWikiId),
      `B debe ver el archivo publicado por A; recibido: ${JSON.stringify(catalogo.datos).slice(0, 300)}`
    );

    // Con saldo cero, la economía de créditos rechaza la descarga: hay que aportar para consumir.
    const sinSaldo = await B.pedir('POST', `/api/v1/wiki/files/${estado.archivoWikiId}/download`, {
      body: { idempotency_key: 'e2e-sin-saldo' },
    });
    assert.equal(sinSaldo.status, 402, JSON.stringify(sinSaldo.datos));
    assert.equal(sinSaldo.datos.code, 'ERR_WIKI_INSUFFICIENT_CREDITS');

    // B aporta su propio material y gana créditos.
    const aporteB = await B.subirArchivo({
      purpose: 'wiki_document',
      filename: 'practica-bruno.pdf',
      buffer: pdfDe('Practica dirigida de Algoritmos - aporte de Bruno'),
    });
    const publicadoB = await B.pedir('POST', '/api/v1/wiki/files', {
      body: {
        media_object_id: aporteB.mediaId,
        title: 'Practica Dirigida de Algoritmos',
        description: 'Ejercicios resueltos de la practica dirigida.',
        course_name: 'Algoritmos',
        school_id: escuela.id,
        academic_cycle: 4,
        material_type: 'practica',
        credit_cost: 1,
      },
    });
    assert.equal(publicadoB.status, 201, JSON.stringify(publicadoB.datos));
    const saldoB = publicadoB.datos.data.credits_balance;
    assert.equal(saldoB, 2, 'tras aportar, B debe tener 2 créditos');

    // Ahora sí: B descarga el archivo de A y se le cobra un crédito.
    const descarga = await B.pedir('POST', `/api/v1/wiki/files/${estado.archivoWikiId}/download`, {
      body: { idempotency_key: 'e2e-descarga-1' },
    });
    assert.equal(descarga.status, 200, JSON.stringify(descarga.datos));
    assert.equal(descarga.datos.data.credits_charged, 1);
    assert.equal(descarga.datos.data.credits_balance, saldoB - 1);

    // Idempotencia: repetir con la misma clave no vuelve a cobrar.
    const repetida = await B.pedir('POST', `/api/v1/wiki/files/${estado.archivoWikiId}/download`, {
      body: { idempotency_key: 'e2e-descarga-1' },
    });
    assert.equal(repetida.status, 200);
    assert.equal(repetida.datos.data.deduplicated, true);
    assert.equal(repetida.datos.data.credits_balance, saldoB - 1, 'no debe cobrarse dos veces');

    // Y los bytes que B obtiene son los que A subió, traídos del almacenamiento real.
    const contenido = await B.pedir('GET', `/api/v1/media/${subida.mediaId}/content`);
    assert.equal(contenido.status, 200);
    assert.ok(contenido.datos.equals(pdf), 'B debe recibir exactamente el PDF que subió A');
    assert.match(contenido.headers.get('content-disposition') || '', /attachment/,
      'un documento de wiki debe descargarse como adjunto, no incrustarse');
  });

  test('5. viaje publicado → reserva por la otra cuenta sin sobreventa', async () => {
    const salida = new Date(Date.now() + 3 * 3600_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const viaje = await A.pedir('POST', '/api/v1/carpooling', {
      body: {
        origin_district: 'San Juan Bautista',
        destination: 'Pabellon W',
        departure_time: salida,
        available_seats: 1,
        price_soles: 1.5,
        driver_alias: 'Ana Ruta',
      },
    });
    assert.equal(viaje.status, 201, JSON.stringify(viaje.datos));
    estado.viajeId = viaje.datos.data.route_id;

    // B y C ven el viaje y ambos piden el único asiento.
    const listadoB = await B.pedir('GET', '/api/v1/carpooling?limit=20');
    assert.equal(listadoB.status, 200);
    const rutas = listadoB.datos.data || [];
    assert.ok(
      rutas.some((r) => (r.route_id || r.id) === estado.viajeId),
      `B debe ver el viaje publicado por A; recibido: ${JSON.stringify(listadoB.datos).slice(0, 300)}`
    );

    const pideB = await B.pedir('POST', `/api/v1/carpooling/${estado.viajeId}/request`);
    assert.equal(pideB.status, 201, JSON.stringify(pideB.datos));
    const pideC = await C.pedir('POST', `/api/v1/carpooling/${estado.viajeId}/request`);
    assert.equal(pideC.status, 201, JSON.stringify(pideC.datos));

    // A confirma a B: el único asiento queda ocupado.
    const confirmaB = await A.pedir('PATCH', `/api/v1/carpooling/${estado.viajeId}/confirm`, {
      body: { passenger_id: B.userId },
    });
    assert.equal(confirmaB.status, 200, JSON.stringify(confirmaB.datos));

    // Confirmar también a C debe fallar: no hay asientos y no puede haber sobreventa.
    const confirmaC = await A.pedir('PATCH', `/api/v1/carpooling/${estado.viajeId}/confirm`, {
      body: { passenger_id: C.userId },
    });
    assert.ok(confirmaC.status >= 400, `no debe permitirse sobreventa, devolvió ${confirmaC.status}`);

    const detalle = await A.pedir('GET', `/api/v1/carpooling/${estado.viajeId}`);
    assert.equal(detalle.status, 200);
    assert.equal(detalle.datos.data.available_seats, 0, 'el asiento debe figurar ocupado');

    // B aparece entre sus propias reservas.
    const reservasB = await B.pedir('GET', '/api/v1/carpooling/my/bookings');
    assert.equal(reservasB.status, 200);
    const reservas = reservasB.datos.data || [];
    assert.ok(
      reservas.some((r) => (r.route_id || r.id) === estado.viajeId),
      `el viaje debe figurar entre las reservas de B; recibido: ${JSON.stringify(reservasB.datos).slice(0, 300)}`
    );

    // Al cancelar B, el asiento vuelve a estar disponible.
    const cancela = await B.pedir('PATCH', `/api/v1/carpooling/${estado.viajeId}/cancel-booking`);
    assert.equal(cancela.status, 200, JSON.stringify(cancela.datos));
    const detalleFinal = await A.pedir('GET', `/api/v1/carpooling/${estado.viajeId}`);
    assert.equal(detalleFinal.datos.data.available_seats, 1, 'el asiento debe restaurarse tras la cancelación');
  });

  test('6. el almacenamiento conserva los objetos subidos y la eliminación los retira', async () => {
    const antes = almacenamiento.listStoredObjects();
    assert.equal(antes.length, 4, `se esperaban 4 objetos (imagen de feed, foto de artículo y dos PDF), hay ${antes.length}`);

    // Un archivo referenciado por una publicación no puede eliminarse.
    const enUso = await A.pedir('DELETE', `/api/v1/media/${estado.mediaFeed}`);
    assert.equal(enUso.status, 409, 'un archivo adjunto a una publicación no debe poder eliminarse');
    assert.equal(enUso.datos.code, 'ERR_MEDIA_IN_USE');

    // Al borrar la publicación se libera la referencia y la eliminación sí procede.
    const borraPost = await A.pedir('DELETE', `/api/v1/feed/${estado.postId}`);
    assert.equal(borraPost.status, 200, JSON.stringify(borraPost.datos));

    const borraMedia = await A.pedir('DELETE', `/api/v1/media/${estado.mediaFeed}`);
    assert.equal(borraMedia.status, 200, JSON.stringify(borraMedia.datos));

    const despues = almacenamiento.listStoredObjects();
    assert.equal(despues.length, 3, 'el objeto eliminado debe desaparecer del almacenamiento real');
    assert.ok(
      !despues.includes(`${MEDIA_BUCKET}/${estado.claveObjetoFeed}`),
      'la clave eliminada no debe seguir en el servidor de almacenamiento'
    );
  });
});
