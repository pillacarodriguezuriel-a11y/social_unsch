'use strict';
/**
 * Script de respaldo lógico reproducible para PostgreSQL (Supabase Free / local).
 *
 * Uso manual:
 *   DATABASE_URL="postgresql://..." node scripts/backup-postgres.js --out backups/social_unsch_backup.sql
 *
 * No registra ni expone la cadena DATABASE_URL ni credenciales en stdout/stderr.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

function resolvePgDumpBinary() {
  const candidates = [
    process.env.PG_DUMP_PATH,
    'pg_dump',
    'C:\\Program Files\\PostgreSQL\\18\\bin\\pg_dump.exe',
    'C:\\Program Files\\PostgreSQL\\17\\bin\\pg_dump.exe',
    'C:\\Program Files\\PostgreSQL\\16\\bin\\pg_dump.exe',
    'C:\\Program Files\\PostgreSQL\\15\\bin\\pg_dump.exe',
  ].filter(Boolean);

  for (const bin of candidates) {
    try {
      execFileSync(bin, ['--version'], { stdio: 'ignore' });
      return bin;
    } catch {
      // probar siguiente ruta
    }
  }
  throw new Error('No se encontró el binario pg_dump en PATH ni en rutas estándar.');
}

function main() {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outPath = path.resolve(
    outIdx >= 0 && args[outIdx + 1] ? args[outIdx + 1] : `backups/social_unsch_${timestamp}.sql`
  );

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error('[backup]: falta la variable de entorno DATABASE_URL.');
    process.exit(1);
  }

  const pgDump = resolvePgDumpBinary();
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  execFileSync(
    pgDump,
    ['--dbname', databaseUrl, '--no-owner', '--no-privileges', '--file', outPath],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );

  const stats = fs.statSync(outPath);
  if (stats.size === 0) {
    throw new Error(`El archivo de respaldo ${outPath} resultó vacío.`);
  }

  console.log(`[backup]: respaldo generado correctamente en ${outPath} (${stats.size} bytes).`);
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error('[backup]: fallo al generar el respaldo:', err.message);
    process.exit(1);
  }
}
