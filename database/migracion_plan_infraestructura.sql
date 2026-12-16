-- Planificar infraestructura: el ultimo plan calculado por submodulo y predio, con lo que se pidio (entrada) y lo que
-- salio (resultado), para que los submodulos siguientes (caminos, materiales) lean el estanque y la casa elegidos.
-- Ya incorporada en database/schema.sql para despliegues nuevos; este archivo es el registro para la base de Railway
-- ya corriendo. Solo crea una tabla: no toca ninguna existente. Se deshace con DROP TABLE plan_infraestructura.

BEGIN;

CREATE TABLE IF NOT EXISTS plan_infraestructura (
  id_parcela INT NOT NULL REFERENCES parcela(id) ON DELETE CASCADE,
  submodulo VARCHAR(30) NOT NULL,
  entrada JSONB NOT NULL,
  resultado JSONB NOT NULL,
  actualizado TIMESTAMP NOT NULL DEFAULT now(),
  PRIMARY KEY (id_parcela, submodulo)
);

COMMIT;
