-- Ganado: como se alimenta cada lote (solo pradera, pradera con suplemento o racion).
-- Ya incorporado en database/schema.sql para despliegues nuevos; este archivo queda como registro de lo que
-- se aplica a la base de Railway ya corriendo. Antes de desplegar la API que lo usa.
--
-- Columna nueva y opcional: los lotes que ya existen quedan sin declarar (NULL) y se muestran con el texto de siempre,
-- sin suponer una alimentacion que el agricultor nunca dijo. Se deshace con ALTER TABLE lote_ganado DROP COLUMN alimentacion.

BEGIN;

ALTER TABLE lote_ganado ADD COLUMN IF NOT EXISTS alimentacion VARCHAR
  CHECK (alimentacion IS NULL OR alimentacion IN ('pradera', 'pradera_suplemento', 'racion'));

COMMIT;
