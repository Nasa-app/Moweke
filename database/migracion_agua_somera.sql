-- Mapa de agua somera: la lista de chequeo en terreno que el productor marca (plantas, vertiente, norias, barreno, SEV).
-- Ya incorporada en database/schema.sql para despliegues nuevos; esto es lo que se aplica a la base de Railway corriendo.
--
-- Solo agrega una columna con valor por defecto: no toca datos existentes. Se deshace con
-- ALTER TABLE parcela_agua DROP COLUMN chequeo_agua.

BEGIN;

ALTER TABLE parcela_agua ADD COLUMN IF NOT EXISTS chequeo_agua JSONB NOT NULL DEFAULT '{}'::jsonb;

COMMIT;
