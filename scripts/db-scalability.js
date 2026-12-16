#!/usr/bin/env node
'use strict';
/**
 * Escalabilidad integral de PostgreSQL (Fase 6): evaluación determinista de 1 000 a 200 000 filas.
 *
 * Evalúa con EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) las 7 consultas representativas del sistema:
 *   1. Feed sin filtros.
 *   2. Feed filtrado por facultad.
 *   3. Feed filtrado por escuela profesional.
 *   4. Paginación por cursor del historial de Chat Privado.
 *   5. Búsqueda y filtrado en Marketplace.
 *   6. Listado académico de Wiki-Files.
 *   7. Rutas activas de Carpooling (Ruta Sancristobalina).
 *   (+ paginación profunda OFFSET 1000 y búsqueda de usuario por correo institucional).
 *
 * En cada etapa (1k, 10k, 50k, 100k, 200k) compara ANTES y DESPUÉS de la migración 011
 * (idx_feed_posts_visible_created, idx_feed_posts_faculty_created), midiendo también tamaño de
 * índices, sobrecarga de escritura (INSERT) y comportamiento del pool de conexiones a 200k filas.
 *
 * Uso: npm run db:scalability  (variables opcionales DB_SCALE_STAGES, DB_SCALE_REPS)
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { Pool } = require('pg');
const { LoadEnvironment, seedAccounts, ROOT } = require('../tests/load/lib/load-stack');

const PG_DOC_DIR = path.join(ROOT, 'docs', '08-rendimiento', 'postgresql');
const MIGRATION_011_PATH = path.join(
  ROOT,
  'apps',
  'api',
  'src',
  'database',
  'migrations',
  'sql',
  '011_feed_scalability_index.sql'
);

const cfg = {
  etapas: (process.env.DB_SCALE_STAGES || '1000,10000,50000,100000,200000')
    .split(',')
    .map((n) => Number(n.trim())),
  repeticiones: Number(process.env.DB_SCALE_REPS || 7),
  cuentas: Number(process.env.DB_SCALE_ACCOUNTS || 6),
};

function assertStrictlyIsolatedDb(databaseUrl) {
  const parsed = new URL(databaseUrl);
  if (!['127.0.0.1', 'localhost'].includes(parsed.hostname)) {
    throw new Error(`SEGURIDAD: db-scalability rechazó host no local (${parsed.hostname}).`);
  }
  if (/supabase|onrender|upstash|vercel|socialunsch/i.test(databaseUrl)) {
    throw new Error('SEGURIDAD: db-scalability rechazó cadena asociada a infraestructura remota.');
  }
}

const CONSULTAS = [
  {
    id: 'feed-listado-sin-filtro',
    dominio: 'Feed (sin filtros)',
    descripcion: 'Primera página del feed general sin filtros (pantalla de inicio)',
    origen: 'packages/feed-domain/src/pg-feed.repository.ts → findFiltered()',
    sql: `SELECT f.id, f.user_id, f.faculty_id, f.professional_school_id, f.content, f.is_visible, f.created_at,
                 u.full_name as author_name, u.role as author_role
            FROM feed_posts f
            INNER JOIN users u ON f.user_id = u.id
           WHERE f.is_visible = true
           ORDER BY f.created_at DESC
           LIMIT $1 OFFSET $2`,
    valores: () => [20, 0],
  },
  {
    id: 'feed-filtrado-por-facultad',
    dominio: 'Feed (por facultad)',
    descripcion: 'Feed filtrado por facultad (usa idx_feed_posts_faculty_created tras migración 011)',
    origen: 'packages/feed-domain/src/pg-feed.repository.ts → findFiltered(facultyId)',
    sql: `SELECT f.id, f.user_id, f.faculty_id, f.professional_school_id, f.content, f.is_visible, f.created_at,
                 u.full_name as author_name, u.role as author_role
            FROM feed_posts f
            INNER JOIN users u ON f.user_id = u.id
           WHERE f.is_visible = true AND f.faculty_id = $1
           ORDER BY f.created_at DESC
           LIMIT $2 OFFSET $3`,
    valores: (ctx) => [ctx.facultyId, 20, 0],
  },
  {
    id: 'feed-filtrado-por-escuela',
    dominio: 'Feed (por escuela)',
    descripcion: 'Feed filtrado por escuela profesional (usa idx_feed_posts_school_created)',
    origen: 'packages/feed-domain/src/pg-feed.repository.ts → findFiltered(undefined, schoolId)',
    sql: `SELECT f.id, f.user_id, f.faculty_id, f.professional_school_id, f.content, f.is_visible, f.created_at,
                 u.full_name as author_name, u.role as author_role
            FROM feed_posts f
            INNER JOIN users u ON f.user_id = u.id
           WHERE f.is_visible = true AND f.professional_school_id = $1
           ORDER BY f.created_at DESC
           LIMIT $2 OFFSET $3`,
    valores: (ctx) => [ctx.schoolId, 20, 0],
  },
  {
    id: 'chat-historial-cursor',
    dominio: 'Chat Privado (cursor)',
    descripcion: 'Paginación hacia atrás por cursor compuesto (conversation_id, created_at DESC, id DESC)',
    origen: 'apps/api/src/modules/chat/chat.repository.ts → listMessages()',
    sql: `SELECT id, conversation_id, sender_id, origin, reference_id, body, client_message_id, created_at
            FROM chat_messages
           WHERE conversation_id = $1
             AND (created_at, id) < ($2::timestamptz, $3::uuid)
           ORDER BY created_at DESC, id DESC
           LIMIT $4`,
    valores: (ctx) => [ctx.conversationId, ctx.chatCursorCreatedAt, ctx.chatCursorId, 31],
  },
  {
    id: 'marketplace-busqueda',
    dominio: 'Marketplace (filtro y búsqueda)',
    descripcion: 'Exploración de artículos disponibles por categoría con conteo y término de búsqueda',
    origen: 'apps/api/src/modules/marketplace/marketplace.service.ts → listItems()',
    sql: `SELECT mi.id, mi.seller_id, mi.title, mi.description, mi.category, mi.condition,
                 mi.price_cents, mi.currency, mi.is_barter, mi.delivery_location,
                 mi.delivery_pavilion_code, mi.status, mi.created_at, mi.updated_at,
                 u.full_name AS seller_name, u.role AS seller_role, ps.name AS seller_school,
                 COUNT(*) OVER()::int AS total_count
            FROM marketplace_items mi
            INNER JOIN users u ON u.id = mi.seller_id
            LEFT JOIN professional_schools ps ON ps.id = u.professional_school_id
           WHERE mi.is_visible = true
             AND mi.status = $1
             AND mi.category = $2
             AND (mi.title ILIKE $3 OR mi.description ILIKE $3 OR mi.delivery_location ILIKE $3)
           ORDER BY mi.created_at DESC
           LIMIT $4 OFFSET $5`,
    valores: () => ['available', 'Libros / Copias', '%ingenieria%', 20, 0],
  },
  {
    id: 'wiki-listado',
    dominio: 'Wiki-Files (listado)',
    descripcion: 'Listado paginado de material académico publicado filtrado por facultad y escuela',
    origen: 'apps/api/src/modules/wiki/wiki.service.ts → listFiles()',
    sql: `SELECT af.id, af.owner_id, u.full_name AS owner_name,
                 COALESCE(af.faculty_id, ps.faculty_id) AS faculty_id,
                 fac.name AS faculty_name,
                 af.school_id, ps.name AS school_name,
                 af.course_name, af.academic_cycle, af.material_type,
                 af.title, af.description, af.tags,
                 af.mime_type, af.file_size_bytes, af.original_filename,
                 af.votes_count, af.credit_cost, af.status, af.created_at, af.updated_at,
                 EXISTS (
                   SELECT 1 FROM academic_file_votes v WHERE v.file_id = af.id AND v.user_id = $1
                 ) AS voted_by_me,
                 EXISTS (
                   SELECT 1 FROM file_downloads fd WHERE fd.file_id = af.id AND fd.downloader_id = $1
                 ) AS downloaded_this_semester,
                 COUNT(*) OVER()::int AS total_count
            FROM academic_files af
            INNER JOIN users u ON u.id = af.owner_id
            LEFT JOIN professional_schools ps ON ps.id = af.school_id
            LEFT JOIN faculties fac ON fac.id = COALESCE(af.faculty_id, ps.faculty_id)
           WHERE af.is_visible = true
             AND af.status = 'FILE_PUBLISHED'
             AND af.school_id = $2
           ORDER BY af.created_at DESC
           LIMIT $3 OFFSET $4`,
    valores: (ctx) => [ctx.viewerUserId, ctx.schoolId, 20, 0],
  },
  {
    id: 'carpooling-rutas-activas',
    dominio: 'Carpooling (rutas activas)',
    descripcion: 'Rutas activas con asientos disponibles y salida futura ordenadas por hora de partida',
    origen: 'apps/api/src/modules/carpooling/carpooling.repository.ts → findActiveRoutes()',
    sql: `SELECT id as route_id, driver_id, origin_district, destination, departure_time,
                 available_seats, COALESCE(total_seats, available_seats) as total_seats,
                 price_soles, driver_alias, status, notes
            FROM carpooling_routes
           WHERE available_seats > 0
             AND status = 'active'
             AND departure_time > NOW()
           ORDER BY departure_time ASC`,
    valores: () => [],
  },
  {
    id: 'feed-listado-pagina-profunda',
    dominio: 'Feed (paginación OFFSET 1000)',
    descripcion: 'Paginación profunda OFFSET 1000 para evaluar costo lineal de desplazamiento',
    origen: 'packages/feed-domain/src/pg-feed.repository.ts → findFiltered()',
    sql: `SELECT f.id, f.user_id, f.faculty_id, f.professional_school_id, f.content, f.is_visible, f.created_at,
                 u.full_name as author_name, u.role as author_role
            FROM feed_posts f
            INNER JOIN users u ON f.user_id = u.id
           WHERE f.is_visible = true
           ORDER BY f.created_at DESC
           LIMIT $1 OFFSET $2`,
    valores: () => [20, 1000],
  },
];

function percentil(ordenados, p) {
  if (ordenados.length === 0) return null;
  return ordenados[Math.min(ordenados.length - 1, Math.ceil((p / 100) * ordenados.length) - 1)];
}

function gitInfo() {
  const sh = (args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
  try {
    return {
      commit: sh(['rev-parse', 'HEAD']),
      commitCorto: sh(['rev-parse', '--short', 'HEAD']),
      rama: sh(['rev-parse', '--abbrev-ref', 'HEAD']),
    };
  } catch {
    return { commit: 'desconocido', commitCorto: 'desconocido', rama: 'desconocida' };
  }
}

function resumirPlan(plan) {
  const raiz = plan.Plan;
  const nodos = [];
  const indicesUsados = new Set();
  let filasExaminadasScan = 0;
  let seqScans = 0;
  let indexScans = 0;

  const recorrer = (n) => {
    const tipo = n['Node Type'];
    if (n['Index Name']) indicesUsados.add(n['Index Name']);
    if (tipo === 'Seq Scan') seqScans += 1;
    if (tipo.includes('Index Scan') || tipo.includes('Index Only Scan') || tipo === 'Bitmap Index Scan') {
      indexScans += 1;
    }
    if (tipo.includes('Scan')) {
      const loops = n['Actual Loops'] || 1;
      const devueltas = (n['Actual Rows'] || 0) * loops;
      const descartadas = ((n['Rows Removed by Filter'] || 0) + (n['Rows Removed by Index Recheck'] || 0)) * loops;
      filasExaminadasScan += devueltas + descartadas;
    }
    nodos.push(
      tipo +
        (n['Relation Name'] ? ` sobre ${n['Relation Name']}` : '') +
        (n['Index Name'] ? ` (${n['Index Name']})` : '')
    );
    for (const hijo of n.Plans || []) recorrer(hijo);
  };
  recorrer(raiz);

  return {
    tiempoPlanificacionMs: Number((plan['Planning Time'] ?? 0).toFixed(3)),
    tiempoEjecucionMs: Number((plan['Execution Time'] ?? 0).toFixed(3)),
    nodoRaiz: raiz['Node Type'],
    nodos,
    indicesUsados: Array.from(indicesUsados),
    seqScans,
    indexScans,
    usaSeqScan: seqScans > 0,
    usaIndice: indexScans > 0,
    ordenaEnMemoria: nodos.some((n) => n.startsWith('Sort')),
    filasDevueltasRaiz: raiz['Actual Rows'] ?? null,
    filasExaminadasScan,
    sharedHitBlocks: raiz['Shared Hit Blocks'] ?? 0,
    sharedReadBlocks: raiz['Shared Read Blocks'] ?? 0,
    tempWrittenBlocks: raiz['Temp Written Blocks'] ?? 0,
    bloquesLeidosCompartidos: (raiz['Shared Hit Blocks'] ?? 0) + (raiz['Shared Read Blocks'] ?? 0),
  };
}

async function medirConsulta(client, consulta, ctx) {
  const valores = consulta.valores(ctx);
  await client.query({ text: consulta.sql, values: valores });

  const tiempos = [];
  for (let i = 0; i < cfg.repeticiones; i += 1) {
    const t0 = process.hrtime.bigint();
    await client.query({ text: consulta.sql, values: valores });
    tiempos.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  tiempos.sort((a, b) => a - b);

  const explain = await client.query({
    text: `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${consulta.sql}`,
    values: valores,
  });

  return {
    id: consulta.id,
    dominio: consulta.dominio,
    descripcion: consulta.descripcion,
    origen: consulta.origen,
    repeticiones: tiempos.length,
    latenciaMs: {
      min: Number(tiempos[0].toFixed(3)),
      mediana: Number(percentil(tiempos, 50).toFixed(3)),
      p95: Number(percentil(tiempos, 95).toFixed(3)),
      max: Number(tiempos[tiempos.length - 1].toFixed(3)),
    },
    plan: resumirPlan(explain.rows[0]['QUERY PLAN'][0]),
  };
}

async function medirSobrecargaEscritura(client, ctx) {
  // Mide el tiempo mediano de insertar un lote de 100 publicaciones dentro de una transacción
  // revertida al final (ROLLBACK), para no alterar el conteo determinista de filas de la etapa.
  const muestras = [];
  for (let rep = 0; rep < 5; rep += 1) {
    await client.query('BEGIN');
    const t0 = process.hrtime.bigint();
    await client.query(
      `INSERT INTO feed_posts (user_id, faculty_id, professional_school_id, content, is_visible, created_at)
       SELECT $1::uuid, $2::int, $3::int,
              'Escritura de medicion de sobrecarga de indices ' || g::text,
              true,
              NOW() - (g * INTERVAL '1 second')
         FROM generate_series(1, 100) g`,
      [ctx.viewerUserId, ctx.facultyId, ctx.schoolId]
    );
    const dtMs = Number(process.hrtime.bigint() - t0) / 1e6;
    await client.query('ROLLBACK');
    muestras.push(dtMs);
  }
  muestras.sort((a, b) => a - b);
  return {
    loteFilas: 100,
    repeticiones: muestras.length,
    medianaLoteMs: Number(percentil(muestras, 50).toFixed(3)),
    porFilaMs: Number((percentil(muestras, 50) / 100).toFixed(4)),
  };
}

async function medirComportamientoPool(databaseUrl, etiqueta) {
  assertStrictlyIsolatedDb(databaseUrl);
  const pool = new Pool({ connectionString: databaseUrl, max: 10, idleTimeoutMillis: 5000 });
  const sql = CONSULTAS[0].sql;
  const concurrencia = 50;
  try {
    // Calentar conexiones del pool
    await Promise.all(Array.from({ length: 10 }, () => pool.query('SELECT 1')));

    let maxWaiting = 0;
    const latencias = [];
    const inicio = process.hrtime.bigint();
    await Promise.all(
      Array.from({ length: concurrencia }, async () => {
        const t0 = process.hrtime.bigint();
        const p = pool.query(sql, [20, 0]);
        if (pool.waitingCount > maxWaiting) maxWaiting = pool.waitingCount;
        await p;
        latencias.push(Number(process.hrtime.bigint() - t0) / 1e6);
      })
    );
    const duracionTotalMs = Number(process.hrtime.bigint() - inicio) / 1e6;
    latencias.sort((a, b) => a - b);
    return {
      modo: etiqueta,
      poolMax: 10,
      consultasConcurrentes: concurrencia,
      duracionTotalMs: Number(duracionTotalMs.toFixed(3)),
      colaEsperaMax: maxWaiting,
      conexionesTotalesPool: pool.totalCount,
      latenciaClienteMs: {
        p50: Number(percentil(latencias, 50).toFixed(3)),
        p95: Number(percentil(latencias, 95).toFixed(3)),
        max: Number(latencias[latencias.length - 1].toFixed(3)),
      },
    };
  } finally {
    await pool.end().catch(() => {});
  }
}

async function sembrarDatosDeterministasDominio(client, ctx) {
  await client.query('SET synchronous_commit = off');
  await client.query('SELECT setseed(0.2722212)');

  // 1. Conversación y 12 000 mensajes paginados por cursor
  const lowHigh = [ctx.authorIds[0], ctx.authorIds[1]].sort();
  const convRes = await client.query(
    `INSERT INTO conversations (user_low_id, user_high_id, last_message_at, last_message_preview)
     VALUES ($1, $2, NOW(), 'Mensaje determinista para prueba de cursor')
     ON CONFLICT (user_low_id, user_high_id) DO UPDATE SET updated_at = NOW()
     RETURNING id`,
    lowHigh
  );
  const convId = convRes.rows[0].id;
  await client.query(
    `INSERT INTO conversation_participants (conversation_id, user_id)
     VALUES ($1, $2), ($1, $3) ON CONFLICT DO NOTHING`,
    [convId, lowHigh[0], lowHigh[1]]
  );
  await client.query(
    `INSERT INTO chat_messages (conversation_id, sender_id, origin, body, created_at)
     SELECT $1::uuid,
            CASE WHEN g % 2 = 0 THEN $2::uuid ELSE $3::uuid END,
            'matchmaking',
            'Mensaje sintetico de historial numero ' || g::text || ' para evaluacion de paginacion por cursor.',
            NOW() - ((12000 - g) * INTERVAL '10 seconds')
       FROM generate_series(1, 12000) g`,
    [convId, lowHigh[0], lowHigh[1]]
  );
  const cursorRow = (
    await client.query(
      `SELECT id, created_at FROM chat_messages
        WHERE conversation_id = $1
        ORDER BY created_at DESC, id DESC
        OFFSET 50 LIMIT 1`,
      [convId]
    )
  ).rows[0];

  // 2. Marketplace: 8 000 artículos distribuidos entre categorías, estados y términos
  await client.query(
    `INSERT INTO marketplace_items (
       seller_id, title, description, category, condition, price_cents, currency,
       is_barter, delivery_location, status, is_visible, created_at
     )
     SELECT $1::uuid,
            CASE WHEN g % 4 = 0 THEN 'Libro de Ingenieria de Software #' || g::text
                 ELSE 'Material universitario general #' || g::text END,
            'Descripcion determinista del articulo ' || g::text || ' disponible en ciudad universitaria.',
            (ARRAY['Libros / Copias','Útiles de Escritorio','Herramientas / Equipos','Snacks / Comida','Otros'])[(g % 5) + 1],
            (ARRAY['new','like_new','used']::item_condition[])[(g % 3) + 1],
            1500 + (g % 5000),
            'PEN',
            false,
            'Pabellon central UNSCH',
            (ARRAY['available','available','reserved','sold'])[(g % 4) + 1],
            true,
            NOW() - (g * INTERVAL '30 seconds')
       FROM generate_series(1, 8000) g`,
    [ctx.authorIds[0]]
  );

  // 3. Wiki-Files: 8 000 archivos académicos distribuidos en las escuelas reales
  await client.query(
    `INSERT INTO academic_files (
       owner_id, faculty_id, school_id, academic_cycle, material_type, title, description,
       course_name, file_url, mime_type, file_size_bytes, original_filename, credit_cost,
       status, is_visible, created_at
     )
     SELECT $1::uuid,
            s.faculty_id,
            s.id,
            ((g % 10) + 1),
            (ARRAY['examen','practica','apuntes','guia','proyecto'])[(g % 5) + 1],
            'Guia academica IS-488 #' || g::text,
            'Apuntes sinteticos para validacion de escalabilidad en Wiki-Files.',
            'Arquitectura de Software',
            'https://storage.local/wiki/' || g::text || '.pdf',
            'application/pdf',
            245760,
            'archivo-' || g::text || '.pdf',
            1,
            'FILE_PUBLISHED',
            true,
            NOW() - (g * INTERVAL '45 seconds')
       FROM generate_series(1, 8000) g
       INNER JOIN LATERAL (
         SELECT id, faculty_id FROM professional_schools
          ORDER BY id OFFSET (g % $2::int) LIMIT 1
       ) s ON true`,
    [ctx.authorIds[1], ctx.totalSchools]
  );

  // 4. Carpooling: 4 000 viajes (mezcla de activos futuros, vencidos, completados y llenos)
  await client.query(
    `INSERT INTO carpooling_routes (
       driver_id, origin_district, destination, departure_time, available_seats, total_seats,
       price_soles, driver_alias, status, notes, created_at
     )
     SELECT $1::uuid,
            (ARRAY['Ayacucho','Jesús Nazareno','San Juan Bautista','Carmen Alto'])[(g % 4) + 1],
            'Ciudad Universitaria UNSCH',
            CASE WHEN g % 10 = 0 THEN NOW() + ((g % 300) + 10) * INTERVAL '1 minute'
                 ELSE NOW() - ((g % 5000) + 10) * INTERVAL '1 minute' END,
            CASE WHEN g % 7 = 0 THEN 0 ELSE ((g % 3) + 1) END,
            4,
            2.50,
            'Conductor Escala',
            (ARRAY['active','active','completed','cancelled'])[(g % 4) + 1],
            'Ruta sintetica determinista',
            NOW() - (g * INTERVAL '1 minute')
       FROM generate_series(1, 4000) g`,
    [ctx.authorIds[2]]
  );

  await client.query('ANALYZE conversations, chat_messages, marketplace_items, academic_files, carpooling_routes');

  return {
    conversationId: convId,
    chatCursorCreatedAt: cursorRow.created_at.toISOString(),
    chatCursorId: cursorRow.id,
  };
}

async function sembrarFeedDeterminista(client, cantidad, offsetBase, ctx) {
  await client.query('SET synchronous_commit = off');
  await client.query('SELECT setseed(0.2722212)');
  const batch = 5000;
  let insertadas = 0;
  while (insertadas < cantidad) {
    const n = Math.min(batch, cantidad - insertadas);
    const base = offsetBase + insertadas;
    await client.query(
      `INSERT INTO feed_posts (user_id, faculty_id, professional_school_id, content, is_visible, created_at)
       SELECT ($1::uuid[])[((($2::int + g) % $3::int) + 1)],
              ($4::int[])[((($2::int + g) % $5::int) + 1)],
              ($6::int[])[((($2::int + g) % $5::int) + 1)],
              'Publicacion sintetica determinista #' || ($2::int + g)::text ||
              ' distribuida entre escuelas y facultades reales de la UNSCH para evaluar planes EXPLAIN ANALYZE.',
              CASE WHEN ($2::int + g) % 50 = 0 THEN false ELSE true END,
              NOW() - ((($2::int + g) * 73) % (180 * 86400)) * INTERVAL '1 second'
         FROM generate_series(1, $7::int) g`,
      [
        ctx.authorIds,
        base,
        ctx.authorIds.length,
        ctx.schoolFacultyIds,
        ctx.totalSchools,
        ctx.schoolIds,
        n,
      ]
    );
    insertadas += n;
  }
  await client.query('ANALYZE feed_posts');
}

async function alternarIndices011(client, activar) {
  if (activar) {
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_feed_posts_visible_created
          ON feed_posts (created_at DESC)
          WHERE is_visible = true;
      CREATE INDEX IF NOT EXISTS idx_feed_posts_faculty_created
          ON feed_posts (faculty_id, created_at DESC)
          WHERE is_visible = true;
      ANALYZE feed_posts;
    `);
  } else {
    await client.query(`
      DROP INDEX IF EXISTS idx_feed_posts_visible_created;
      DROP INDEX IF EXISTS idx_feed_posts_faculty_created;
      ANALYZE feed_posts;
    `);
  }
}

async function obtenerTamanosRelacion(client) {
  const r = await client.query(`
    SELECT
      (SELECT count(*)::int FROM feed_posts) AS filas,
      pg_relation_size('feed_posts')::bigint AS heap_bytes,
      pg_indexes_size('feed_posts')::bigint AS indexes_bytes,
      pg_total_relation_size('feed_posts')::bigint AS total_bytes,
      COALESCE(pg_relation_size(to_regclass('public.idx_feed_posts_visible_created')), 0)::bigint AS idx_visible_bytes,
      COALESCE(pg_relation_size(to_regclass('public.idx_feed_posts_faculty_created')), 0)::bigint AS idx_faculty_bytes
  `);
  const row = r.rows[0];
  const toMb = (b) => Number((Number(b) / 1024 ** 2).toFixed(3));
  return {
    filas: row.filas,
    tablaHeapMb: toMb(row.heap_bytes),
    indicesTotalMb: toMb(row.indexes_bytes),
    relacionTotalMb: toMb(row.total_bytes),
    idxFeedVisibleCreatedMb: toMb(row.idx_visible_bytes),
    idxFeedFacultyCreatedMb: toMb(row.idx_faculty_bytes),
  };
}

async function main() {
  console.log('=== SOCIAL-UNSCH · Escalabilidad PostgreSQL (1k a 200k filas · 7 dominios · Antes/Después 011) ===');
  const env = new LoadEnvironment({ cacheEnabled: true, apiPort: 3620 });
  const migrationSql = fs.readFileSync(MIGRATION_011_PATH, 'utf8');

  const evidencia = {
    generadoEn: new Date().toISOString(),
    git: gitInfo(),
    maquina: {
      plataforma: `${os.platform()} ${os.release()}`,
      cpuModelo: os.cpus()[0]?.model.trim() ?? 'desconocido',
      cpuNucleosLogicos: os.cpus().length,
      memoriaTotalGb: Number((os.totalmem() / 1024 ** 3).toFixed(2)),
      node: process.version,
    },
    configuracion: cfg,
    migracionEvaluada: {
      archivo: 'apps/api/src/database/migrations/sql/011_feed_scalability_index.sql',
      indices: ['idx_feed_posts_visible_created', 'idx_feed_posts_faculty_created'],
    },
    advertencias: [
      'Ejecutado exclusivamente contra contenedor local desechable postgres:15-alpine; prohibido contra Supabase de producción.',
      'Dataset sintético determinista distribuido entre las 31 escuelas y 9 facultades institucionales.',
    ],
    volumenesAuxiliares: {
      chatMessages: 12000,
      marketplaceItems: 8000,
      academicFiles: 8000,
      carpoolingRoutes: 4000,
    },
    etapas: [],
    comportamientoPool200k: null,
    comparacion200k: [],
  };

  try {
    await env.startInfra();
    assertStrictlyIsolatedDb(env.infra.databaseUrl);
    await env.startApi();

    const escuelas = await env.withDb(async (c) =>
      (await c.query('SELECT id, faculty_id FROM professional_schools ORDER BY id ASC')).rows
    );
    const escuelaObjetivo = escuelas[0];
    const cuentas = await seedAccounts(env.baseUrl, cfg.cuentas, {
      schoolId: escuelaObjetivo.id,
      prefix: 'escala',
    });
    await env.stopApi();

    const version = await env.withDb(async (c) => (await c.query('SHOW server_version')).rows[0].server_version);
    evidencia.postgres = { version };

    const ctx = {
      schoolId: escuelaObjetivo.id,
      facultyId: escuelaObjetivo.faculty_id,
      totalSchools: escuelas.length,
      schoolIds: escuelas.map((s) => s.id),
      schoolFacultyIds: escuelas.map((s) => s.faculty_id),
      authorIds: cuentas.map((a) => a.userId),
      viewerUserId: cuentas[0].userId,
      email: cuentas[0].email,
      conversationId: null,
      chatCursorCreatedAt: null,
      chatCursorId: null,
    };

    console.log('Sembrando volúmenes deterministas de Chat (12k), Marketplace (8k), Wiki (8k) y Carpooling (4k)...');
    const domCtx = await env.withDb((c) => sembrarDatosDeterministasDominio(c, ctx));
    Object.assign(ctx, domCtx);

    let acumulado = 0;
    for (const objetivo of cfg.etapas) {
      const aAnadir = objetivo - acumulado;
      if (aAnadir > 0) {
        console.log(`\n[Etapa ${objetivo.toLocaleString('es-PE')} filas] Sembrando +${aAnadir} publicaciones deterministas...`);
        await env.withDb((c) => sembrarFeedDeterminista(c, aAnadir, acumulado, ctx));
        acumulado = objetivo;
      }

      // 1. Medición ANTES de los índices de la migración 011
      const antes011 = await env.withDb(async (client) => {
        await alternarIndices011(client, false);
        const tamanos = await obtenerTamanosRelacion(client);
        const escritura = await medirSobrecargaEscritura(client, ctx);
        const consultas = [];
        for (const q of CONSULTAS) {
          consultas.push(await medirConsulta(client, q, ctx));
        }
        return { tamanos, escritura, consultas };
      });

      let poolSin011 = null;
      if (objetivo === Math.max(...cfg.etapas)) {
        poolSin011 = await medirComportamientoPool(env.infra.databaseUrl, 'sin-migracion-011');
      }

      // 2. Medición DESPUÉS de aplicar los índices de la migración 011
      const despues011 = await env.withDb(async (client) => {
        await alternarIndices011(client, true);
        const tamanos = await obtenerTamanosRelacion(client);
        const escritura = await medirSobrecargaEscritura(client, ctx);
        const consultas = [];
        for (const q of CONSULTAS) {
          const r = await medirConsulta(client, q, ctx);
          const prev = antes011.consultas.find((p) => p.id === q.id);
          console.log(
            `  · ${q.id.padEnd(28)} | antes: ${String(prev.latenciaMs.mediana).padStart(7)} ms (${prev.plan.usaSeqScan ? 'SeqScan' : 'Index  '}) → después: ${String(r.latenciaMs.mediana).padStart(7)} ms (${r.plan.usaSeqScan ? 'SeqScan' : 'Index  '})`
          );
          consultas.push(r);
        }
        return { tamanos, escritura, consultas };
      });

      let poolCon011 = null;
      if (objetivo === Math.max(...cfg.etapas)) {
        poolCon011 = await medirComportamientoPool(env.infra.databaseUrl, 'con-migracion-011');
        evidencia.comportamientoPool200k = { sinMigracion011: poolSin011, conMigracion011: poolCon011 };
      }

      evidencia.etapas.push({
        publicacionesObjetivo: objetivo,
        antesMigracion011: antes011,
        despuesMigracion011: despues011,
      });
    }

    const ultima = evidencia.etapas[evidencia.etapas.length - 1];
    evidencia.comparacion200k = CONSULTAS.map((q) => {
      const a = ultima.antesMigracion011.consultas.find((c) => c.id === q.id);
      const d = ultima.despuesMigracion011.consultas.find((c) => c.id === q.id);
      const mejoraMedianaPct =
        a.latenciaMs.mediana > 0
          ? Number((((a.latenciaMs.mediana - d.latenciaMs.mediana) / a.latenciaMs.mediana) * 100).toFixed(2))
          : 0;
      const mejoraExecPlanPct =
        a.plan.tiempoEjecucionMs > 0
          ? Number((((a.plan.tiempoEjecucionMs - d.plan.tiempoEjecucionMs) / a.plan.tiempoEjecucionMs) * 100).toFixed(2))
          : 0;
      return {
        id: q.id,
        dominio: q.dominio,
        antesMedianaMs: a.latenciaMs.mediana,
        despuesMedianaMs: d.latenciaMs.mediana,
        mejoraMedianaPct,
        antesExecExplainMs: a.plan.tiempoEjecucionMs,
        despuesExecExplainMs: d.plan.tiempoEjecucionMs,
        mejoraExecExplainPct: mejoraExecPlanPct,
        antesPlan: a.plan.nodos[0],
        despuesPlan: d.plan.nodos[0],
        antesUsaSeqScan: a.plan.usaSeqScan,
        despuesUsaSeqScan: d.plan.usaSeqScan,
        indicesUsadosDespues: d.plan.indicesUsados,
        filasExaminadasAntes: a.plan.filasExaminadasScan,
        filasExaminadasDespues: d.plan.filasExaminadasScan,
        buffersAntes: a.plan.bloquesLeidosCompartidos,
        buffersDespues: d.plan.bloquesLeidosCompartidos,
      };
    });
  } finally {
    await env.stop().catch(() => {});
  }

  fs.mkdirSync(PG_DOC_DIR, { recursive: true });
  const fecha = new Date().toISOString().slice(0, 10);
  const salidaJson = path.join(PG_DOC_DIR, `postgres-escalabilidad-${fecha}.json`);
  fs.writeFileSync(salidaJson, JSON.stringify(evidencia, null, 2), 'utf8');
  fs.writeFileSync(path.join(PG_DOC_DIR, '011_feed_scalability_index.sql'), migrationSql, 'utf8');
  console.log(`\nEvidencia escrita en ${path.relative(ROOT, salidaJson)}`);
}

main().catch((error) => {
  console.error('La medición de escalabilidad falló:', error.message);
  process.exitCode = 1;
});
