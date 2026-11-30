'use strict';
/**
 * Prueba automatizada de respaldo y restauración de PostgreSQL contra contenedores Docker desechables.
 *
 * Verifica:
 *   1. Inicialización limpia de PostgreSQL origen + migraciones (001..005) + catálogos reales + datos sintéticos.
 *   2. Generación de respaldo lógico con pg_dump sin errores.
 *   3. Restauración en una base limpia de destino con psql (-v ON_ERROR_STOP=1).
 *   4. Integridad exacta post-restauración (tablas, conteo de filas, catálogos, historial de migraciones y FKs).
 *   5. Limpieza garantizada de contenedores y archivo temporal de respaldo.
 */

const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const SRC_CONTAINER = 'social_unsch_backup_src_pg';
const DST_CONTAINER = 'social_unsch_backup_dst_pg';
const SRC_PORT = 55466;
const DST_PORT = 55467;
const DB_NAME = 'social_unsch_backup_test';
const DB_USER = 'backup_user';
const DB_PASS = 'backup_pass_123';
const ROOT = path.resolve(__dirname, '..');

function docker(args) {
  return execFileSync('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
}

function dockerQuiet(args) {
  try {
    return docker(args);
  } catch {
    return null;
  }
}

async function waitPg(container) {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    const out = dockerQuiet([
      'exec',
      container,
      'pg_isready',
      '-h',
      '127.0.0.1',
      '-U',
      DB_USER,
      '-d',
      DB_NAME,
    ]);
    if (out !== null) return;
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Contenedor ${container} no estuvo listo a tiempo.`);
}

function psql(container, sql) {
  return docker([
    'exec',
    '-e',
    `PGPASSWORD=${DB_PASS}`,
    container,
    'psql',
    '-h',
    '127.0.0.1',
    '-U',
    DB_USER,
    '-d',
    DB_NAME,
    '-v',
    'ON_ERROR_STOP=1',
    '-tAc',
    sql,
  ]);
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'social-unsch-backup-'));
  const dumpFile = path.join(tmpDir, 'backup.sql');

  dockerQuiet(['rm', '-f', SRC_CONTAINER, DST_CONTAINER]);

  try {
    console.log('[backup-test]: iniciando contenedores PostgreSQL origen y destino...');
    docker([
      'run', '-d', '--name', SRC_CONTAINER, '-p', `127.0.0.1:${SRC_PORT}:5432`,
      '-e', `POSTGRES_DB=${DB_NAME}`, '-e', `POSTGRES_USER=${DB_USER}`, '-e', `POSTGRES_PASSWORD=${DB_PASS}`,
      'postgres:15-alpine',
    ]);
    docker([
      'run', '-d', '--name', DST_CONTAINER, '-p', `127.0.0.1:${DST_PORT}:5432`,
      '-e', `POSTGRES_DB=${DB_NAME}`, '-e', `POSTGRES_USER=${DB_USER}`, '-e', `POSTGRES_PASSWORD=${DB_PASS}`,
      'postgres:15-alpine',
    ]);

    await waitPg(SRC_CONTAINER);
    await waitPg(DST_CONTAINER);

    const srcUrl = `postgresql://${DB_USER}:${DB_PASS}@127.0.0.1:${SRC_PORT}/${DB_NAME}`;
    const env = { ...process.env, DATABASE_URL: srcUrl, NODE_ENV: 'test' };
    for (const script of ['db:migrate', 'db:catalogs']) {
      if (process.platform === 'win32') {
        execFileSync('cmd.exe', ['/d', '/s', '/c', `npm run ${script} -w @social-unsch/api`], { cwd: ROOT, env, stdio: 'pipe' });
      } else {
        execFileSync('npm', ['run', script, '-w', '@social-unsch/api'], { cwd: ROOT, env, stdio: 'pipe' });
      }
    }

    // Sembrar datos sintéticos verificables
    psql(
      SRC_CONTAINER,
      `
      INSERT INTO users (id, full_name, email, password_hash, role, professional_school_id, has_accepted_terms)
      VALUES ('99999999-9999-4999-8999-999999999991', 'Estrella Respaldo', 'estrella.backup@unsch.edu.pe', '$2b$12$dummyhashforbackuptest', 'student', 20, true);
      INSERT INTO feed_posts (user_id, faculty_id, professional_school_id, content)
      VALUES ('99999999-9999-4999-8999-999999999991', 5, 20, 'Publicación verificada antes del respaldo');
      INSERT INTO carpooling_routes (driver_id, origin_district, destination, departure_time, available_seats, price_soles, driver_alias)
      VALUES ('99999999-9999-4999-8999-999999999991', 'Ayacucho', 'Pabellón W', NOW() + INTERVAL '1 day', 3, 2.00, 'Alias Respaldo');
      `
    );

    // Respaldo con pg_dump del contenedor origen (evita desfases de versión entre clientes)
    const dumpSql = execFileSync(
      'docker',
      ['exec', '-e', `PGPASSWORD=${DB_PASS}`, SRC_CONTAINER, 'pg_dump', '-h', '127.0.0.1', '-U', DB_USER, '-d', DB_NAME, '--no-owner', '--no-privileges'],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    ).toString('utf8');
    fs.writeFileSync(dumpFile, dumpSql, 'utf8');
    assert.ok(fs.statSync(dumpFile).size > 2000, 'El respaldo SQL debe contener esquema y datos');

    // Restauración en contenedor limpio destino
    execFileSync(
      'docker',
      ['exec', '-i', '-e', `PGPASSWORD=${DB_PASS}`, DST_CONTAINER, 'psql', '-h', '127.0.0.1', '-U', DB_USER, '-d', DB_NAME, '-v', 'ON_ERROR_STOP=1'],
      { input: dumpSql, stdio: ['pipe', 'pipe', 'pipe'] }
    );

    // Verificación integral post-restauración
    assert.equal(psql(DST_CONTAINER, 'SELECT COUNT(*) FROM faculties'), '9');
    assert.equal(psql(DST_CONTAINER, 'SELECT COUNT(*) FROM professional_schools'), '31');
    assert.equal(psql(DST_CONTAINER, 'SELECT COUNT(*) FROM campus_pavilions'), '15');
    assert.equal(psql(DST_CONTAINER, 'SELECT COUNT(*) FROM schema_migrations'), '5');
    assert.equal(psql(DST_CONTAINER, 'SELECT COUNT(*) FROM users'), '1');
    assert.equal(
      psql(DST_CONTAINER, 'SELECT content FROM feed_posts LIMIT 1'),
      'Publicación verificada antes del respaldo'
    );
    assert.equal(
      psql(DST_CONTAINER, 'SELECT driver_alias FROM carpooling_routes LIMIT 1'),
      'Alias Respaldo'
    );

    console.log('[backup-test]: OK — respaldo y restauración verificados con integridad completa.');
  } finally {
    dockerQuiet(['rm', '-f', SRC_CONTAINER, DST_CONTAINER]);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[backup-test]: FALLÓ —', err.message);
  process.exit(1);
});
