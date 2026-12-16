'use strict';
/**
 * Respaldo lógico, compresión gzip, cifrado autenticado AES-256-GCM y retención local
 * para PostgreSQL de SOCIAL-UNSCH (Supabase Free / contenedores locales) — Resuelve P-31.
 *
 * Modos de uso:
 *   1) Respaldo cifrado (recomendado cuando se define BACKUP_PASSPHRASE):
 *      DATABASE_URL="postgresql://..." BACKUP_PASSPHRASE="..." \
 *        node scripts/backup-postgres.js --out backups/social_unsch.sql.gz.enc --retain-days 14
 *
 *   2) Respaldo desde contenedor Docker específico (sin exponer contraseña en línea de comandos):
 *      BACKUP_PASSPHRASE="..." PGPASSWORD="..." \
 *        node scripts/backup-postgres.js --docker-container social_unsch_postgres \
 *          --db-user postgres --db-name social_unsch --out backups/social_unsch.sql.gz.enc
 *
 *   3) Descifrado y descompresión verificada antes de restaurar con psql:
 *      BACKUP_PASSPHRASE="..." \
 *        node scripts/backup-postgres.js --decrypt --in backups/social_unsch.sql.gz.enc --out backups/restore.sql
 *
 * Formato binario cifrado (`SUNSCHBK` v1):
 *   [8 bytes magic "SUNSCHBK"] [1 byte version = 1] [16 bytes salt scrypt]
 *   [12 bytes IV AES-256-GCM] [16 bytes Auth Tag GCM] [N bytes payload gzip cifrado]
 *
 * Garantías de seguridad:
 *   - Nunca imprime `DATABASE_URL`, `PGPASSWORD` ni `BACKUP_PASSPHRASE` en stdout/stderr.
 *   - Restringe permisos del archivo generado (`0o600` en sistemas POSIX).
 *   - Devuelve código de salida distinto de cero ante cualquier error o fallo de autenticación GCM.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const MAGIC = Buffer.from('SUNSCHBK', 'ascii');
const FORMAT_VERSION = 1;
const SALT_LEN = 16;
const IV_LEN = 12;
const TAG_LEN = 16;
const HEADER_LEN = MAGIC.length + 1 + SALT_LEN + IV_LEN + TAG_LEN;

function parseArg(args, flag) {
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length) return args[idx + 1];
  return null;
}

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
      // probar siguiente candidato
    }
  }
  throw new Error('No se encontró el binario pg_dump en PATH ni en rutas estándar (o use --docker-container).');
}

function deriveKey(passphrase, salt) {
  if (!passphrase || passphrase.length < 12) {
    throw new Error('BACKUP_PASSPHRASE debe tener al menos 12 caracteres para cifrado AES-256-GCM.');
  }
  return crypto.scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1 });
}

function encryptGzipSql(sqlBuffer, passphrase) {
  const compressed = zlib.gzipSync(sqlBuffer, { level: zlib.constants.Z_BEST_COMPRESSION });
  const salt = crypto.randomBytes(SALT_LEN);
  const iv = crypto.randomBytes(IV_LEN);
  const key = deriveKey(passphrase, salt);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([MAGIC, Buffer.from([FORMAT_VERSION]), salt, iv, tag, encrypted]);
}

function decryptGzipSql(payload, passphrase) {
  if (payload.length <= HEADER_LEN) {
    throw new Error('Archivo cifrado truncado o inválido.');
  }
  if (!payload.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error('Cabecera mágica desconocida: el archivo no es un respaldo cifrado SUNSCHBK.');
  }
  const version = payload[MAGIC.length];
  if (version !== FORMAT_VERSION) {
    throw new Error(`Versión de formato de respaldo no soportada: ${version}.`);
  }
  let offset = MAGIC.length + 1;
  const salt = payload.subarray(offset, offset + SALT_LEN);
  offset += SALT_LEN;
  const iv = payload.subarray(offset, offset + IV_LEN);
  offset += IV_LEN;
  const tag = payload.subarray(offset, offset + TAG_LEN);
  offset += TAG_LEN;
  const ciphertext = payload.subarray(offset);

  const key = deriveKey(passphrase, salt);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const compressed = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return zlib.gunzipSync(compressed);
}

function writeRestrictedFile(targetPath, buffer) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, buffer, { mode: 0o600 });
  try {
    fs.chmodSync(targetPath, 0o600);
  } catch {
    // Windows ACL gestionadas por perfil de usuario
  }
}

function pruneOldBackups(dirPath, retainDays, keepPath) {
  if (!Number.isFinite(retainDays) || retainDays < 0 || !fs.existsSync(dirPath)) return 0;
  const cutoffMs = Date.now() - retainDays * 86_400_000;
  let removed = 0;
  for (const entry of fs.readdirSync(dirPath)) {
    if (!/\.(sql|sql\.gz|sql\.gz\.enc|enc)$/i.test(entry)) continue;
    const full = path.resolve(dirPath, entry);
    if (full === path.resolve(keepPath)) continue;
    try {
      const st = fs.statSync(full);
      if (st.isFile() && st.mtimeMs < cutoffMs) {
        fs.unlinkSync(full);
        removed += 1;
      }
    } catch {
      // ignorar entrada concurrente
    }
  }
  return removed;
}

function dumpSqlBuffer(args) {
  const container = parseArg(args, '--docker-container');
  if (container) {
    const dbUser = parseArg(args, '--db-user') || process.env.PGUSER || 'postgres';
    const dbName = parseArg(args, '--db-name') || process.env.PGDATABASE || 'postgres';
    const pgPassword = process.env.PGPASSWORD || '';
    const dockerArgs = ['exec'];
    if (pgPassword) {
      dockerArgs.push('-e', `PGPASSWORD=${pgPassword}`);
    }
    dockerArgs.push(
      container,
      'pg_dump',
      '-h',
      '127.0.0.1',
      '-U',
      dbUser,
      '-d',
      dbName,
      '--no-owner',
      '--no-privileges'
    );
    return execFileSync('docker', dockerArgs, {
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 256 * 1024 * 1024,
    });
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('Falta la variable de entorno DATABASE_URL (o especifique --docker-container).');
  }
  const pgDump = resolvePgDumpBinary();
  return execFileSync(pgDump, ['--dbname', databaseUrl, '--no-owner', '--no-privileges'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 256 * 1024 * 1024,
  });
}

function sanitizeErrorMessage(message) {
  let clean = String(message || 'Error desconocido');
  for (const secret of [process.env.DATABASE_URL, process.env.BACKUP_PASSPHRASE, process.env.PGPASSWORD]) {
    if (secret && secret.length >= 4) {
      clean = clean.split(secret).join('[REDACTED]');
    }
  }
  return clean.replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, 'postgresql://[REDACTED]');
}

function main() {
  const args = process.argv.slice(2);
  const isDecrypt = args.includes('--decrypt');
  const passphrase = process.env.BACKUP_PASSPHRASE || '';
  const requireEncryption = args.includes('--encrypt') || Boolean(passphrase);

  if (isDecrypt) {
    const inFile = parseArg(args, '--in');
    const outFile = parseArg(args, '--out');
    if (!inFile || !outFile) {
      throw new Error('Modo --decrypt requiere --in <archivo.enc> y --out <archivo.sql>.');
    }
    if (!passphrase) {
      throw new Error('Falta BACKUP_PASSPHRASE para descifrar el respaldo.');
    }
    const encryptedPayload = fs.readFileSync(path.resolve(inFile));
    const sqlBuffer = decryptGzipSql(encryptedPayload, passphrase);
    if (sqlBuffer.length === 0) {
      throw new Error('El respaldo descifrado resultó vacío.');
    }
    const resolvedOut = path.resolve(outFile);
    writeRestrictedFile(resolvedOut, sqlBuffer);
    console.log(`[backup]: respaldo descifrado y verificado en ${resolvedOut} (${sqlBuffer.length} bytes SQL).`);
    return;
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const defaultExt = requireEncryption ? 'sql.gz.enc' : 'sql';
  const outArg = parseArg(args, '--out');
  const outPath = path.resolve(outArg || `backups/social_unsch_${timestamp}.${defaultExt}`);

  const sqlBuffer = dumpSqlBuffer(args);
  if (!sqlBuffer || sqlBuffer.length === 0) {
    throw new Error('pg_dump devolvió una salida vacía.');
  }

  let finalBuffer = sqlBuffer;
  let modeLabel = 'SQL plano';
  if (requireEncryption) {
    finalBuffer = encryptGzipSql(sqlBuffer, passphrase);
    modeLabel = 'gzip + AES-256-GCM';
  } else if (outPath.endsWith('.gz')) {
    finalBuffer = zlib.gzipSync(sqlBuffer, { level: zlib.constants.Z_BEST_COMPRESSION });
    modeLabel = 'gzip';
  }

  writeRestrictedFile(outPath, finalBuffer);
  const stats = fs.statSync(outPath);
  if (stats.size === 0) {
    throw new Error(`El archivo de respaldo ${outPath} resultó vacío.`);
  }

  let pruned = 0;
  const retainArg = parseArg(args, '--retain-days');
  if (retainArg !== null) {
    pruned = pruneOldBackups(path.dirname(outPath), Number(retainArg), outPath);
  }

  console.log(
    `[backup]: respaldo generado (${modeLabel}) en ${outPath} (${stats.size} bytes; origen ${sqlBuffer.length} bytes SQL; purgados=${pruned}).`
  );
}

module.exports = {
  encryptGzipSql,
  decryptGzipSql,
  pruneOldBackups,
  sanitizeErrorMessage,
};

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error('[backup]: fallo en operación de respaldo:', sanitizeErrorMessage(err.message));
    process.exit(1);
  }
}
