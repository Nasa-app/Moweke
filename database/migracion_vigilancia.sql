-- Planificar infraestructura, vigilancia del entorno: cada revision (semanal o pedida por el usuario) y los avisos que dejo.
-- Ya incorporada en database/schema.sql para despliegues nuevos; este archivo es el registro para la base de Railway ya
-- corriendo. Solo crea dos tablas: no toca ninguna existente. Se deshace con DROP TABLE vigilancia_aviso, vigilancia_revision.

BEGIN;

CREATE TABLE IF NOT EXISTS vigilancia_revision (
  id SERIAL PRIMARY KEY,
  id_parcela INT NOT NULL REFERENCES parcela(id) ON DELETE CASCADE,
  origen VARCHAR(10) NOT NULL CHECK (origen IN ('usuario', 'semanal')),
  estado VARCHAR(10) NOT NULL CHECK (estado IN ('en_curso', 'completa', 'error')),
  iniciada TIMESTAMP NOT NULL DEFAULT now(),
  terminada TIMESTAMP,
  resultado JSONB,
  error VARCHAR(300)
);
CREATE INDEX IF NOT EXISTS vigilancia_revision_predio ON vigilancia_revision (id_parcela, iniciada DESC);

-- Un aviso es "el mismo" si coincide el predio, el tipo y la huella (tipo + celda de ~100 m): una tala que sigue visible
-- una semana despues actualiza ultima_vez en vez de crear otro aviso.
CREATE TABLE IF NOT EXISTS vigilancia_aviso (
  id SERIAL PRIMARY KEY,
  id_parcela INT NOT NULL REFERENCES parcela(id) ON DELETE CASCADE,
  tipo VARCHAR(20) NOT NULL CHECK (tipo IN ('tala', 'tranque', 'movimiento_tierra', 'anegamiento', 'fuego')),
  zona VARCHAR(25) NOT NULL CHECK (zona IN ('cuenca_aguas_arriba', 'anillo_500m', 'franja_viento', 'fuego_2km')),
  huella VARCHAR(60) NOT NULL,
  confianza VARCHAR(5) NOT NULL CHECK (confianza IN ('baja', 'media', 'alta')),
  texto TEXT NOT NULL,
  detalle JSONB NOT NULL,
  primera_vez TIMESTAMP NOT NULL DEFAULT now(),
  ultima_vez TIMESTAMP NOT NULL DEFAULT now(),
  visto BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (id_parcela, tipo, huella)
);

COMMIT;
