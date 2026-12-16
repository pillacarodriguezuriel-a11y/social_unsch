'use strict';
/**
 * Prueba automatizada de extremo a extremo del flujo de respaldo cifrado (gzip + AES-256-GCM),
 * detección de manipulación/clave errónea, retención y restauración limpia en PostgreSQL (Resuelve P-31).
 *
 * Verifica contra dos contenedores Docker desechables (`postgres:15-alpine`):
 *   1. Inicialización de PostgreSQL origen + aplicación de las 11 migraciones (`001`..`011`) + catálogos + datos sintéticos.
 *   2. Ejecución real de `scripts/backup-postgres.js --encrypt --retain-days 7` produciendo un archivo `.sql.gz.enc`
 *      sin texto SQL legible en disco y purgando respaldos vencidos.
 *   3. Rechazo criptográfico (código != 0) cuando se intenta descifrar con `BACKUP_PASSPHRASE` incorrecta
 *      o cuando se altera 1 byte del ciphertext (autenticación GCM).
 *   4. Descifrado con `scripts/backup-postgres.js --decrypt` y restauración limpia con `psql -v ON_ERROR_STOP=1`
 *      en el contenedor destino.
 *   5. Verificación exacta post-restauración: 11 migraciones (`001`..`011`), 9 facultades, 31 escuelas, 15 pabellones,
 *      usuarios, publicaciones del feed, rutas de carpooling e índices `idx_feed_posts_visible_created` / `idx_feed_posts_faculty_created` (`011`).
 */

const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const SRC_CONTAINER = 'social_unsch_backup_src_pg';
const DST_CONTAINER = 'social_unsch_backup_dst_pg';
const SRC_PORT = 55466;
const DST_PORT = 55467;
const DB_NAME = 'social_unsch_backup_test';
const DB_USER = 'backup_user';
const DB_PASS = 'backup_pass_123';
const TEST_PASSPHRASE = 'ClaveDePruebaCifrado#UNSCH2026!';
const ROOT = path.resolve(__dirname, '..');
const BACKUP_SCRIPT = path.join(ROOT, 'scripts', 'backup-postgres.js');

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
  const staleFile = path.join(tmpDir, 'social_unsch_old.sql.gz.enc');
  const encFile = path.join(tmpDir, 'social_unsch_encrypted.sql.gz.enc');
  const tamperedFile = path.join(tmpDir, 'social_unsch_tampered.sql.gz.enc');
  const restoredSqlFile = path.join(tmpDir, 'restored.sql');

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

    const expectedMigrations = psql(SRC_CONTAINER, 'SELECT COUNT(*) FROM schema_migrations');
    assert.equal(expectedMigrations, '11', `Se esperaban las 11 migraciones aplicadas (001..011), encontradas: ${expectedMigrations}`);

    // Sembrar datos sintéticos verificables
    psql(
      SRC_CONTAINER,
      `
      INSERT INTO users (id, full_name, email, password_hash, role, professional_school_id, has_accepted_terms)
      VALUES ('99999999-9999-4999-8999-999999999991', 'Estrella Respaldo', 'estrella.backup@unsch.edu.pe', '$2b$12$dummyhashforbackuptest', 'student', 20, true);
      INSERT INTO feed_posts (user_id, faculty_id, professional_school_id, content)
      VALUES ('99999999-9999-4999-8999-999999999991', 5, 20, 'Publicación verificada antes del respaldo cifrado');
      INSERT INTO carpooling_routes (driver_id, origin_district, destination, departure_time, available_seats, price_soles, driver_alias)
      VALUES ('99999999-9999-4999-8999-999999999991', 'Ayacucho', 'Pabellón W', NOW() + INTERVAL '1 day', 3, 2.00, 'Alias Respaldo');
      `
    );

    // Crear un respaldo antiguo vencido (hace 15 días) para validar la política --retain-days 7
    fs.writeFileSync(staleFile, 'stale-encrypted-backup');
    const fifteenDaysAgo = new Date(Date.now() - 15 * 86_400_000);
    fs.utimesSync(staleFile, fifteenDaysAgo, fifteenDaysAgo);

    // 1. Ejecutar scripts/backup-postgres.js en modo cifrado AES-256-GCM desde contenedor origen
    const backupOut = execFileSync(
      process.execPath,
      [
        BACKUP_SCRIPT,
        '--docker-container',
        SRC_CONTAINER,
        '--db-user',
        DB_USER,
        '--db-name',
        DB_NAME,
        '--encrypt',
        '--retain-days',
        '7',
        '--out',
        encFile,
      ],
      {
        cwd: ROOT,
        encoding: 'utf8',
        env: {
          ...process.env,
          PGPASSWORD: DB_PASS,
          BACKUP_PASSPHRASE: TEST_PASSPHRASE,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );

    assert.ok(!backupOut.includes(DB_PASS), 'La salida nunca debe exponer PGPASSWORD');
    assert.ok(!backupOut.includes(TEST_PASSPHRASE), 'La salida nunca debe exponer BACKUP_PASSPHRASE');
    assert.equal(fs.existsSync(staleFile), false, 'El respaldo vencido (>7 días) debe haberse purgado');

    const rawEnc = fs.readFileSync(encFile);
    assert.equal(rawEnc.subarray(0, 8).toString('ascii'), 'SUNSCHBK', 'Debe incluir cabecera SUNSCHBK');
    assert.ok(
      !rawEnc.toString('latin1').includes('Estrella Respaldo'),
      'El archivo cifrado en disco no debe contener texto SQL en claro'
    );

    // 2. Verificar rechazo ante clave errónea
    const wrongKeyRun = spawnSync(
      process.execPath,
      [BACKUP_SCRIPT, '--decrypt', '--in', encFile, '--out', restoredSqlFile],
      {
        cwd: ROOT,
        encoding: 'utf8',
        env: { ...process.env, BACKUP_PASSPHRASE: 'ClaveIncorrecta#UNSCH2026!' },
      }
    );
    assert.notEqual(wrongKeyRun.status, 0, 'Una clave errónea debe fallar con código distinto de 0');

    // 3. Verificar rechazo ante manipulación de 1 byte del payload cifrado (autenticidad AES-GCM)
    const tamperedBuf = Buffer.from(rawEnc);
    tamperedBuf[tamperedBuf.length - 1] ^= 0xff;
    fs.writeFileSync(tamperedFile, tamperedBuf);
    const tamperedRun = spawnSync(
      process.execPath,
      [BACKUP_SCRIPT, '--decrypt', '--in', tamperedFile, '--out', restoredSqlFile],
      {
        cwd: ROOT,
        encoding: 'utf8',
        env: { ...process.env, BACKUP_PASSPHRASE: TEST_PASSPHRASE },
      }
    );
    assert.notEqual(tamperedRun.status, 0, 'Un archivo cifrado adulterado debe ser rechazado por GCM authTag');

    // 4. Descifrar con la clave correcta y restaurar en PostgreSQL destino limpio
    execFileSync(
      process.execPath,
      [BACKUP_SCRIPT, '--decrypt', '--in', encFile, '--out', restoredSqlFile],
      {
        cwd: ROOT,
        env: { ...process.env, BACKUP_PASSPHRASE: TEST_PASSPHRASE },
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    const dumpSql = fs.readFileSync(restoredSqlFile, 'utf8');
    assert.ok(dumpSql.length > 2000, 'El SQL descifrado debe contener esquema completo y datos');

    execFileSync(
      'docker',
      ['exec', '-i', '-e', `PGPASSWORD=${DB_PASS}`, DST_CONTAINER, 'psql', '-h', '127.0.0.1', '-U', DB_USER, '-d', DB_NAME, '-v', 'ON_ERROR_STOP=1'],
      { input: dumpSql, stdio: ['pipe', 'pipe', 'pipe'] }
    );

    // 5. Verificación integral post-restauración (11 migraciones + catálogos + registros + índice 011)
    assert.equal(psql(DST_CONTAINER, 'SELECT COUNT(*) FROM faculties'), '9');
    assert.equal(psql(DST_CONTAINER, 'SELECT COUNT(*) FROM professional_schools'), '31');
    assert.equal(psql(DST_CONTAINER, 'SELECT COUNT(*) FROM campus_pavilions'), '15');
    assert.equal(psql(DST_CONTAINER, 'SELECT COUNT(*) FROM schema_migrations'), '11');
    assert.equal(psql(DST_CONTAINER, 'SELECT COUNT(*) FROM users'), '1');
    assert.equal(
      psql(DST_CONTAINER, 'SELECT content FROM feed_posts LIMIT 1'),
      'Publicación verificada antes del respaldo cifrado'
    );
    assert.equal(
      psql(DST_CONTAINER, 'SELECT driver_alias FROM carpooling_routes LIMIT 1'),
      'Alias Respaldo'
    );
    assert.equal(
      psql(
        DST_CONTAINER,
        "SELECT COUNT(*) FROM pg_indexes WHERE indexname IN ('idx_feed_posts_visible_created', 'idx_feed_posts_faculty_created')"
      ),
      '2',
      'Los dos índices parciales de escalabilidad de la migración 011 deben existir tras la restauración'
    );

    console.log('[backup-test]: OK — respaldo cifrado AES-256-GCM, detección de adulteración, retención y restauración (11 migraciones) verificados.');
  } finally {
    dockerQuiet(['rm', '-f', SRC_CONTAINER, DST_CONTAINER]);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[backup-test]: FALLÓ —', err.message);
  process.exit(1);
});
