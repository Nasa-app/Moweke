-- Cuando entro y salio cada lote de animales de cada potrero: para saber cuanto lleva descansando y mostrarlo en el Historial.
-- Ya incorporada en database/schema.sql para despliegues nuevos; este archivo es el registro para la base de Railway ya
-- corriendo. Necesita database/migracion_potreros.sql. Solo crea una tabla y la llena con los lotes que ya estan en un
-- potrero, contados desde el dia en que se dibujo. No toca ninguna existente. Se deshace con DROP TABLE potrero_estadia.

BEGIN;

CREATE TABLE IF NOT EXISTS potrero_estadia (
  id SERIAL PRIMARY KEY,
  id_parcela INT NOT NULL REFERENCES parcela(id) ON DELETE CASCADE,
  id_potrero INT NOT NULL REFERENCES potrero(id) ON DELETE CASCADE,
  -- Si el lote se quita del predio, la estadia queda: el descanso del potrero se cuenta igual.
  id_lote INT REFERENCES lote_ganado(id) ON DELETE SET NULL,
  desde DATE NOT NULL,
  hasta DATE,                     -- NULL: siguen ahi
  CHECK (hasta IS NULL OR hasta > desde)
);
CREATE INDEX IF NOT EXISTS idx_potrero_estadia_parcela ON potrero_estadia (id_parcela);
CREATE UNIQUE INDEX IF NOT EXISTS idx_potrero_estadia_abierta ON potrero_estadia (id_potrero) WHERE hasta IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_potrero_estadia_lote ON potrero_estadia (id_lote) WHERE hasta IS NULL AND id_lote IS NOT NULL;

INSERT INTO potrero_estadia (id_parcela, id_potrero, id_lote, desde)
SELECT id_parcela, id, id_lote, (creado AT TIME ZONE 'America/Santiago')::date FROM potrero WHERE id_lote IS NOT NULL
ON CONFLICT DO NOTHING;

COMMIT;
