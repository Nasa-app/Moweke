-- Agua del predio: el relieve ya calculado (DEM Copernicus 30 m) y la configuracion de canal y riego que el
-- productor ingresa. Ya incorporadas en database/schema.sql para despliegues nuevos -- este archivo queda como
-- registro de lo que se aplica a la base de Railway ya corriendo.
--
-- Solo crea tablas: no toca ninguna existente. Se deshace con DROP TABLE de las dos.

BEGIN;

-- Resultado del relieve de 30 m por predio: plano de ajuste (pendiente y bajada) y sistema hidrico (lineas D8,
-- punto alto y bajo). Se calcula una vez; huella_perimetro (md5 del GeoJSON) lo invalida si cambia el poligono.
CREATE TABLE IF NOT EXISTS relieve_parcela (
  id_parcela INT PRIMARY KEY REFERENCES parcela(id) ON DELETE CASCADE,
  huella_perimetro VARCHAR NOT NULL,
  plano JSONB NOT NULL,
  sistema_hidrico JSONB NOT NULL,
  fuente VARCHAR NOT NULL DEFAULT 'copernicus_dem_glo30',
  fecha_calculo TIMESTAMP NOT NULL DEFAULT now()
);

-- Lo que el productor ingresa para el agua: canal de desague (punto bajo, pendiente, largo) y riego por cultivo
-- (estanque, canal, pozo, horas). Antes vivia solo en el telefono.
CREATE TABLE IF NOT EXISTS parcela_agua (
  id_parcela INT PRIMARY KEY REFERENCES parcela(id) ON DELETE CASCADE,
  desague JSONB NOT NULL DEFAULT '{}'::jsonb,
  riego JSONB NOT NULL DEFAULT '{}'::jsonb,     -- {"<id_cultivo>": {...opciones}}
  actualizado TIMESTAMP NOT NULL DEFAULT now()
);

COMMIT;
