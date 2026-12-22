-- Potreros: las partes en que el agricultor divide su predio, con lo que hay en cada una.
-- Ya incorporada en database/schema.sql para despliegues nuevos; este archivo es el registro para la base de Railway ya
-- corriendo. Solo crea una tabla: no toca ninguna existente. Se deshace con DROP TABLE potrero.

BEGIN;

CREATE TABLE IF NOT EXISTS potrero (
  id SERIAL PRIMARY KEY,
  id_parcela INT NOT NULL REFERENCES parcela(id) ON DELETE CASCADE,
  nombre VARCHAR(60),
  -- Recortado al predio y sin lo que ya ocupa otro potrero (services/potreros.py).
  geometria GEOMETRY(Polygon, 4326) NOT NULL,
  -- Lo que hay hoy: un cultivo, un lote de animales o ninguno (pradera o en descanso).
  id_cultivo INT REFERENCES predio_cultivos(id) ON DELETE SET NULL,
  id_lote INT REFERENCES lote_ganado(id) ON DELETE SET NULL,
  creado TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (id_cultivo IS NULL OR id_lote IS NULL)
);
CREATE INDEX IF NOT EXISTS idx_potrero_parcela ON potrero (id_parcela);
-- Un lote esta en un solo potrero a la vez; un cultivo puede ocupar varios.
CREATE UNIQUE INDEX IF NOT EXISTS idx_potrero_lote ON potrero (id_lote) WHERE id_lote IS NOT NULL;

COMMIT;
