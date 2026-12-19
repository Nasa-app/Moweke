-- Mi campo, nota por vocacion: los cortes de nivel (services/vocaciones.py). Ya incorporada en database/schema.sql para
-- despliegues nuevos; este archivo es el registro para la base de Railway ya corriendo. Sin esta tabla la ruta funciona
-- igual con los valores del codigo. Solo crea una tabla. Se deshace con DROP TABLE regla_vocacion.

BEGIN;

CREATE TABLE IF NOT EXISTS regla_vocacion (
  clave VARCHAR PRIMARY KEY,
  valor JSONB NOT NULL,
  nota TEXT
);

INSERT INTO regla_vocacion (clave, valor, nota) VALUES
  ('cortes_puntaje', '[0.30, 0.50, 0.70]', 'Promedio de las 3 mejores especies desde el que la vocacion es regular, buena y muy buena. Valor de partida sin validacion agronomica.'),
  ('cortes_ua_ha', '[0.2, 0.5, 1.0]', 'Unidades animal por hectarea al ano desde las que el pasto es regular, bueno y muy bueno. Valor de partida sin validacion agronomica.'),
  ('utilizacion_pasto', '0.5', 'Parte del pasto que crece en el ano que el animal come. Valor de partida sin validacion agronomica.')
ON CONFLICT (clave) DO NOTHING;

COMMIT;
