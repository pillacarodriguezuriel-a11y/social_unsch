import { Pool } from 'pg';
import './load-env';


const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  console.warn('Advertencia: La variable de entorno DATABASE_URL no está definida. Las consultas fallarán si no se establece conexión.');
}

// Presupuesto de conexiones conservador para plan gratuito PostgreSQL (Supabase Nano: 60 directas)
const rawPoolMax = Number(process.env.DB_POOL_MAX);
const maxConnections =
  Number.isInteger(rawPoolMax) && rawPoolMax >= 1 && rawPoolMax <= 50 ? rawPoolMax : 15;

export const pool = new Pool({
  connectionString,
  max: maxConnections,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
});

// Evitar registrar objetos de error completos que pudieran exponer metadatos de conexión
pool.on('error', (err) => {
  console.error('Error inesperado en el pool de conexiones de base de datos:', err.message);
});
