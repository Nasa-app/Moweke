-- Ganado, fase 1: los lotes que el agricultor declara en su predio y las reglas con sus parametros.
-- Ya incorporado en database/schema.sql para despliegues nuevos; este archivo queda como registro de lo que
-- se aplica a la base de Railway ya corriendo. Despues hay que correr database/seed_ganado.sql.
--
-- Solo agrega tablas nuevas: no toca ninguna existente. Se deshace con DROP TABLE lote_ganado, regla_ganado.

BEGIN;

CREATE TABLE IF NOT EXISTS lote_ganado (
  id SERIAL PRIMARY KEY,
  id_parcela INT NOT NULL REFERENCES parcela(id) ON DELETE CASCADE,
  nombre VARCHAR(60),
  especie VARCHAR NOT NULL CHECK (especie IN ('bovino', 'ovino')),
  categoria VARCHAR NOT NULL,
  n_animales INT NOT NULL CHECK (n_animales BETWEEN 1 AND 5000),
  peso_prom_kg REAL NOT NULL CHECK (peso_prom_kg BETWEEN 5 AND 1200),
  fecha_esquila DATE,
  creado TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((especie = 'bovino' AND categoria IN ('seca_o_toro', 'lactante', 'crecimiento'))
      OR (especie = 'ovino' AND categoria IN ('mantencion', 'gestacion_tardia', 'lactancia', 'cordero_engorde'))),
  CHECK (fecha_esquila IS NULL OR especie = 'ovino')
);
CREATE INDEX IF NOT EXISTS idx_lote_ganado_parcela ON lote_ganado (id_parcela);

-- Los numeros biologicos viven aca, no en el codigo. `confianza`: C corroborada (2 fuentes o mas coinciden),
-- U fuente unica, I inferido por quien diseña (sin fuente). Una regla sin parametro verificado no alerta:
-- el motor responde "consultar" (services/motor_ganado.py).
CREATE TABLE IF NOT EXISTS regla_ganado (
  clave VARCHAR PRIMARY KEY,
  valor JSONB NOT NULL,
  unidad VARCHAR,
  confianza CHAR(1) NOT NULL CHECK (confianza IN ('C', 'U', 'I')),
  fuente VARCHAR NOT NULL,
  nota TEXT
);

COMMIT;
