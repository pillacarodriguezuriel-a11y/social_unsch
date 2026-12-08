-- Migración 010: Ciclo de vida completo y concurrencia segura para Ruta Sancristobalina (Carpooling)

-- 1. Extender carpooling_routes con estado del viaje, capacidad total, notas y actualización
ALTER TABLE carpooling_routes ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'completed', 'cancelled'));
ALTER TABLE carpooling_routes ADD COLUMN IF NOT EXISTS total_seats INTEGER;
ALTER TABLE carpooling_routes ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE carpooling_routes ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

UPDATE carpooling_routes SET total_seats = available_seats WHERE total_seats IS NULL;

-- 2. Extender estados permitidos de carpooling_requests para incluir cancelación de reserva
ALTER TABLE carpooling_requests ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DO $$
DECLARE
    v_constraint_name TEXT;
BEGIN
    SELECT conname INTO v_constraint_name
    FROM pg_constraint
    WHERE conrelid = 'carpooling_requests'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%SEAT_REQUESTED%';

    IF v_constraint_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE carpooling_requests DROP CONSTRAINT %I', v_constraint_name);
    END IF;

    ALTER TABLE carpooling_requests
        ADD CONSTRAINT chk_carpooling_requests_status
        CHECK (status IN ('SEAT_REQUESTED', 'SEAT_CONFIRMED', 'SEAT_REJECTED', 'SEAT_CANCELLED'));
END
$$;

-- 3. Índices acordes a listados, filtros y consultas de viajes/reservas
CREATE INDEX IF NOT EXISTS idx_carpooling_routes_active_departure
    ON carpooling_routes (status, departure_time ASC, origin_district);
CREATE INDEX IF NOT EXISTS idx_carpooling_routes_driver
    ON carpooling_routes (driver_id, departure_time DESC);
CREATE INDEX IF NOT EXISTS idx_carpooling_requests_passenger
    ON carpooling_requests (passenger_id, status, created_at DESC);
