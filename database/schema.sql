-- mogen — schema de base de datos
-- Basado en docs/modelo-conceptual-phenoshield.md (sección 6) y docs/arquitectura-flujos-mogen.md

CREATE EXTENSION IF NOT EXISTS postgis;

-- ============================================================
-- Núcleo
-- ============================================================

CREATE TABLE usuarios (
  id SERIAL PRIMARY KEY,
  nombre VARCHAR NOT NULL,
  pais VARCHAR NOT NULL,
  unidad_administrativa_local VARCHAR,
  geometria GEOMETRY(Point, 4326) NOT NULL,
  -- Fase 2 del plan de MVP: autenticación. Agricultor por teléfono, admin por email.
  telefono VARCHAR UNIQUE,
  email VARCHAR UNIQUE,
  password_hash VARCHAR,
  rol VARCHAR NOT NULL DEFAULT 'agricultor' CHECK (rol IN ('agricultor', 'admin'))
);
CREATE INDEX idx_usuarios_geometria ON usuarios USING GIST (geometria);

CREATE TABLE perfil_climatico_regional (
  id SERIAL PRIMARY KEY,
  bioma_tipo VARCHAR NOT NULL CHECK (bioma_tipo IN
    ('templado_costero', 'andino_altura', 'corredor_seco', 'amazonico')),
  utm_zone VARCHAR NOT NULL
);

CREATE TABLE ecoregion_wwf (
  id SERIAL PRIMARY KEY,
  eco_id INT UNIQUE,                -- identificador de la ecorregion en la fuente
  eco_name VARCHAR NOT NULL,
  bioma_wwf VARCHAR,                -- uno de los 14 biomas de WWF, tal como viene
  reino VARCHAR,                    -- reino biogeografico (ej. Neotropic)
  bioma_tipo VARCHAR CHECK (bioma_tipo IN
    ('templado_costero', 'andino_altura', 'corredor_seco', 'amazonico')),
  fuente VARCHAR,
  geometria GEOMETRY(MultiPolygon, 4326) NOT NULL
);
CREATE INDEX idx_ecoregion_wwf_geometria ON ecoregion_wwf USING GIST (geometria);
-- Se carga con database/seed_ecorregiones.sql (generado por importar_ecorregiones.py):
-- "Biomes and Ecoregions 2017" (RESOLVE, CC-BY 4.0), la revision del mapa de WWF de
-- Olson et al. 2001. bioma_tipo es la clasificacion propia del proyecto: no viene en la
-- fuente ni tiene equivalencia publicada con bioma_wwf; queda en NULL hasta decidirla.

-- La tierra física, estable a través de temporadas. El motor de rotación compara
-- secuencias de cultivos sobre el MISMO predio — por eso el terreno y el ciclo
-- de cultivo actual no pueden ser la misma fila.
CREATE TABLE parcela (
  id SERIAL PRIMARY KEY,
  id_usuario INT NOT NULL REFERENCES usuarios(id),
  id_perfil_climatico INT REFERENCES perfil_climatico_regional(id),
  -- Ecorregion que contiene el centroide (o la mas cercana a menos de 5 km): se asigna al
  -- crear el predio. NULL si el punto queda fuera de las ecorregiones cargadas.
  id_ecoregion INT REFERENCES ecoregion_wwf(id),
  geometria GEOMETRY(Polygon, 4326) NOT NULL,
  -- Nombre de referencia que le pone el agricultor, y pais/region escritos al ubicar el predio
  -- (geocodificacion inversa; NULL mientras el servicio no responda).
  nombre VARCHAR(60),
  pais VARCHAR(80),
  region VARCHAR(120),
  -- 'dibujado': el agricultor marco el deslinde. 'aproximado': cuadrado generado desde un
  -- punto y las hectareas. Lo que mira dentro del predio (curva satelital, mapa por celda)
  -- solo corresponde al potrero cuando el perimetro es dibujado.
  origen_perimetro VARCHAR NOT NULL DEFAULT 'aproximado'
    CHECK (origen_perimetro IN ('dibujado', 'aproximado')),
  -- Grilla del predio: celdas cuadradas de lado_celda_m, alineadas al origen de la zona UTM.
  srid_utm INT,
  lado_celda_m FLOAT,
  altitud_msnm INT,
  -- Lo que el agricultor responde sobre su suelo (NULL = no ha respondido). Ver
  -- database/migracion_suelo_declarado.sql.
  suelo_drenaje VARCHAR CHECK (suelo_drenaje IN ('poorly', 'well', 'excessive')),
  suelo_salinidad VARCHAR CHECK (suelo_salinidad IN ('low', 'medium', 'high')),
  suelo_profundidad VARCHAR CHECK (suelo_profundidad IN ('very_shallow', 'shallow', 'medium', 'deep')),
  suelo_fertilidad VARCHAR CHECK (suelo_fertilidad IN ('low', 'moderate', 'high'))
);
CREATE INDEX idx_parcela_geometria ON parcela USING GIST (geometria);

-- Clima diario historico del predio (35 anos, un renglon por ano). Ver
-- database/migracion_clima_historico_y_agua.sql.
CREATE TABLE clima_historico_parcela (
  id_parcela INT NOT NULL REFERENCES parcela(id) ON DELETE CASCADE,
  anio INT NOT NULL,
  tmin REAL[] NOT NULL, tmax REAL[] NOT NULL, lluvia REAL[] NOT NULL,
  fuente VARCHAR NOT NULL,
  version_producto VARCHAR NOT NULL,
  fecha_consulta TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (id_parcela, anio)
);

-- Un ciclo de cultivo dentro de un predio. Varias filas por predio a través
-- del tiempo son la "secuencia de rotación" que compara rotation_engine.
CREATE TABLE predio_cultivos (
  id SERIAL PRIMARY KEY,
  id_parcela INT NOT NULL REFERENCES parcela(id),
  especie VARCHAR NOT NULL,
  variedad_local VARCHAR,
  fecha_siembra DATE
);
CREATE INDEX idx_predio_cultivos_parcela ON predio_cultivos (id_parcela);

CREATE TABLE fenologia_observada (
  id SERIAL PRIMARY KEY,
  id_cultivo INT NOT NULL REFERENCES predio_cultivos(id),
  fase_fenologica VARCHAR NOT NULL, -- 'BBCH09' | 'BBCH65' | 'BBCH97'
  fecha_observada DATE NOT NULL,
  registro_fotografico_url TEXT,
  fecha_reporte_cliente TIMESTAMP -- timestamp del teléfono al capturar, puede ser anterior a la sync
);

-- Bioindicadores de zona (Ulmo, zarapito): no pertenecen a un ciclo de cultivo,
-- pertenecen a quien los observa y a su zona. Separado de fenologia_observada
-- a propósito — forzarlos a tener un id_cultivo no reflejaba el diseño.
CREATE TABLE bioindicador_observado (
  id SERIAL PRIMARY KEY,
  id_usuario INT NOT NULL REFERENCES usuarios(id),
  tipo VARCHAR NOT NULL, -- 'ulmo_floracion' | 'zarapito_llegada' | libre, sin restricción rígida
  fecha_observada DATE NOT NULL,
  unidad_administrativa_local VARCHAR NOT NULL,
  fecha_reporte_cliente TIMESTAMP
);

-- Indicadores locales configurables por la comunidad (aves, floracion de especies) y lo
-- que anuncian. Informativos: no entran a la simulacion. Ver
-- database/migracion_indicadores_locales.sql y services/indicadores_locales.py.
CREATE TABLE zona_indicadores (
  id SERIAL PRIMARY KEY,
  nombre VARCHAR(120) NOT NULL UNIQUE,
  geometria GEOMETRY(Polygon, 4326) NOT NULL
);
CREATE INDEX idx_zona_indicadores_geometria ON zona_indicadores USING GIST (geometria);

CREATE TABLE indicador_local (
  id SERIAL PRIMARY KEY,
  id_zona INT NOT NULL REFERENCES zona_indicadores(id) ON DELETE CASCADE,
  categoria VARCHAR NOT NULL CHECK (categoria IN ('aves', 'floracion')),
  nombre VARCHAR(120) NOT NULL,
  evento VARCHAR(200) NOT NULL,
  significado VARCHAR NOT NULL CHECK (significado IN
    ('precipitacion_alta', 'precipitacion_baja', 'helada', 'precipitacion_temprana', 'precipitacion_tardia')),
  nota VARCHAR(300),
  mes_desde SMALLINT NOT NULL CHECK (mes_desde BETWEEN 1 AND 12),
  mes_hasta SMALLINT NOT NULL CHECK (mes_hasta BETWEEN 1 AND 12),
  umbral_reportes SMALLINT NOT NULL DEFAULT 3 CHECK (umbral_reportes BETWEEN 1 AND 50),
  vigencia_dias SMALLINT NOT NULL DEFAULT 90 CHECK (vigencia_dias BETWEEN 7 AND 365),
  activo BOOLEAN NOT NULL DEFAULT true,
  creado TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_indicador_local_zona ON indicador_local (id_zona) WHERE activo;

CREATE TABLE observacion_indicador (
  id SERIAL PRIMARY KEY,
  id_indicador INT NOT NULL REFERENCES indicador_local(id) ON DELETE CASCADE,
  id_usuario INT NOT NULL REFERENCES usuarios(id),
  fecha_observada DATE NOT NULL,
  creado TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id_indicador, id_usuario, fecha_observada)
);
CREATE INDEX idx_observacion_indicador_fecha ON observacion_indicador (id_indicador, fecha_observada);

CREATE TABLE manejo_predio (
  id SERIAL PRIMARY KEY,
  id_cultivo INT NOT NULL REFERENCES predio_cultivos(id),
  -- 'fungicida'/'pesticida' agregados para alimentar la mitigacion de regla_dano_especie
  -- (services/motor_estres.evaluar(), parametro `manejo`) -- 'fertilizacion' queda sin
  -- conectar a ningun riesgo: no existe todavia una regla de estres nutricional con
  -- umbral propio a la cual atenuar, agregar una inventada seria otro dato sin fuente.
  tipo_labor VARCHAR NOT NULL CHECK (tipo_labor IN
    ('aporque', 'fertilizacion', 'riego', 'drenaje', 'fungicida', 'pesticida')),
  fecha DATE NOT NULL
);

-- ============================================================
-- Calibración fenológica y requisitos agronómicos
-- ============================================================

-- Una fila = una etapa fenologica de una especie (o de una variedad). Cada especie define
-- cuantas etapas tiene y como se llaman: papa (emergencia, tuberizacion, madurez), ajo
-- (emergencia, bulbificacion, madurez), haba (emergencia, floracion, madurez). gdd_* son
-- los grados-dia que separan la etapa de la anterior (la primera, de la siembra). Una
-- variedad con filas propias reemplaza completo el juego de etapas de la especie.
-- Las reglas de regla_dano_especie nombran sus fases con estos nombres ('a->b').
CREATE TABLE umbral_fenologico_config (
  id SERIAL PRIMARY KEY,
  especie VARCHAR NOT NULL,
  variedad_local VARCHAR,
  orden INT NOT NULL,
  etapa VARCHAR NOT NULL,
  transicion VARCHAR,              -- referencia opcional al tramo BBCH, ej. 'BBCH09_BBCH65'
  gdd_minimo FLOAT NOT NULL,
  gdd_maximo FLOAT NOT NULL,
  horas_luz_criticas FLOAT,        -- si no es NULL, la etapa avanza mas lento bajo ese fotoperiodo
  fuente VARCHAR NOT NULL DEFAULT 'placeholder_sin_validar',
  fecha_ultima_calibracion DATE,
  CONSTRAINT umbral_fenologico_etapa_unica UNIQUE NULLS NOT DISTINCT (especie, variedad_local, orden),
  CONSTRAINT umbral_fenologico_nombre_unico UNIQUE NULLS NOT DISTINCT (especie, variedad_local, etapa)
);

CREATE TABLE requisitos_especie (
  id SERIAL PRIMARY KEY,
  especie VARCHAR NOT NULL,
  variedad_local VARCHAR,
  humedad_suelo_minima FLOAT,
  humedad_suelo_maxima FLOAT,
  horas_luz_criticas FLOAT,
  radiacion_solar_minima FLOAT,
  tipo_suelo_preferido TEXT[],
  ph_suelo_min FLOAT,
  ph_suelo_max FLOAT,
  -- Temperaturas cardinales para el reloj de GDD (services/pheno_engine.tiempo_termico_diario).
  -- Con solo esto ya se puede calcular_idoneidad() -- "nivel_generico" en la jerarquia de
  -- madurez de especie. Construir un Cultivo simulable requiere ademas umbral_fenologico_config.
  tb FLOAT,
  t_optima FLOAT,
  tc FLOAT,
  foto_critico FLOAT,
  foto_sens FLOAT,
  vern_req FLOAT,
  -- Lo que necesita el metodo EcoCrop de catalogo_especies.puntuar_especie(): rango
  -- optimo (no solo el punto medio t_optima), temperatura letal con cualquier signo
  -- (regla_dano_especie solo guarda las negativas), lluvia ANUAL en mm (asi la publica
  -- EcoCrop; el motor la reparte por mes segun la duracion del ciclo), categorias de luz
  -- (texto, ver equivalencia_luz_ghi), fotoperiodo categorico y duracion del ciclo.
  t_opt_min FLOAT,
  t_opt_max FLOAT,
  temperatura_letal FLOAT,
  ph_opt_min FLOAT,
  ph_opt_max FLOAT,
  lluvia_anual_min FLOAT,
  lluvia_anual_opt_min FLOAT,
  lluvia_anual_opt_max FLOAT,
  lluvia_anual_max FLOAT,
  luz_min VARCHAR,
  luz_opt_min VARCHAR,
  luz_opt_max VARCHAR,
  luz_max VARCHAR,
  fotoperiodo VARCHAR,
  ciclo_min_dias INT,
  ciclo_max_dias INT,
  -- Terreno (EcoCrop ALTMX, TEXT/TEXTR, DRA/DRAR, SAL/SALR). Ver database/migracion_requisitos_terreno.sql.
  altitud_max_m INT,
  textura_opt TEXT[],
  textura_rango TEXT[],
  drenaje_opt TEXT[],
  drenaje_rango TEXT[],
  salinidad_opt VARCHAR,
  salinidad_max VARCHAR,
  -- Profundidad y fertilidad (DEP/DEPR, FER/FERR). Ver database/migracion_suelo_declarado.sql.
  profundidad_opt VARCHAR,
  profundidad_min VARCHAR,
  fertilidad_opt VARCHAR,
  fertilidad_min VARCHAR,
  fuente VARCHAR NOT NULL DEFAULT 'placeholder_sin_validar',
  UNIQUE (especie, variedad_local)
);

-- Parametros del balance de agua de cada cultivo con seguimiento por etapa (FAO-56 y FAO-33).
-- Ver database/migracion_clima_historico_y_agua.sql.
CREATE TABLE parametros_agua_cultivo (
  especie VARCHAR PRIMARY KEY,
  zr_m FLOAT NOT NULL CHECK (zr_m > 0),
  p_agotamiento FLOAT NOT NULL CHECK (p_agotamiento > 0 AND p_agotamiento < 1),
  kc_ini FLOAT NOT NULL, kc_med FLOAT NOT NULL, kc_fin FLOAT NOT NULL,
  ky FLOAT CHECK (ky > 0),         -- NULL = sin Ky publicado: hay riego, no perdida por sequia
  fuente VARCHAR NOT NULL,
  nota TEXT
);

-- Identidad de la especie, separada de sus requisitos: nombre cientifico, nombres
-- comunes y categoria de uso -- lo que hace falta para mostrar un resultado y para
-- filtrar forestales/ornamentales del catalogo de EcoCrop.
CREATE TABLE especie (
  especie VARCHAR PRIMARY KEY,
  nombre_cientifico VARCHAR,
  nombres_comunes TEXT,          -- texto libre multilingue tal como viene de la fuente
  nombre_es VARCHAR,             -- nombre para mostrar en espanol / ingles; NULL = usar el cientifico
  nombre_en VARCHAR,
  familia_botanica VARCHAR,
  forma_vida VARCHAR,
  categorias TEXT[],
  fuente VARCHAR NOT NULL
);

-- Variedades locales conocidas de una especie, con su nombre por idioma. variedad_local (en
-- predio_cultivos) sigue siendo texto libre: si coincide con `clave` se muestra el nombre del
-- idioma activo, si no, tal como lo escribio el agricultor.
CREATE TABLE variedad_especie (
  especie VARCHAR NOT NULL REFERENCES especie(especie),
  clave VARCHAR NOT NULL,
  nombre_es VARCHAR NOT NULL,
  nombre_en VARCHAR NOT NULL,
  fuente VARCHAR NOT NULL,
  PRIMARY KEY (especie, clave)
);

-- Equivalencia entre las categorias de luz de EcoCrop y la radiacion global horizontal
-- (GHI) del sitio. EcoCrop NO publica esta equivalencia ni usa la luz en su modelo: los
-- umbrales son criterio propio de este proyecto, sin validar -- por eso viven en una
-- tabla con `fuente` y no en el codigo, y por eso el motor solo los usa para penalizar
-- el puntaje, nunca para descartar una especie. `orden` 1 = mas luz.
CREATE TABLE equivalencia_luz_ghi (
  categoria VARCHAR PRIMARY KEY,
  orden INT NOT NULL UNIQUE,
  ghi_min_kwh_m2_dia FLOAT NOT NULL,   -- limite inferior (inclusivo) de la categoria
  fuente VARCHAR NOT NULL DEFAULT 'criterio_propio_sin_validar'
);

CREATE TABLE rasgos_rotacion_especie (
  especie VARCHAR PRIMARY KEY,
  fija_nitrogeno BOOLEAN NOT NULL,
  familia_botanica VARCHAR NOT NULL,
  demanda_hidrica_relativa VARCHAR CHECK (demanda_hidrica_relativa IN ('alta', 'media', 'baja')),
  profundidad_raiz_relativa VARCHAR,
  -- Para motor_rotacion.PERFIL: exigente (demanda de nutrientes), intervalo_rotacion
  -- (temporadas minimas antes de repetir -- reemplaza al booleano ruptura_ciclo_patogeno),
  -- siembra_mes/siembra_dia (default antes de calibrar con el calendario dinamico), perenne
  -- (pradera/barbecho como opcion real de rotacion, no solo "sembrar algo").
  exigente BOOLEAN,
  intervalo_rotacion INT,
  siembra_mes INT,
  siembra_dia INT,
  perenne BOOLEAN NOT NULL DEFAULT false,
  -- Fase 1 del plan de MVP: max_ciclo (antes global en motor_rotacion.evaluar_cultivos)
  -- pasa a ser por especie, nullable, con fallback al valor global en el código si es NULL.
  -- Resuelve el bug documentado de que papa falla por corte de días, no por clima real.
  max_ciclo_dias INT
);

-- Reglas de dano por fase x peligro (services/motor_estres.Regla). Una especie sin filas
-- aqui NO tiene "riesgo cero" -- motor_rotacion.evaluar_cultivos() la trata como "no
-- modelada" (relleno neutro), nunca como libre de riesgo. Ver advertencia en ese archivo.
CREATE TABLE regla_dano_especie (
  id SERIAL PRIMARY KEY,
  especie VARCHAR NOT NULL,
  variedad_local VARCHAR,
  fase VARCHAR NOT NULL,       -- 'ini->fin' | 'cosecha' | '*'
  peligro VARCHAR NOT NULL,    -- helada | calor | sequia | anegamiento | lluvia_cosecha | ceniza | tizon
  umbral FLOAT NOT NULL,
  minimo INT NOT NULL DEFAULT 1,
  efecto VARCHAR NOT NULL CHECK (efecto IN ('parcial', 'total', 'atraso')),
  valor FLOAT NOT NULL DEFAULT 0,
  fuente VARCHAR NOT NULL DEFAULT 'placeholder_sin_validar',
  -- Mitigacion por manejo real (manejo_predio.tipo_labor) -- ver services/motor_estres.Regla.
  -- Solo tiene sentido para peligros bioticos (tizon via fungicida); NULL en el resto --
  -- ningun insumo evita una helada o una sequia, no poner mitigado_por ahi.
  mitigado_por VARCHAR,              -- tipo_labor de manejo_predio que atenua esta regla
  factor_mitigacion FLOAT NOT NULL DEFAULT 0,      -- fraccion de 'valor' que se evita
  ventana_mitigacion_dias INT NOT NULL DEFAULT 0   -- dias previos al evento que protegen
);

-- ============================================================
-- Rotación: prioridades del agricultor — pertenecen a la tierra, no al ciclo actual
-- ============================================================

CREATE TABLE prioridades_agricultor (
  id SERIAL PRIMARY KEY,
  id_parcela INT NOT NULL UNIQUE REFERENCES parcela(id),
  prioridad_agua INT CHECK (prioridad_agua BETWEEN 1 AND 5),
  prioridad_ingreso INT CHECK (prioridad_ingreso BETWEEN 1 AND 5),
  prioridad_suelo INT CHECK (prioridad_suelo BETWEEN 1 AND 5),
  restricciones_equipo TEXT[]
);

-- ============================================================
-- Red de alertas de variedad (sustituye a "guardadoras" institucionales)
-- ============================================================

CREATE TABLE alerta_busqueda_variedad (
  id SERIAL PRIMARY KEY,
  id_parcela_solicitante INT NOT NULL REFERENCES parcela(id),
  especie VARCHAR NOT NULL,
  caracteristicas_requeridas TEXT[],
  unidad_administrativa_local VARCHAR NOT NULL,
  fecha_creacion DATE NOT NULL DEFAULT CURRENT_DATE,
  estado VARCHAR NOT NULL DEFAULT 'abierta' CHECK (estado IN ('abierta', 'cerrada'))
);

CREATE TABLE respuesta_alerta (
  id SERIAL PRIMARY KEY,
  id_alerta INT NOT NULL REFERENCES alerta_busqueda_variedad(id),
  id_usuario_respondiente INT NOT NULL REFERENCES usuarios(id),
  descripcion_semilla_ofrecida TEXT NOT NULL,
  fecha_respuesta DATE NOT NULL DEFAULT CURRENT_DATE
);

-- Conocimiento tradicional de variedad, aportado por cualquier agricultor que la siembra
-- (función de guardián sin el rol institucional). No se confía en un solo aporte: ver
-- docs/modelo-conceptual-phenoshield.md sección 8.3 para el umbral de coincidencia que
-- promueve esto a requisitos_especie/rasgos_rotacion_especie.
CREATE TABLE caracteristica_variedad_aportada (
  id SERIAL PRIMARY KEY,
  especie VARCHAR NOT NULL,
  variedad_local VARCHAR NOT NULL,
  id_usuario_aportante INT NOT NULL REFERENCES usuarios(id),
  caracteristicas TEXT[],
  ciclo_dias_estimado INT,
  descripcion_libre TEXT,
  fecha_aporte DATE NOT NULL DEFAULT CURRENT_DATE
);

-- Vista pública: lo único que ve otro agricultor de una alerta/respuesta.
-- Nunca expone id_parcela_solicitante, id_usuario_respondiente, ni geometría exacta.
CREATE VIEW vista_publica_alerta AS
  SELECT id, especie, caracteristicas_requeridas, unidad_administrativa_local, fecha_creacion, estado
  FROM alerta_busqueda_variedad;

CREATE VIEW vista_publica_respuesta AS
  SELECT id, id_alerta, descripcion_semilla_ofrecida, fecha_respuesta
  FROM respuesta_alerta;

-- ============================================================
-- Ingesta de datos NASA: jobs asíncronos y cache de consulta
-- ============================================================

-- Sin CHECK de valores fijos en proveedor/producto: el catálogo de fuentes
-- crece (agregamos VNP13A1, GRACE, GAEZ a mitad de este proyecto). Validar
-- valores conocidos en la capa de aplicación, no en la base de datos.
-- Una fila por intento. Cuelga de un perfil climatico regional (extraccion historica
-- de una region) o de un predio (services/ingesta_predio.py) -- nunca de ninguno.
CREATE TABLE job_extraccion (
  id SERIAL PRIMARY KEY,
  id_perfil_climatico INT REFERENCES perfil_climatico_regional(id),
  id_parcela INT REFERENCES parcela(id),
  proveedor VARCHAR NOT NULL,
  producto VARCHAR NOT NULL,
  job_id_externo VARCHAR,
  estado VARCHAR NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'en_proceso', 'completo', 'error')),
  detalle TEXT,                    -- causa del error; uso interno, no se muestra al agricultor
  fecha_solicitud TIMESTAMP NOT NULL DEFAULT now(),
  fecha_completado TIMESTAMP
);
CREATE INDEX idx_job_extraccion_parcela ON job_extraccion (id_parcela, proveedor);

-- Capas de predio: HLS, SRTM, SMAP, POWER, ECOSTRESS — todo lo que se consulta
-- por polígono o centroide de un predio específico.
CREATE TABLE cache_consulta_grilla (
  id SERIAL PRIMARY KEY,
  id_parcela INT NOT NULL REFERENCES parcela(id),
  capa VARCHAR NOT NULL,
  periodo_inicio DATE NOT NULL,
  periodo_fin DATE NOT NULL,
  valor FLOAT,
  resolucion_nativa VARCHAR NOT NULL,
  version_producto VARCHAR,
  cobertura VARCHAR NOT NULL CHECK (cobertura IN ('completa', 'parcial_nubes', 'sin_dato')),
  fecha_consulta TIMESTAMP NOT NULL DEFAULT now(),
  UNIQUE (id_parcela, capa, periodo_inicio, periodo_fin)
);

-- Un valor por celda de la grilla del predio, capa e intervalo (el mapa del predio).
-- cache_consulta_grilla guarda un valor por predio; esto guarda la variacion interna.
CREATE TABLE cache_celda (
  id BIGSERIAL PRIMARY KEY,
  id_parcela INT NOT NULL REFERENCES parcela(id),
  celda_i INT NOT NULL,            -- indices de ST_SquareGrid(lado_celda_m, perimetro en srid_utm)
  celda_j INT NOT NULL,
  capa VARCHAR NOT NULL,           -- 'ndvi'
  periodo_inicio DATE NOT NULL,
  periodo_fin DATE NOT NULL,
  valor FLOAT,
  visible FLOAT,                   -- fraccion de la celda (dentro del perimetro) que se vio, 0 a 1
  fecha_consulta TIMESTAMP NOT NULL DEFAULT now(),
  UNIQUE (id_parcela, celda_i, celda_j, capa, periodo_inicio)
);
CREATE INDEX idx_cache_celda_parcela ON cache_celda (id_parcela, capa, periodo_inicio);

-- Calibración de microclima por predio: delta de temperatura (no offset de días) que
-- hace coincidir la suma térmica de la grilla con la fecha real de un indicador local
-- observado en ese predio. Ver services/pheno_engine.delta_microclima.
CREATE TABLE calibracion_microclima_parcela (
  id SERIAL PRIMARY KEY,
  id_parcela INT NOT NULL REFERENCES parcela(id),
  indicador VARCHAR NOT NULL,
  delta_temperatura FLOAT NOT NULL,
  n_observaciones INT NOT NULL,
  fecha_calibracion DATE NOT NULL DEFAULT CURRENT_DATE
);

-- Capas regionales: GRACE (~300km) y cualquier otra señal que por diseño
-- nunca varía entre predios de la misma región. Separada de la tabla anterior
-- para no repetir el mismo valor fila por fila en cada predio.
CREATE TABLE cache_consulta_regional (
  id SERIAL PRIMARY KEY,
  id_perfil_climatico INT NOT NULL REFERENCES perfil_climatico_regional(id),
  capa VARCHAR NOT NULL,
  periodo_inicio DATE NOT NULL,
  periodo_fin DATE NOT NULL,
  valor FLOAT,
  fecha_consulta TIMESTAMP NOT NULL DEFAULT now(),
  UNIQUE (id_perfil_climatico, capa, periodo_inicio, periodo_fin)
);

-- ============================================================
-- Notificaciones (Flujo 7) — qué cambió materialmente y qué ya se entregó
-- ============================================================

CREATE TABLE notificacion_pendiente (
  id SERIAL PRIMARY KEY,
  id_parcela INT NOT NULL REFERENCES parcela(id),
  tipo VARCHAR NOT NULL,
  contenido JSONB NOT NULL,
  fecha_generada TIMESTAMP NOT NULL DEFAULT now(),
  entregada BOOLEAN NOT NULL DEFAULT false
);
CREATE INDEX idx_notificacion_pendiente_parcela ON notificacion_pendiente (id_parcela, entregada);

-- ============================================================
-- Ganado: lotes del predio y reglas con parametros (database/migracion_ganado.sql)
-- ============================================================

CREATE TABLE lote_ganado (
  id SERIAL PRIMARY KEY,
  id_parcela INT NOT NULL REFERENCES parcela(id) ON DELETE CASCADE,
  nombre VARCHAR(60),
  especie VARCHAR NOT NULL CHECK (especie IN ('bovino', 'ovino')),
  categoria VARCHAR NOT NULL,
  n_animales INT NOT NULL CHECK (n_animales BETWEEN 1 AND 5000),
  peso_prom_kg REAL NOT NULL CHECK (peso_prom_kg BETWEEN 5 AND 1200),
  fecha_esquila DATE,
  alimentacion VARCHAR CHECK (alimentacion IS NULL OR alimentacion IN ('pradera', 'pradera_suplemento', 'racion')),
  creado TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((especie = 'bovino' AND categoria IN ('seca_o_toro', 'lactante', 'crecimiento'))
      OR (especie = 'ovino' AND categoria IN ('mantencion', 'gestacion_tardia', 'lactancia', 'cordero_engorde'))),
  CHECK (fecha_esquila IS NULL OR especie = 'ovino')
);
CREATE INDEX idx_lote_ganado_parcela ON lote_ganado (id_parcela);

-- Potreros: las partes en que el agricultor divide su predio (ver database/migracion_potreros.sql).
CREATE TABLE potrero (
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
CREATE INDEX idx_potrero_parcela ON potrero (id_parcela);
-- Un lote esta en un solo potrero a la vez; un cultivo puede ocupar varios.
CREATE UNIQUE INDEX idx_potrero_lote ON potrero (id_lote) WHERE id_lote IS NOT NULL;

-- Cuando entro y salio cada lote de cada potrero (ver database/migracion_potrero_estadia.sql).
CREATE TABLE potrero_estadia (
  id SERIAL PRIMARY KEY,
  id_parcela INT NOT NULL REFERENCES parcela(id) ON DELETE CASCADE,
  id_potrero INT NOT NULL REFERENCES potrero(id) ON DELETE CASCADE,
  -- Si el lote se quita del predio, la estadia queda: el descanso del potrero se cuenta igual.
  id_lote INT REFERENCES lote_ganado(id) ON DELETE SET NULL,
  desde DATE NOT NULL,
  hasta DATE,                     -- NULL: siguen ahi
  CHECK (hasta IS NULL OR hasta > desde)
);
CREATE INDEX idx_potrero_estadia_parcela ON potrero_estadia (id_parcela);
CREATE UNIQUE INDEX idx_potrero_estadia_abierta ON potrero_estadia (id_potrero) WHERE hasta IS NULL;
CREATE UNIQUE INDEX idx_potrero_estadia_lote ON potrero_estadia (id_lote) WHERE hasta IS NULL AND id_lote IS NOT NULL;

-- Los numeros biologicos viven aca, no en el codigo. `confianza`: C corroborada (2 fuentes o mas coinciden),
-- U fuente unica, I inferido por quien diseña (sin fuente). Una regla sin parametro verificado no alerta:
-- el motor responde "consultar" (services/motor_ganado.py).
-- Cortes de nivel de la nota por vocacion (services/vocaciones.py). Valores de partida: database/migracion_vocaciones.sql.
CREATE TABLE regla_vocacion (
  clave VARCHAR PRIMARY KEY,
  valor JSONB NOT NULL,
  nota TEXT
);

CREATE TABLE regla_ganado (
  clave VARCHAR PRIMARY KEY,
  valor JSONB NOT NULL,
  unidad VARCHAR,
  confianza CHAR(1) NOT NULL CHECK (confianza IN ('C', 'U', 'I')),
  fuente VARCHAR NOT NULL,
  nota TEXT
);

-- Agua del predio (database/migracion_agua_predio.sql)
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
  chequeo_agua JSONB NOT NULL DEFAULT '{}'::jsonb,  -- lista de chequeo en terreno del mapa de agua somera
  actualizado TIMESTAMP NOT NULL DEFAULT now()
);

-- Planificar infraestructura: el ultimo plan calculado por submodulo y predio (ver database/migracion_plan_infraestructura.sql).
CREATE TABLE IF NOT EXISTS plan_infraestructura (
  id_parcela INT NOT NULL REFERENCES parcela(id) ON DELETE CASCADE,
  submodulo VARCHAR(30) NOT NULL,
  entrada JSONB NOT NULL,
  resultado JSONB NOT NULL,
  actualizado TIMESTAMP NOT NULL DEFAULT now(),
  PRIMARY KEY (id_parcela, submodulo)
);

-- Planificar infraestructura, vigilancia del entorno (ver database/migracion_vigilancia.sql).
CREATE TABLE vigilancia_revision (
  id SERIAL PRIMARY KEY,
  id_parcela INT NOT NULL REFERENCES parcela(id) ON DELETE CASCADE,
  origen VARCHAR(10) NOT NULL CHECK (origen IN ('usuario', 'semanal')),
  estado VARCHAR(10) NOT NULL CHECK (estado IN ('en_curso', 'completa', 'error')),
  iniciada TIMESTAMP NOT NULL DEFAULT now(),
  terminada TIMESTAMP,
  resultado JSONB,
  error VARCHAR(300)
);
CREATE INDEX vigilancia_revision_predio ON vigilancia_revision (id_parcela, iniciada DESC);

-- Un aviso es "el mismo" si coincide el predio, el tipo y la huella (tipo + celda de ~100 m): una tala que sigue visible
-- una semana despues actualiza ultima_vez en vez de crear otro aviso.
CREATE TABLE vigilancia_aviso (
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
