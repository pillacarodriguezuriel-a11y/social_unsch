-- ============================================================================
-- 011 · Índice de escalabilidad para la consulta principal del Feed
--
-- Motivo medido, no supuesto. La medición de escalabilidad del 2026-12-10
-- (docs/08-rendimiento/evidencias/postgres-escalabilidad-2026-12-10.json) mostró que la primera
-- página del Feed sin filtros —la que pide la pantalla de inicio— resolvía con
-- «Seq Scan sobre feed_posts» + «Sort», y que su latencia mediana crecía con el volumen:
--
--     1 000 filas →  1,48 ms
--    10 000 filas →  4,53 ms
--    50 000 filas → 18,03 ms
--   200 000 filas → 27,26 ms
--
-- Es decir, el costo crecía con el tamaño de la tabla en lugar de mantenerse acotado por el
-- LIMIT. La variante filtrada por escuela ya usaba idx_feed_posts_school_created y se mantenía
-- plana en ~1,1 ms a cualquier volumen, lo que confirmaba que el problema era la falta de un
-- índice utilizable por el ORDER BY de la consulta sin filtro.
--
-- Índice parcial sobre las publicaciones visibles ordenadas por fecha: coincide exactamente con
-- `WHERE f.is_visible = true ORDER BY f.created_at DESC`, de modo que el planificador puede
-- recorrerlo hacia atrás y detenerse al completar el LIMIT, sin ordenar la tabla entera.
-- Es parcial para que no indexe las publicaciones ocultas, que la consulta nunca lee.
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_feed_posts_visible_created
    ON feed_posts (created_at DESC)
    WHERE is_visible = true;

-- Mismo razonamiento para el filtro por facultad, que hoy tampoco tiene índice propio
-- (solo existe el de professional_school_id).
CREATE INDEX IF NOT EXISTS idx_feed_posts_faculty_created
    ON feed_posts (faculty_id, created_at DESC)
    WHERE is_visible = true;

ANALYZE feed_posts;
