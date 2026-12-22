// Cliente del API real de mogen (ver ../../main.py). Cubre auth, predios (mapa
// por celdas, clima diario, especies candidatas), cultivos, fenología y el tiempo por comuna.
import { borrar, guardar, leer } from '../state/storage'
import { leerToken } from './sesionToken'
import { guardarLocal, leerLocal } from './cacheLocal'
import { esViejo, registrarFresco, registrarViejo } from './frescura'
import type { NombresCatalogo } from './nombres'
import { tr } from '../i18n/dictionary'
import type { Escena } from './escena3d'

// Una consulta que tarda más que esto se da por perdida: mejor un aviso claro que una pantalla esperando sin fin.
const TIEMPO_MAX_MS = 90_000

const BASE_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:8000'

// El teléfono no tiene conexión: se avisa al instante, sin esperar el tope de tiempo.
export class ErrorSinRed extends Error {
  constructor() {
    super('sin conexión')
  }
}

export class ApiError extends Error {
  status: number
  detail: unknown
  constructor(status: number, detail: unknown) {
    super(typeof detail === 'string' ? detail : JSON.stringify(detail))
    this.status = status
    this.detail = detail
  }
}

// Texto para mostrar al agricultor a partir de un error del API. FastAPI responde
// `detail` como texto, como objeto {mensaje, ...} o como lista de errores de validación.
export function mensajeDeError(error: unknown, porDefecto: string): string {
  if (error instanceof DOMException && error.name === 'TimeoutError') return tr('api_tiempo_agotado')
  if (error instanceof ErrorSinRed || error instanceof TypeError) return tr('api_sin_conexion')
  if (!(error instanceof ApiError)) return porDefecto
  const detalle = error.detail
  if (typeof detalle === 'string') return delServidor(detalle)
  if (detalle && typeof detalle === 'object' && 'mensaje' in detalle) {
    return delServidor(String((detalle as { mensaje: unknown }).mensaje))
  }
  // Un 5xx sin mensaje propio (la puerta de entrada responde 502 cuando la API está reiniciando o caída): el problema
  // es del servicio y no de lo que hizo la persona, así que se dice y se invita a reintentar.
  if (error.status >= 500) return tr('api_servicio_caido')
  return porDefecto
}

// Los mensajes fijos del servidor llegan en español: los que la gente puede ver se traducen aquí por su texto exacto.
const MENSAJES_SERVIDOR: Record<string, string> = {
  'Demasiados intentos. Espera unos minutos e intenta otra vez.': 'servidor_demasiados_intentos',
  'Base de datos no disponible': 'servidor_sin_base',
  'Parcela no existe': 'servidor_parcela_no_existe',
  'Predio no existe': 'servidor_parcela_no_existe',
  'El perímetro se cruza a sí mismo; dibújalo de nuevo sin cruzar líneas': 'servidor_perimetro_cruzado',
  'El potrero se cruza a sí mismo; dibújalo de nuevo sin cruzar líneas': 'servidor_potrero_cruzado',
  'El potrero queda fuera de tu predio; dibújalo dentro del borde': 'servidor_potrero_fuera',
  'Ese lugar ya es de otro potrero; dibújalo al lado': 'servidor_potrero_ocupado',
  'El potrero es muy chico; dibújalo más grande': 'servidor_potrero_chico',
  'Potrero no existe': 'servidor_potrero_no_existe',
  'La especie no está en el catálogo': 'servidor_especie_no_catalogo',
  'Cultivo no existe': 'servidor_cultivo_no_existe',
  'El cultivo no tiene fecha de siembra': 'servidor_cultivo_sin_fecha',
  'Todavía no hay clima diario del predio desde la fecha de siembra': 'servidor_sin_clima',
  'Esta especie todavía no tiene seguimiento por etapa: solo se evalúa si el sitio le sirve': 'servidor_sin_seguimiento',
  'Indicador no existe': 'servidor_indicador_no_existe',
  'Dibuja el perímetro del predio antes de trazar caminos': 'servidor_perimetro_caminos',
  'Dibuja el perímetro del predio antes de planificar los árboles': 'servidor_perimetro_arboles',
  'El predio debe ser un solo polígono': 'servidor_un_poligono',
  'El punto de los animales debe estar dentro del predio': 'servidor_punto_animales',
  'El relieve no responde, intenta de nuevo en un rato': 'servidor_relieve_caido',
  'Las alturas del dosel no responden, intenta de nuevo en un rato': 'servidor_dosel_caido',
  'No hay alturas del dosel para este predio': 'servidor_sin_dosel',
  'No hay relieve para este predio': 'servidor_sin_relieve',
  'Primero calcula el plan hídrico': 'servidor_sin_plan_hidrico',
  'Dibuja el perímetro del predio antes de buscar agua subterránea': 'servidor_perimetro_subterranea',
  'Falta el relieve del predio: abre primero «Dónde buscar agua primero» y vuelve en unos minutos': 'servidor_falta_somera',
  'Dibuja el perímetro del predio antes de vigilar su entorno': 'servidor_perimetro_vigilancia',
  'La vigilancia del entorno no está disponible por ahora': 'servidor_vigilancia_no_disponible',
  'Ya hay una revisión en curso': 'servidor_revision_en_curso',
  'Este predio se revisó hace menos de 6 horas': 'servidor_revision_reciente',
}

function delServidor(texto: string): string {
  const clave = MENSAJES_SERVIDOR[texto]
  return clave ? tr(clave) : texto
}

async function peticion<T>(
  ruta: string,
  opciones: { method?: string; body?: unknown; query?: Record<string, string | number | boolean | undefined> } = {},
): Promise<T> {
  const url = new URL(BASE_URL + ruta)
  if (opciones.query) {
    for (const [clave, valor] of Object.entries(opciones.query)) {
      if (valor !== undefined) url.searchParams.set(clave, String(valor))
    }
  }
  const token = leerToken()
  const metodo = opciones.method ?? 'GET'
  const pedir = () =>
    fetch(url.toString(), {
      method: metodo,
      headers: {
        ...(opciones.body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: opciones.body ? JSON.stringify(opciones.body) : undefined,
      signal: AbortSignal.timeout(TIEMPO_MAX_MS),
    })
  if (metodo === 'GET' && typeof navigator !== 'undefined' && navigator.onLine === false) throw new ErrorSinRed()
  // Una lectura que se corta en el camino (el móvil cambia de red, el servidor reinicia) se repite una vez: leer
  // dos veces no cambia nada. Una escritura no se repite, podría anotarse dos veces.
  let res: Response
  try {
    res = await pedir()
  } catch (error) {
    // Una escritura no se repite; una lectura que ya agotó el tiempo tampoco: repetirla duplicaba la espera.
    if (metodo !== 'GET' || (error instanceof DOMException && error.name === 'TimeoutError')) throw error
    await new Promise((resolver) => setTimeout(resolver, 1500))
    res = await pedir()
  }
  if (!res.ok) {
    let detail: unknown = null
    try {
      detail = await res.json()
    } catch {
      detail = await res.text().catch(() => null)
    }
    throw new ApiError(res.status, (detail as { detail?: unknown })?.detail ?? detail)
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

// Memoria corta de lecturas: varias pantallas piden lo mismo (el predio, el seguimiento
// del cultivo, el ranking) y cada consulta tarda segundos. Una lectura repetida dentro de
// la vigencia comparte la misma promesa; cualquier escritura la vacía.
const VIGENCIA_MS = 10 * 60 * 1000
const memoria = new Map<string, { momento: number; consulta: Promise<unknown> }>()

// Una lectura que llega se guarda en el teléfono. Si la siguiente falla porque no hay conexión (o el servidor está
// caído), se devuelve lo último guardado y se anota que es viejo. Si el servidor responde con un error (409, 404,
// 401...), se respeta: ese error es la respuesta, no se tapa con un dato anterior.
async function conRespaldo<T>(clave: string, pedir: () => Promise<T>): Promise<T> {
  try {
    const valor = await pedir()
    registrarFresco(clave)
    void guardarLocal(clave, valor)
    return valor
  } catch (err) {
    if (err instanceof ApiError && err.status < 500) throw err
    const guardado = await leerLocal<T>(clave)
    if (!guardado) throw err
    registrarViejo(clave, guardado.momento)
    return guardado.valor
  }
}

function conMemoria<T>(clave: string, pedir: () => Promise<T>, fresco = false): Promise<T> {
  const guardada = memoria.get(clave)
  if (!fresco && guardada && Date.now() - guardada.momento < VIGENCIA_MS) return guardada.consulta as Promise<T>
  const consulta = conRespaldo(clave, pedir)
  memoria.set(clave, { momento: Date.now(), consulta })
  // Un dato viejo (de cuando no había conexión) no se queda en la memoria: la próxima vez se vuelve a pedir.
  consulta.then(() => {
    if (esViejo(clave) && memoria.get(clave)?.consulta === consulta) memoria.delete(clave)
  }, () => undefined)
  consulta.catch(() => {
    if (memoria.get(clave)?.consulta === consulta) memoria.delete(clave)
  })
  return consulta
}

export function olvidarLecturas(): void {
  memoria.clear()
}

// Lo medido del sitio (clima normal, radiación, pH) cambia con la ingesta mensual y con lo que el agricultor declara
// del suelo: queda en el dispositivo y se vuelve a pedir pasado este tiempo, o antes si algo lo invalida.
const VIGENCIA_SITIO_MS = 24 * 60 * 60 * 1000
const claveSitio = (idParcela: number) => `sitio_${idParcela}`

export function olvidarSitio(idParcela: number): void {
  borrar(claveSitio(idParcela))
  memoria.delete(`sitio/${idParcela}`)
}

// ---------------------------------------------------------------- tipos
export interface Usuario {
  id: number
  nombre: string
  rol: 'agricultor' | 'admin'
}

export type EstadoFuente =
  | 'pendiente'
  | 'en_proceso'
  | 'completo'
  | 'error'
  | 'sin_iniciar'
  | 'interrumpida'
  | 'vencida'
  | 'sin_configurar'
  | 'no_aplica'

export interface EstadoDeFuente {
  estado: EstadoFuente
  detalle: 'sin_cobertura' | null
  reintentable: boolean
  con_error: boolean
}

export type EstadoIngesta = Record<string, EstadoDeFuente>

export interface Poligono {
  type: 'Polygon'
  coordinates: number[][][]
}

export interface ParcelaResumen {
  id: number
  nombre: string | null
  pais: string | null
  region: string | null
  altitud_msnm: number | null
  lat: number
  lon: number
  hectareas: number
  perimetro: Poligono
}

export interface Parcela extends ParcelaResumen {
  perimetro: Poligono
  origen_perimetro: 'dibujado' | 'cuadrado_aproximado' | string
  lado_celda_m: number | null
  ecorregion: { nombre: string; bioma: string | null } | null
  estado_ingesta: EstadoIngesta
}

export interface DiaConFocos {
  fecha: string
  focos: number
  distancia_min_km: number | null
  frp_max_mw: number | null
}

export interface ParcelaDetalle extends Parcela {
  suelo: SueloDeclarado
  incendios_cercanos: { radio_km: number; revisado: [string, string] | null; dias_con_focos: DiaConFocos[] }
  curva_satelital: { viable: boolean | null; ventanas_con_pasada_pct?: number | null }
  cercania_cauce: CercaniaCauce
}

export interface CercaniaCauce {
  clase: 'muy_cerca' | 'cerca' | 'lejos' | null
  celdas_con_dato: number
  umbrales_m: [number, number]
  parte_muy_cerca?: number
  parte_cerca?: number
  hand_minimo_m?: number
  hand_mediano_m?: number
}

export type CapaMapa = 'ndvi' | 'altitud' | 'pendiente' | 'hand'
// Capas que el API sirve pero la pantalla de Zonas no ofrece: la imagen de verdor de NASA HLS (30 m) que ve Hoy.
export type CapaServida = CapaMapa | 'ndvi_hls'

export interface CeldaMapa {
  type: 'Feature'
  geometry: { type: string; coordinates: unknown }
  properties: {
    i: number
    j: number
    fraccion_dentro: number
    valor: number | null
    fecha: string | null
    dias_de_antiguedad: number | null
    visible: number | null
  }
}

// Una fecha en que el satélite vio casi todo el predio: su verdor medio y qué parte tiene poco.
export interface PasadaVerdor {
  fecha: string
  media: number
  parte_poco_verdor: number
}

export interface MapaPredio {
  type: 'FeatureCollection'
  features: CeldaMapa[]
  capa: CapaServida
  unidad: string
  fuente: string
  resolucion_de_la_fuente_m: number
  fecha_comun: string | null
  // Faltan en un mapa guardado sin conexión por una versión anterior de la app.
  pasadas?: PasadaVerdor[]
  hace_un_ano?: { fecha: string; media: number } | null
  celdas: number
  celdas_con_dato: number
  resumen: { minimo: number; maximo: number; mediana: number } | null
  origen_perimetro: string
  lado_celda_m: number | null
  hectareas: number
  estado_ingesta: EstadoDeFuente
}

export interface DiaClima {
  fecha: string
  tmin: number | null
  tmax: number | null
  lluvia_mm: number | null
  humedad_relativa: number | null
  // Código de tiempo del día (WMO, sacado del símbolo de MET Norway); null donde el modelo no lo trae (días viejos).
  codigo_tiempo: number | null
  fuente: string | null
  horizonte: 'observado' | 'pronostico'
}

export interface ClimaPredio {
  id_parcela: number
  hoy: string
  dias: DiaClima[]
  estado_ingesta: EstadoIngesta
}

// El tiempo de ahora en un punto (pronóstico de modelo de MET Norway, no medición).
export interface ClimaZona {
  hoy: string
  temperatura_c: number
  humedad_relativa: number
  viento_kmh: number
  codigo_tiempo: number | null
  lluvia_hoy_mm: number | null
  // Primer día de los próximos 7 con mínima de 0 °C o menos; null si no hay.
  primera_helada: string | null
}

export type TipoAlertaClima = 'helada' | 'calor' | 'lluvia_fuerte' | 'calentamiento_brusco' | 'enfriamiento_brusco'

// Un cambio fuerte de clima que viene para el predio (no depende del cultivo). `valor` es el extremo del tramo:
// °C para helada, calor y saltos (el salto lleva signo), mm para lluvia fuerte.
export interface AlertaClima {
  tipo: TipoAlertaClima
  primer_dia: string
  ultimo_dia: string
  valor: number
  horizonte: 'observado' | 'pronostico'
  fuerte: boolean
}

export interface AlertasClima {
  id_parcela: number
  hoy: string
  hay_datos: boolean
  // Último día revisado (fin del pronóstico); solo viene cuando hay datos.
  hasta?: string
  // Umbrales con que se midió: de la historia del predio ('local') o los de referencia ('defecto').
  umbrales?: { origen: 'local' | 'defecto'; anios: number; calor_c: number; lluvia_fuerte_mm: number; salto_c: number }
  alertas: AlertaClima[]
}

export interface Cultivo {
  id: number
  especie: string
  variedad_local: string | null
  fecha_siembra: string
}

export interface CultivoDeclarado extends Cultivo {
  id_parcela: number
  nivel_madurez: string
  fenologia_disponible: boolean
  etapas: string[]
}

export type Factor =
  | 'temperatura' | 'humedad' | 'helada' | 'ph' | 'radiacion' | 'altitud' | 'textura'
  | 'drenaje' | 'salinidad' | 'profundidad' | 'fertilidad'

// Lo que el agricultor responde sobre su suelo; null = sin responder. No se puede medir desde el satélite.
export interface SueloDeclarado {
  drenaje: 'poorly' | 'well' | 'excessive' | null
  salinidad: 'low' | 'medium' | 'high' | null
  profundidad: 'very_shallow' | 'shallow' | 'medium' | 'deep' | null
  fertilidad: 'low' | 'moderate' | 'high' | null
}

export type CategoriaClima = 'tradicional' | 'emergente' | 'en_riesgo'
export type Escenario = 'observado' | 'ssp245' | 'ssp585'

// Compatibilidad de una especie en un periodo: la de un año típico (la mediana) y la de un año difícil (el peor decil).
export interface PeriodoClima {
  tipico: number | null
  dificil: number | null
}

export interface ClimaEspecie {
  historico: PeriodoClima
  reciente: PeriodoClima
  proyectado: PeriodoClima
  categoria: CategoriaClima | null
  cambio_tipico_hasta_horizonte: number
}

export interface SerieClimatica {
  anios: number
  primer_anio: number
  ultimo_anio: number
  periodo_historico: [number, number]
  periodo_reciente: [number, number]
  horizonte: number
  temp_c_por_decada_observada: number
  temp_c_por_decada_usada: number
  lluvia_pct_por_decada_observada: number
  // 'cmip6' cuando el futuro sale de los modelos climáticos; si se pidió un escenario CMIP6 y el predio queda fuera
  // de Chile, vuelve 'observado'.
  escenario: 'observado' | 'supuesto' | 'cmip6'
  cmip6?: CambioCmip6
  indicadores?: { reciente: IndicadoresClima | null; proyectado: IndicadoresClima | null }
}

// Cuánto cambia el clima de la celda del predio hacia 2040 según cinco modelos CMIP6 (NEX-GDDP, NASA): la mediana y
// el rango entre modelos.
export interface CambioCmip6 {
  fuente: string
  escenario: 'ssp245' | 'ssp585'
  modelos: string[]
  periodo_base: string
  periodo_futuro: string
  temp_c: number
  temp_c_rango: [number, number]
  lluvia_pct: number
  lluvia_pct_rango: [number, number]
}

// Promedio por año, calculado con xclim sobre los años recientes del predio o esos años llevados a 2040.
export interface IndicadoresClima {
  anios: number
  dias_helada: number
  dias_calor: number
  racha_seca_max_dias: number
  grados_dia: number
}

// Una variedad, subespecie o cultivar de la misma especie, tal como la distingue EcoCrop, con su compatibilidad.
export interface VariedadEcocrop {
  nombre_cientifico: string
  rango: 'variedad' | 'subespecie' | 'forma' | 'cultivar' | null
  nombre: string | null
  puntaje: number | null
  apta: boolean | null
  mejor: boolean
}

export interface Candidata {
  especie: string
  // Solo si la especie tiene variedades: todas, de la que más conviene a la que menos, y cuál es la mejor
  // (null si la mejor es la especie sin variedad).
  variedades?: VariedadEcocrop[]
  variedad_recomendada?: { rango: NonNullable<VariedadEcocrop['rango']>; nombre: string } | null
  nombre_cientifico: string | null
  nombres_comunes: string | null
  nombre_es: string | null
  nombre_en: string | null
  categorias: string[]
  apta: boolean | null
  marginal?: boolean
  puntaje: number | null
  puntaje_ano_dificil?: number
  clima?: ClimaEspecie
  puntaje_simulacion?: number | null
  puntaje_ecocrop?: number | null
  correcciones?: { tipo: string; ph_sitio?: number; ph_minimo?: number; fertilidad_sitio?: string; fertilidad_requerida?: string }[]
  factores: Partial<Record<Factor, number>>
  factor_limitante?: Factor | null
  mes_inicio_temporada?: number | null
  duracion_temporada_meses?: number | null
  nivel_madurez: string
  metodo: string
  fuera_de_rangos_ecocrop?: boolean
  simulacion?: { apta: boolean; siembra_simulada: string; perdida_simulada?: number; estado_simulado?: string }
}

export interface DatosSitio {
  periodo_clima: [string, string]
  temperatura_media_mensual: number[] | null
  temperatura_minima_mas_baja_mensual: number[] | null
  lluvia_mensual_mm: number[] | null
  lluvia_anual_mm: number | null
  ghi_mensual_kwh_m2_dia: number[] | null
  fuente_radiacion: string | null
  fuente_clima: 'cr2met' | 'power' | 'power_daymet' | null
  ph: number | null
  agua_disponible_suelo_mm: number | null
  fuente_agua_suelo: 'clsoilmaps' | 'estimado_textura' | null
  altitud_m: number | null
  altitud_celda_m: number | null
  correccion_temperatura_c: number
  textura: 'light' | 'medium' | 'heavy' | null
  suelo: SueloDeclarado
}

export interface SitioParcela {
  parcela: number
  datos_sitio: DatosSitio
  datos_faltantes: string[]
}

export interface CandidatasSiembra {
  parcela: number
  hectareas: number
  estado_ingesta: EstadoIngesta
  datos_sitio: DatosSitio
  especies_evaluadas: number
  especies_aptas: number
  criterio: 'multianual' | 'un_ano'
  serie_climatica: SerieClimatica | null
  escenario: Escenario
  especies_por_categoria_clima: Record<CategoriaClima, number> | null
  riego: boolean
  datos_faltantes: string[]
  suelo_sin_declarar: string[]
  candidatas: Candidata[]
}

export type Horizonte = 'observado' | 'pronostico' | 'estimado'

export interface EventoDano {
  fase: string
  peligro: string
  efecto: 'atraso' | 'parcial' | 'total' | string
  valor: number
  primer_dia: string
  ultimo_dia: string
  dias: number
  horizonte: Horizonte
}

export interface FaseCultivo {
  fase: string
  inicio: string
  fin: string | null
  estado: 'terminada' | 'en_curso' | 'futura'
  dias_por_horizonte: Partial<Record<Horizonte, number>>
  condiciones: {
    tmin_mas_baja: number
    tmax_mas_alta: number
    lluvia_mm: number
    humedad_relativa_media: number | null
    agua_suelo_minima: number
  } | null
  eventos: EventoDano[]
}

// Cuándo regar, estimado con el balance de agua del cultivo (sin medir el suelo). Solo las
// especies con parámetros de agua traen `disponible: true`.
export type EstadoRiego = 'sin_sembrar' | 'fuera_de_ciclo' | 'regar_ya' | 'proximos_dias' | 'sin_necesidad'

// Humedad del suelo de NASA POWER: la proporción (0 a 1) del máximo que el suelo puede almacenar, en una celda de
// unos 50 km. Es una referencia de la región, no una medición del predio ni el agua aprovechable del balance.
export interface HumedadSueloNasa {
  zona_raices: number
  superficie: number | null
  fecha: string
  ultimos_dias: { fecha: string; zona_raices: number }[]
  fuente: string
  resolucion_km: number
}

// Lo que llovió en el predio los últimos días (la serie diaria del propio predio), en milímetros y días.
export interface LluviaReciente {
  dias: number
  dias_con_dato: number
  total_mm: number
  ultima_lluvia: { hace_dias: number; mm: number } | null
}

export type Riego =
  | { disponible: false; motivo: string }
  | { disponible: true; estado: 'sin_sembrar' | 'fuera_de_ciclo' }
  | {
      disponible: true
      estado: 'regar_ya' | 'proximos_dias' | 'sin_necesidad'
      agua_pct: number
      umbral_pct: number
      ks_hoy: number
      capacidad_zona_raices_mm: number
      lamina_mm: number | null
      fecha_limite: string | null
      dias_para_riego: number | null
      dias_revisados: number
      ultimo_riego: string | null
      suelo_medido: boolean
      humedad_suelo_nasa?: HumedadSueloNasa
      lluvia_reciente?: LluviaReciente
    }

export interface Fenologia {
  id_cultivo: number
  id_parcela: number
  especie: string
  variedad_local: string | null
  siembra: string
  hoy: string
  horizontes: { observado_hasta: string | null; pronostico_hasta: string | null; estimado_hasta: string | null }
  // `confirmada`: la fecha es la que el agricultor reportó (brote, flor), no la simulada.
  etapas: { etapa: string; fecha: string | null; horizonte: Horizonte | null; confirmada?: boolean }[]
  fase_actual: string | null
  // Etapas derivadas de FAO-56 (días pasados a grados-día), no de una ficha de terreno: guía aproximada.
  calendario_aproximado: boolean
  fases: FaseCultivo[]
  estado: string
  riego: Riego
  perdida_observada: number
  perdida_con_pronostico: number
  perdida_proyectada: number | null
  atraso_dias: number
  eventos_externos: (DiaConFocos & { tipo: string; fase: string | null })[]
  incendios_revisados: [string, string] | null
  estado_ingesta: EstadoIngesta
}

export interface EspecieConSeguimiento {
  especie: string
  etapas: string[]
  nivel_madurez: string
  calendario_aproximado: boolean
  siembra_mes: number | null
  siembra_dia: number | null
}

// ---------------------------------------------------------------- auth
export function registrarAgricultor(datos: {
  nombre: string
  telefono: string
  password: string
  pais?: string
  lat: number
  lon: number
}) {
  return peticion<{ access_token: string }>('/api/auth/registro', { method: 'POST', body: datos })
}

// Cuenta sin teléfono ni contraseña que la app pide sola al abrirse: no hay pantalla de registro.
// El token que devuelve es la cuenta (dura un año), por eso AuthContext lo guarda y no lo pierde.
export function crearSesionAnonima() {
  return peticion<{ access_token: string }>('/api/auth/anonimo', { method: 'POST' })
}

export function loginAgricultor(datos: { telefono: string; password: string }) {
  return peticion<{ access_token: string }>('/api/auth/login', { method: 'POST', body: datos })
}

export function renovarSesion() {
  return peticion<{ access_token: string }>('/api/auth/renovar', { method: 'POST' })
}

// Borra en el servidor la cuenta y todo lo suyo (predios, cultivos, reportes, animales, planes). No se deshace.
export function borrarCuenta() {
  return peticion<{ borrada: boolean }>('/api/auth/cuenta/borrar', { method: 'POST', body: {} })
}

export function quienSoy() {
  return conRespaldo('quien_soy', () => peticion<Usuario>('/api/auth/yo'))
}

// ---------------------------------------------------------------- predios
export function crearParcela(perimetro: Poligono, nombre?: string) {
  olvidarLecturas()
  return peticion<Parcela>('/api/parcelas', { method: 'POST', body: { perimetro, nombre: nombre?.trim() || null } })
}

// Nombre de referencia del predio; vacío lo borra.
export function guardarNombre(idParcela: number, nombre: string) {
  olvidarLecturas()
  return peticion<{ nombre: string | null }>(`/api/parcelas/${idParcela}/nombre`, { method: 'PUT', body: { nombre: nombre.trim() || null } })
}

export function listarParcelas() {
  return conRespaldo('parcelas', () => peticion<{ parcelas: ParcelaResumen[] }>('/api/parcelas'))
}

// `fresco`: salta la memoria (para seguir el avance de la ingesta).
export function verParcela(idParcela: number, fresco = false) {
  return conMemoria(`parcela/${idParcela}`, () => peticion<ParcelaDetalle>(`/api/parcelas/${idParcela}`), fresco)
}

// Guarda solo lo que cambia; null borra la respuesta. Olvida las lecturas guardadas: la lista de especies cambia.
export function guardarSuelo(idParcela: number, cambios: Partial<SueloDeclarado>) {
  olvidarLecturas()
  olvidarSitio(idParcela)
  return peticion<{ suelo: SueloDeclarado }>(`/api/parcelas/${idParcela}/suelo`, { method: 'PUT', body: cambios })
}

export function mapaParcela(idParcela: number, capa: CapaServida, fecha?: string) {
  return conRespaldo(`mapa/${idParcela}/${capa}${fecha ? `/${fecha}` : ''}`, () => peticion<MapaPredio>(`/api/parcelas/${idParcela}/mapa`, { query: fecha ? { capa, fecha } : { capa } }))
}

export function climaParcela(idParcela: number, diasAtras = 30) {
  return conMemoria(`clima/${idParcela}/${diasAtras}`, () =>
    peticion<ClimaPredio>(`/api/parcelas/${idParcela}/clima`, { query: { dias_atras: diasAtras } }),
  )
}

// Lo medido del sitio del predio (Tu terreno), sin el ranking de especies. Se guarda en el dispositivo: abrir la
// pantalla otra vez no consulta de nuevo. Un 409 (todavía sin clima) no se guarda.
export async function sitioParcela(idParcela: number, fresco = false): Promise<SitioParcela> {
  const guardado = leer<{ momento: number; valor: SitioParcela } | null>(claveSitio(idParcela), null)
  if (!fresco && guardado && Date.now() - guardado.momento < VIGENCIA_SITIO_MS) return guardado.valor
  try {
    const valor = await conMemoria(`sitio/${idParcela}`, () => peticion<SitioParcela>(`/api/parcelas/${idParcela}/sitio`), fresco)
    guardar(claveSitio(idParcela), { momento: Date.now(), valor })
    registrarFresco(claveSitio(idParcela))
    return valor
  } catch (err) {
    // Sin conexión se muestra lo guardado aunque ya haya vencido (más de 24 h), anotando desde cuándo es.
    if (!guardado || (err instanceof ApiError && err.status < 500)) throw err
    registrarViejo(claveSitio(idParcela), guardado.momento)
    return guardado.valor
  }
}

// El tiempo donde está la persona. Las coordenadas se redondean a 0,1° (unos 11 km) antes de salir del dispositivo.
export function climaEnPunto(lat: number, lon: number) {
  const la = lat.toFixed(1)
  const lo = lon.toFixed(1)
  return conMemoria(`clima:${la},${lo}`, () => peticion<ClimaZona>(`/api/clima?lat=${la}&lon=${lo}`))
}

export function alertasClimaParcela(idParcela: number) {
  return conMemoria(`alertas_clima:${idParcela}`, () => peticion<AlertasClima>(`/api/parcelas/${idParcela}/alertas_clima`))
}

export function reintentarIngesta(idParcela: number) {
  olvidarLecturas()
  olvidarSitio(idParcela)
  return peticion<{ fuentes_encoladas: string[]; estado_ingesta: EstadoIngesta }>(
    `/api/parcelas/${idParcela}/ingesta`,
    { method: 'POST' },
  )
}

// El agricultor dice si riega: se guarda en el dispositivo y todas las pantallas lo usan.
export const leerRiego = () => leer<boolean>('riego', false)
export const guardarRiego = (riega: boolean) => guardar('riego', riega)

// Cómo cambia el clima hasta 2040 al evaluar el futuro: lo observado en el predio o los modelos CMIP6 con emisiones
// moderadas (SSP2-4.5) o altas (SSP5-8.5). Un escenario
// NO se guarda en el dispositivo: cada pantalla arranca en 'observado' y, si se elige otro, lo pasa por la
// dirección (?escenario=) a la pantalla que sigue. Guardado, cambiaba en silencio los resultados de Análisis,
// Rotación y el registro inicial.
export const ESCENARIOS: readonly Escenario[] = ['observado', 'ssp245', 'ssp585']

// Categorías de EcoCrop que el agricultor reconoce como comida.
export const CATEGORIAS_COMIDA = ['vegetables', 'roots/tubers', 'pulses (grain legumes)', 'cereals & pseudocereals'] as const

// Cada pantalla pide solo lo que muestra: el servidor filtra por categorías y recorta
// después, así el corte nunca deja afuera especies aptas de un grupo. `especie` trae solo
// esa (apta o no); `limite` en 1 sirve cuando solo importan los datos del sitio.
export function candidatasSiembra(
  idParcela: number,
  opciones: {
    categorias?: readonly string[]; limite?: number; especie?: string; riego?: boolean
    escenario?: Escenario; climaFuturo?: CategoriaClima
  } = {},
) {
  const query = {
    limite: opciones.limite ?? 20,
    incluir_no_aptas: false,
    categorias: opciones.categorias?.length ? opciones.categorias.join(',') : undefined,
    especie: opciones.especie,
    riego: opciones.riego ?? leerRiego(),
    escenario: opciones.escenario ?? 'observado',
    clima_futuro: opciones.climaFuturo,
  }
  return conMemoria(`candidatas/${idParcela}/${JSON.stringify(query)}`, () =>
    peticion<CandidatasSiembra>(`/api/parcelas/${idParcela}/candidatas_siembra`, { query }),
  )
}

// ---------------------------------------------------------------- cultivos
// Catálogo público de nombres por idioma; no usa la memoria de lecturas porque se pide una vez al abrir.
export function nombresEspecies() {
  return conRespaldo('especies_nombres', () => peticion<NombresCatalogo>('/api/especies/nombres'))
}

export function especiesConSeguimiento() {
  return conMemoria('especies', () => peticion<{ especies: EspecieConSeguimiento[] }>('/api/especies/con_seguimiento'))
}

// Una estrategia de rotación que compara el servidor (services/plan_rotacion.py): 'base' es repetir el cultivo actual y
// 'rotacion' una secuencia de temporadas desde la próxima. `puntaje` (0 a 1) ordena las opciones entre sí, no predice
// rendimiento; `advertencias` van en español, tal como las escribe el servidor.
export interface EstrategiaRotacion {
  tipo: 'base' | 'rotacion'
  secuencia: string[]
  temporadas: number
  puntaje: number | null
  cumple_reglas: boolean
  advertencias: string[]
}

export interface PlanRotacion {
  parcela: number
  cultivos_previos: string[]
  estrategias: EstrategiaRotacion[]
}

export type NivelVocacion = 'dificil' | 'regular' | 'bueno' | 'muy_bueno'
export interface NotaVocacion {
  vocacion: 'cultivos' | 'frutales' | 'bosque' | 'ganado'
  nivel: NivelVocacion
  puntaje: number
  especies: string[]
  frena: string | null
  evaluadas: number
  nivel_con_riego: NivelVocacion | null
  confianza: 'aproximada' | 'falta_informacion'
  // Solo ganado
  nivel_forraje?: NivelVocacion | null
  nivel_pasto?: NivelVocacion | null
  ua_ha?: number | null
  animales?: number | null
}
export interface VocacionesPredio {
  parcela: number
  hectareas: number | null
  vocaciones: NotaVocacion[]
  faltan: string[]
}

// Para qué sirve el terreno: una nota por vocación. Responde 409 si todavía no hay clima del predio.
export function leerVocaciones(idParcela: number) {
  return conMemoria(`vocaciones/${idParcela}`, () => peticion<VocacionesPredio>(`/api/parcelas/${idParcela}/vocaciones`))
}

// Qué sembrar después de lo ya sembrado en el predio. Responde 409 si todavía no hay clima o historia suficiente.
export function planRotacion(idParcela: number) {
  return conMemoria(`rotacion/${idParcela}`, () => peticion<PlanRotacion>(`/api/parcelas/${idParcela}/rotacion/comparar`))
}

// Una especie que devuelve el buscador. `seguimiento`: tiene calendario por etapa; si no, solo se registra.
export interface EspecieBuscada {
  especie: string
  nombre_es: string | null
  nombre_en: string | null
  nombre_cientifico: string | null
  nombres_comunes: string | null
  seguimiento: boolean
}

export function buscarEspecies(consulta: string) {
  return peticion<{ especies: EspecieBuscada[] }>('/api/especies/buscar', { query: { q: consulta, limite: 12 } })
}

export function declararCultivo(
  idParcela: number,
  datos: { especie: string; variedad_local?: string | null; fecha_siembra: string },
) {
  olvidarLecturas()
  return peticion<CultivoDeclarado>(`/api/parcelas/${idParcela}/cultivos`, { method: 'POST', body: datos })
}

export function listarCultivos(idParcela: number) {
  return conMemoria(`cultivos/${idParcela}`, () => peticion<{ cultivos: Cultivo[] }>(`/api/parcelas/${idParcela}/cultivos`))
}

export function fenologiaCultivo(idCultivo: number) {
  return conMemoria(`fenologia/${idCultivo}`, () => peticion<Fenologia>(`/api/cultivos/${idCultivo}/fenologia`))
}

// El agricultor avisa que regó (se toma como un riego completo) o deshace un aviso. Ambos
// vacían la memoria: el seguimiento se vuelve a calcular con el riego.
export type TipoLabor = 'riego' | 'fertilizacion' | 'pesticida' | 'fungicida'
export const TIPOS_LABOR: readonly TipoLabor[] = ['riego', 'fertilizacion', 'pesticida', 'fungicida']

export interface Labor {
  tipo: TipoLabor
  fecha: string
}

export interface RegistroCultivo {
  cultivo: { id: number; id_parcela: number; especie: string; variedad_local: string | null; fecha_siembra: string | null }
  labores: Labor[]
}

// El registro del cultivo: lo declarado y las labores anotadas. No usa la memoria de lecturas: se pide al abrir y
// después de cada cambio.
export function registroCultivo(idCultivo: number) {
  return conRespaldo(`labores/${idCultivo}`, () => peticion<RegistroCultivo>(`/api/cultivos/${idCultivo}/labores`))
}

// Anotar o quitar una labor cambia el seguimiento (el riego mueve el balance de agua, el fungicida el riesgo de
// tizón): se olvidan las lecturas guardadas.
export function declararLabor(idCultivo: number, tipo: TipoLabor, fecha: string) {
  olvidarLecturas()
  return peticion<{ registrado: boolean }>(`/api/cultivos/${idCultivo}/labores`, { method: 'POST', body: { tipo, fecha } })
}

export function anularLabor(idCultivo: number, tipo: TipoLabor, fecha: string) {
  olvidarLecturas()
  return peticion<{ anulado: boolean }>(`/api/cultivos/${idCultivo}/labores/anular`, { method: 'POST', body: { tipo, fecha } })
}

export type FaseReporte = 'brote' | 'hojas' | 'flor' | 'fruto' | 'amarilla' | 'cosecha'
export const FASES_REPORTE: readonly FaseReporte[] = ['brote', 'hojas', 'flor', 'fruto', 'amarilla', 'cosecha']

export interface ReporteDeCampo {
  fase: FaseReporte
  fecha: string
}

// Los reportes de campo del cultivo, del más reciente al más antiguo. No usa la memoria de lecturas.
export function reportesCultivo(idCultivo: number) {
  return conRespaldo(`reportes/${idCultivo}`, () => peticion<{ reportes: ReporteDeCampo[] }>(`/api/cultivos/${idCultivo}/reportes`))
}

// `capturado` es la hora del teléfono al reportar: el reporte puede llegar horas después, desde la cola.
export function enviarReporte(idCultivo: number, reporte: ReporteDeCampo & { capturado: string }) {
  return peticion<{ registrado: boolean }>(`/api/cultivos/${idCultivo}/reportes`, { method: 'POST', body: reporte })
}

export function declararRiego(idCultivo: number, fecha: string) {
  olvidarLecturas()
  return peticion<{ registrado: boolean }>(`/api/cultivos/${idCultivo}/riegos`, { method: 'POST', body: { fecha } })
}

export function anularRiego(idCultivo: number, fecha: string) {
  olvidarLecturas()
  return peticion<{ anulado: boolean }>(`/api/cultivos/${idCultivo}/riegos/anular`, { method: 'POST', body: { fecha } })
}

// ---------------------------------------------------------------- ganado
export type EspecieGanado = 'bovino' | 'ovino'
export type AlimentacionGanado = 'pradera' | 'pradera_suplemento' | 'racion'
export const ALIMENTACIONES_GANADO: readonly AlimentacionGanado[] = ['pradera', 'pradera_suplemento', 'racion']
export type CategoriaGanado = 'seca_o_toro' | 'lactante' | 'crecimiento' | 'mantencion' | 'gestacion_tardia' | 'lactancia' | 'cordero_engorde'
export const CATEGORIAS_GANADO: Record<EspecieGanado, readonly CategoriaGanado[]> = {
  bovino: ['seca_o_toro', 'lactante', 'crecimiento'],
  ovino: ['mantencion', 'gestacion_tardia', 'lactancia', 'cordero_engorde'],
}

export interface LoteNuevo {
  nombre: string | null
  especie: EspecieGanado
  categoria: CategoriaGanado
  n_animales: number
  peso_prom_kg: number
  fecha_esquila: string | null
  alimentacion: AlimentacionGanado | null
}

export interface Lote extends LoteNuevo {
  id: number
}

// C: varias fuentes coinciden; U: una sola fuente; I: criterio de diseño, sin fuente.
export type ConfianzaRegla = 'C' | 'U' | 'I'
export type SeveridadGanado = 'info' | 'atencion' | 'alta' | 'critica'

export interface RangoGanado {
  min: number
  max: number
  regla: string
  confianza: ConfianzaRegla
  fuente: string
}

export interface AlertaGanado {
  tipo: 'calor' | 'frio' | 'post_esquila'
  severidad: SeveridadGanado
  primer_dia: string
  ultimo_dia: string
  valor: number | null
  valores?: (number | null)[]   // uno por día del tramo; no viene en lo guardado por versiones anteriores
  horizonte: string
  datos: Record<string, number | string | boolean | string[] | null>
  regla: string
  confianza: ConfianzaRegla
  fuente: string
}

// Sin clima del predio el lote llega sin estimaciones (los campos opcionales).
export interface LoteEvaluado extends Lote {
  consumo_ms_kg_dia?: RangoGanado | null
  agua_l_dia?: RangoGanado | null
  alertas?: AlertaGanado[]
  sin_parametro?: string[]
}

// Un día del clima con el que se evaluó, tal como llegó (null si falta). El viento es el medio del día.
export interface DiaClimaGanado {
  fecha: string
  horizonte: string | null
  tmin: number | null
  tmax: number | null
  lluvia: number | null
  thi_max: number | null
  viento_medio_kmh: number | null
  viento_max_kmh: number | null
}

export interface GanadoHoy {
  id_parcela: number
  hoy: string
  predio: { nombre: string | null; hectareas: number; lat: number; lon: number }
  clima?: DiaClimaGanado[]
  hay_lotes: boolean
  hay_datos: boolean
  hasta?: string
  // Edad del clima con el que se evaluó (null si no se sabe), si ya pasó de lo razonable y si por eso no se evaluó nada.
  datos_antiguedad_h?: number | null
  datos_vencidos?: boolean
  sin_evaluar?: boolean
  lotes: LoteEvaluado[]
}

// Edad del clima (horas) desde la que el teléfono tampoco muestra lo guardado, y desde la que lo marca como vencido. Son
// los mismos cortes que el servidor lee de `regla_ganado` ("frescura_datos", criterio propio, confianza I): si cambian
// allí, cambian aquí.
const GANADO_VENCIDO_H = 24
const GANADO_SIN_EVALUAR_H = 48
const HORA_MS = 3_600_000

// Lo que el clima de hoy y de los próximos días le pide a cada lote. No usa la memoria de lecturas: se pide al abrir.
// Si no hay conexión (o el servicio está caído), se muestra la última respuesta guardada con su edad corrida hasta
// ahora, para que el sello "actualizado hace X" no mienta; pasadas 48 h de clima no se muestra nada, porque una alerta
// calculada con un clima de hace dos días no sirve para decidir el manejo de hoy.
export async function ganadoHoy(idParcela: number): Promise<GanadoHoy> {
  const clave = `ganado/${idParcela}`
  try {
    const valor = await peticion<GanadoHoy>(`/api/parcelas/${idParcela}/ganado/hoy`)
    registrarFresco(clave)
    void guardarLocal(clave, valor)
    return valor
  } catch (err) {
    if (err instanceof ApiError && err.status < 500) throw err
    const guardado = await leerLocal<GanadoHoy>(clave)
    const edadClima = guardado?.valor.datos_antiguedad_h
    if (!guardado || edadClima === null || edadClima === undefined) throw err
    const horas = edadClima + (Date.now() - guardado.momento) / HORA_MS
    if (horas >= GANADO_SIN_EVALUAR_H) throw err
    registrarViejo(clave, guardado.momento)
    return { ...guardado.valor, datos_antiguedad_h: horas, datos_vencidos: horas >= GANADO_VENCIDO_H }
  }
}

export function listarLotes(idParcela: number) {
  return conRespaldo(`lotes/${idParcela}`, () => peticion<{ lotes: Lote[] }>(`/api/parcelas/${idParcela}/lotes`))
}

export function crearLote(idParcela: number, lote: LoteNuevo) {
  return peticion<Lote>(`/api/parcelas/${idParcela}/lotes`, { method: 'POST', body: lote })
}

export function editarLote(idLote: number, lote: LoteNuevo) {
  return peticion<Lote>(`/api/lotes/${idLote}`, { method: 'PUT', body: lote })
}

export function quitarLote(idLote: number) {
  return peticion<{ quitado: boolean }>(`/api/lotes/${idLote}/quitar`, { method: 'POST', body: {} })
}

// ---------------------------------------------------------------- potreros
// Una parte del predio y lo que hay en ella: un cultivo, un lote de animales o nada. `pasadas` es su verdor en cada foto
// del satélite; `mezcla` avisa que es tan chico que esa cifra incluye terreno de al lado.
export interface Potrero {
  id: number
  nombre: string | null
  hectareas: number
  perimetro: Poligono
  punto: [lon: number, lat: number]
  cultivo: Cultivo | null
  lote: Pick<Lote, 'id' | 'nombre' | 'especie' | 'n_animales'> | null
  animales_desde: string | null   // desde cuándo están los que hay
  libre_desde: string | null      // desde cuándo no hay animales, si alguna vez los hubo
  pasadas: PasadaVerdor[]
  mezcla: boolean
}

// Algo que pasó en el predio. `que` lo precisa según el tipo: la variedad, la labor, la etapa, el
// nombre del lote o lo que vio la vigilancia. En una entrada de animales, `id_origen` es el potrero del que venían.
export interface Suceso {
  tipo: 'siembra' | 'labor' | 'etapa' | 'aviso' | 'entrada' | 'salida'
  id: number
  fecha: string
  que: string | null
  zona: string | null
  id_cultivo: number | null
  especie: string | null
  id_potrero: number | null
  id_origen: number | null
}

export function historialParcela(idParcela: number) {
  return conRespaldo(`historial/${idParcela}`, () => peticion<{ sucesos: Suceso[] }>(`/api/parcelas/${idParcela}/historial`))
}

// `fecha`: cuándo entraron o salieron los animales. Sin ella, hoy.
export type UsoPotrero = { id_cultivo: number | null; id_lote: number | null; fecha?: string }

export function listarPotreros(idParcela: number) {
  return conRespaldo(`potreros/${idParcela}`, () => peticion<{ potreros: Potrero[]; fuente: string }>(`/api/parcelas/${idParcela}/potreros`))
}

export function crearPotrero(idParcela: number, datos: { perimetro: Poligono; nombre: string | null } & UsoPotrero) {
  return peticion<{ id: number }>(`/api/parcelas/${idParcela}/potreros`, { method: 'POST', body: datos })
}

export function editarPotrero(id: number, cambios: { nombre: string | null } | UsoPotrero) {
  return peticion<{ id: number }>(`/api/potreros/${id}`, { method: 'PUT', body: cambios })
}

export function quitarPotrero(id: number) {
  return peticion<{ quitado: boolean }>(`/api/potreros/${id}/quitar`, { method: 'POST', body: {} })
}

// ---------------------------------------------------------------- pastoreo rotativo y agua por cosecha
export type TipoAnimal = 'vaca' | 'vaquilla_novillo' | 'ternero' | 'oveja'
export type Rebano = Record<TipoAnimal, number> & { superficie_ha?: number; ocupacion_dias?: number }

export interface AvisoPastoreo {
  tipo: 'ocupacion_fuera_de_rango' | 'sin_pasto_utilizable' | 'potrero_bajo_minimo' | 'superficie_insuficiente' | 'dividir_rebano'
  rango?: [number, number]
  pasto_kg_ms_ha?: number
  residuo?: number
  minimo_ha?: number
  ocupacion_ajustada_dias?: number
  necesaria_ha?: number
  ua_sostenibles?: number
  ua_max?: number
  ha_max?: number
}

export interface PlanPastoreo {
  hoy: string
  ua: { ua: number; cabezas: number; por_tipo: Partial<Record<TipoAnimal, number>> }
  segmento: 'autoconsumo' | 'comercial'
  ocupacion_dias: [number, number]
  ocupacion_elegida_dias: number
  demanda_ms_kg_dia: { min: number; max: number }
  pasto_kg_ms_ha: number
  pasto_medido: boolean
  residuo_kg_ms_ha: number
  descanso_dias: number
  descanso_metodo: 'tasa' | 'defecto'
  n_potreros: number
  area_potrero_ha: { min: number; max: number } | null
  superficie_ha: number
  agua_bebida: { min_l_dia: number; max_l_dia: number; con_tmax_c: number }
  crecimiento: { tasa: number | null; metodo: 'satelite' | 'modelo_clima' | 'sin_dato'; ks_proximo: number }
  avisos: AvisoPastoreo[]
}

// Un cálculo, no se guarda: el rebaño queda en el teléfono.
export function planPastoreo(idParcela: number, rebano: Rebano) {
  return peticion<PlanPastoreo>(`/api/parcelas/${idParcela}/pastoreo`, { method: 'POST', body: rebano })
}

export interface CifrasTemporada {
  etc_mm: number
  lluvia_efectiva_mm: number
  neta_mm: number
  bruta_mm: number
  bruta_m3: number
  volumen_acumular_m3: number
  acumular_l_m2: number
  n_riegos: number
  falta_m3?: number
  dias_con_falta?: number
  aporte_necesario_m3_dia?: number
}

export interface SemanaRiego {
  semana: string
  riegos: { fecha: string; neta_mm: number; bruta_mm: number }[]
  neta_mm: number
  bruta_mm: number
}

export interface DiaSurcos {
  fecha: string
  habil: boolean
  lluvia_mm: number
  grupos: number[]
  texto_grupos: string
  regados: { grupo: number; mm: number; horas: number }[]
  saltados: number[]
  horas: number
  exceso_mm: number
  exceso_m3: number
  horas_desague: number
}
export interface Surcos {
  largo_m: number
  distancia_m: number
  caudal_surco_l_s: number
  caudal_canal_l_s: number
  n_surcos: number
  surcos_a_la_vez: number
  grupos: number
  horas_dia: number
  dias_semana: number
  avisos: { tipo: 'canal_menor_que_un_surco' | 'caudal_limitado_por_pendiente'; caudal_surco_l_s: number }[]
  semanas: { semana: string; horas: number; exceso_m3: number; dias: DiaSurcos[] }[]
  area_grupo_m2: number
  avisos_rotacion: { tipo: 'grupo_sufre'; grupo: number; fecha: string }[]
}

export type OpcionesAgua = {
  eficiencia?: number
  ua?: number
  acumula?: boolean
  caudal_canal_l_s?: number
  largo_surco_m?: number
  pendiente_pct?: number
  horas_dia?: number
  dias_semana?: number
  estanque_largo_m?: number
  estanque_ancho_m?: number
  estanque_diametro_m?: number
  estanque_profundidad_m?: number
  pozo_l_s?: number
  pozo_horas_dia?: number
}

export interface DiaAgua {
  fecha: string
  tmin: number | null
  tmax: number | null
  lluvia_mm: number | null
  codigo_tiempo: number | null
  horizonte: string
}

export interface AguaTemporada {
  dias?: DiaAgua[]
  estanque: { capacidad_m3: number } | null
  pozo: { l_s: number; horas_dia: number; m3_dia: number } | null
  eficiencia: number
  superficie_m2: number
  acumula: boolean
  surcos?: Surcos
  historico:
    | { disponible: true; anios: number; normal: CifrasTemporada; seco: CifrasTemporada; ano_parecido_al_seco: number }
    | { disponible: false; motivo: string; anios: number; minimo: number }
  calendario: { disponible: true; fin: string; semanas: SemanaRiego[] } | { disponible: false; motivo: string }
}

export function aguaTemporada(idCultivo: number, opciones: OpcionesAgua = {}) {
  return peticion<AguaTemporada>(`/api/cultivos/${idCultivo}/agua-temporada`, { query: opciones })
}

// ---------------------------------------------------------------- canal de desagüe (lluvia de 10 años)
export type AvisoDesague = { tipo: 'dividir_sectores' | 'erosiona' | 'se_embanca'; velocidad_m_s?: number; ha_max?: number }
export interface CanalDesague {
  id_parcela: number
  superficie_ha: number
  lluvia_diseno: { disponible: boolean; periodo_anos?: number; mm?: number; anios: number; minimo?: number; confianza?: 'normal' | 'baja'; anios_recomendados?: number; maximo_registrado_mm?: number; ano_maximo?: number }
  coef_escorrentia?: number
  manning_n?: number
  caudal_l_s?: number
  volumen_m3?: number
  seccion?: { fondo_m: number; altura_agua_m: number; profundidad_m: number; ancho_superior_m: number; talud: number; pendiente_pct: number; velocidad_m_s: number }
  largo_m?: number | null
  excavacion_m3?: number | null
  avisos: AvisoDesague[]
  proximos_excesos: { fecha: string; exceso_mm: number; m3: number; horas: number | null }[]
  perimetro: Poligono
  relieve: {
    fuente: 'dem' | 'productor' | 'falta'
    motivo?: 'predio_chico' | 'pocas_celdas' | 'muy_plano' | 'sin_dem' | 'perimetro_aproximado' | null
    pendiente_pct?: number
    rumbo?: string | null
    bajada?: number[]
    desnivel_m?: number
    punto_bajo?: number[]
    trazado?: { trazado: number[][]; salida: number[]; largo_m: number; pendiente_canal_pct: number }
  }
}
export type OpcionesDesague = { pendiente_pct?: number; largo_m?: number; punto_bajo_lon?: number; punto_bajo_lat?: number }

export function canalDesague(idParcela: number, opciones: OpcionesDesague = {}) {
  return peticion<CanalDesague>(`/api/parcelas/${idParcela}/desague`, { query: opciones })
}

// Terreno 3D del predio (relieve, árboles y viento por mes) para la vista "Sol, viento y sombras".
export type EscenaPredio = Escena | { disponible: false; motivo: 'sin_relieve' }

export function escenaPredio(idParcela: number) {
  return peticion<EscenaPredio>(`/api/parcelas/${idParcela}/escena-3d`)
}

export interface SistemaHidrico {
  disponible: boolean
  confiable?: boolean
  motivo?: 'predio_chico' | 'muy_plano' | 'sin_dem' | 'perimetro_aproximado' | null
  alto?: { punto: number[]; altitud_m: number }
  bajo?: { punto: number[]; altitud_m: number }
  desnivel_m?: number
  lineas?: { desde: number[]; hasta: number[]; celdas: number }[]
}

export function sistemaHidrico(idParcela: number) {
  return peticion<SistemaHidrico>(`/api/parcelas/${idParcela}/sistema-hidrico`)
}

// Lo que el productor ingresó para el agua, guardado en el servidor (antes solo en el teléfono).
export type PuntoChequeoAgua = 'plantas' | 'vertiente' | 'norias' | 'barreno' | 'sev'
export type ChequeoAgua = Partial<Record<PuntoChequeoAgua, boolean>>

export interface ConfigAgua {
  desague: OpcionesDesague
  riego: Record<string, Record<string, number | boolean | string>>
  chequeo_agua: ChequeoAgua
}

// Donde conviene buscar agua somera primero: 3 niveles por celda (HAND, relieve y verdor de fin de verano).
export type NivelAguaSomera = 'primero' | 'segundo' | 'poco'
export interface AguaSomera {
  disponible: boolean
  motivo?: 'perimetro_aproximado' | 'sin_relieve' | 'predio_chico' | null
  por_celda?: boolean
  nivel_predio?: NivelAguaSomera
  conteo?: Record<NivelAguaSomera, number>
  con_verdor_verano?: boolean
  con_hand?: boolean
  celdas_nadi?: number
  mapa?: { type: 'FeatureCollection'; features: { type: 'Feature'; geometry: { type: string; coordinates: unknown }; properties: { nivel: NivelAguaSomera; nadi: boolean; puntaje: number } }[] }
  cargando?: string[]
  ventana_verano?: [string, string] | null
  chequeo_agua?: ChequeoAgua
}

export function aguaSomera(idParcela: number) {
  return peticion<AguaSomera>(`/api/parcelas/${idParcela}/agua-somera`)
}

export function leerConfigAgua(idParcela: number) {
  return peticion<ConfigAgua>(`/api/parcelas/${idParcela}/agua-config`)
}

export function guardarConfigAgua(idParcela: number, cambios: Partial<ConfigAgua>) {
  return peticion<ConfigAgua>(`/api/parcelas/${idParcela}/agua-config`, { method: 'PUT', body: cambios })
}

// ---------------------------------------------------------------- indicadores locales
// Conocimiento de la comunidad (aves, floración de especies) y lo que anuncia, por zona.
// Informativo y sin validar: no cambia la proyección del cultivo.
export type CategoriaIndicador = 'aves' | 'floracion'
export type SignificadoIndicador =
  | 'precipitacion_alta'
  | 'precipitacion_baja'
  | 'helada'
  | 'precipitacion_temprana'
  | 'precipitacion_tardia'
export type EstadoSenal = 'confirmada' | 'en_observacion' | 'sin_reportes'

export interface IndicadorLocal {
  id: number
  categoria: CategoriaIndicador
  nombre: string
  evento: string
  significado: SignificadoIndicador
  nota: string | null
  mes_desde: number
  mes_hasta: number
  umbral_reportes: number
  vigencia_dias: number
  zona: string
  observadores: number
  ultima_observacion: string | null
  ya_reportaste: boolean
  estado: EstadoSenal
}

export interface IndicadoresPredio {
  indicadores: IndicadorLocal[]
  resumen: Partial<Record<SignificadoIndicador, string[]>>
  validado: false
}

export function indicadoresParcela(idParcela: number, fresco = false) {
  return conMemoria(
    `indicadores/${idParcela}`,
    () => peticion<IndicadoresPredio>(`/api/parcelas/${idParcela}/indicadores`),
    fresco,
  )
}

export function reportarIndicador(idIndicador: number, fechaObservada: string) {
  olvidarLecturas()
  return peticion<{ registrada: boolean }>(`/api/indicadores/${idIndicador}/observaciones`, {
    method: 'POST',
    body: { fecha_observada: fechaObservada },
  })
}

export { BASE_URL }

// ---------------------------------------------------------------- planificar infraestructura
// Cada submódulo guarda su último plan: GET lo lee (404 si no hay) y POST lo calcula y lo reemplaza.

export type Confianza = 'baja' | 'media' | 'alta'

export interface PlanGuardado<E, R> {
  entrada: E
  resultado: R
  actualizado: string
}

export interface EntradaHidrica {
  id_cultivo?: number | null
  cabezas?: Partial<Record<TipoAnimal, number>> | null
  superficie_m2?: number | null
  aporte_l_s?: number
  canal_l_s?: number | null
}

export interface EstanquePlan {
  volumen_util_m3: number
  volumen_necesario_m3: number
  falta_m3: number
  cabe: boolean
  profundidad_util_m: number
  talud: string
  espejo_lado_m: number
  fondo_lado_m: number
  borde_libre_m: number
}

export interface CombinacionHidrica {
  metodo_riego?: 'goteo' | 'aspersion' | 'surco'
  fuente_presion: 'gravedad' | 'bombeo_solar'
  eficiencia?: number
  demanda_m3?: { normal: number; seco: number }
  cobertura_ano_seco_pct: number
  estanque: EstanquePlan
  trabajo: number
  bombeo?: { disponible: boolean; motivo?: string; altura_dinamica_m?: number; energia_bomba_kwh_dia?: number; horas_sol_pico?: number; kwp?: number }
  cota_estanque_m?: number
  carga_disponible_m?: number
  verificar_en_terreno: string[]
  confianza_limitada_por: string[]
  confianza: Confianza
}

export interface PlanHidrico {
  disponible: boolean
  motivo?: string
  tipo?: 'cultivo' | 'ganado'
  ua?: number
  demanda?: { litros_dia?: number; estiaje_dias?: number; estiaje_m3?: number; anios?: number }
  bebederos?: { litros_dia: number; distancia_max_m: number; n_minimo: number }
  metodos_descartados?: { metodo: string; motivo: string }[]
  descartados?: { metodo: string; motivo: string }[]
  combinaciones?: CombinacionHidrica[]
  supuestos?: string[]
  terreno?: {
    pendiente_pct: number | null
    arcilla_pct: number | null
    arena_pct: number | null
    anegable?: { disponible: boolean; parte_predio?: number | null; evitar_estanque_y_bodega?: boolean }
    clima_extremo?: { disponible: boolean; dias_helada?: { mediana: number; maximo: number }; dias_calor?: { mediana: number; maximo: number }; proteger_helada?: boolean; proteger_calor?: boolean }
  }
  fuentes?: Record<string, string>
}

export interface EntradaEnergia {
  personas: number
  consumo_casa_kwh_mes?: number | null
  kwp_bombeo?: number | null
  conectada?: boolean
}

export interface PlanEnergia {
  disponible: boolean
  motivo?: string
  fotovoltaica?: {
    modo: 'conectada' | 'aislada'
    kwh_por_kwp_mes: number[]
    kwh_por_kwp_ano: number
    casa: { consumo_kwh_mes: number; kwp: number; generacion_kwh_mes: number[] }
    bombeo: { kwp: number; meses: number[] }
    kwp_total: number
    mes_exigente: number
    bateria_util_kwh: number | null
    area_paneles_m2: number
  }
  termica?: { disponible: boolean; litros_dia?: number; area_colector_m2?: number; acumulador_l?: number; mes_minimo_sol?: number; ahorro_electrico_kwh_ano?: number }
  fuente_radiacion?: string | null
  confianza?: Confianza
  verificar_en_terreno?: string[]
}

export interface EntradaMateriales {
  combinacion?: number
  en_cauce?: boolean | null
}

export type TramiteDga = 'aprobacion_dga' | 'declaracion_jurada_dga' | 'sin_tramite_art_294'
export interface PlanMateriales {
  disponible: boolean
  motivo?: string
  combinacion?: number
  normativa?: { tramite: TramiteDga; capacidad_m3: number; muro_m: number; en_cauce: boolean | null; cita: { norma: string; fuente: string; leida: string }; vigencia: string; verificar_en_terreno: string[] }
  estanque?: { obra: { tipo: string | null; motivo?: string; alternativa?: string }; sello: { material: string | null; espesor_m?: number; espesor_mm?: number; motivo?: string }; confianza: Confianza; verificar_en_terreno: string[] }
  tuberia?: { clase_pn: number | null; motivo?: string | null; presion_estatica_m?: number; presion_trabajo_bar?: number; material?: string; confianza: Confianza; verificar_en_terreno: string[] }
  paneles?: { disponible: boolean; motivo?: string; kwp?: number; area_m2?: number; montaje?: string; inclinacion_grados?: number; orientacion?: 'norte' | 'sur'; fundacion?: string; confianza?: Confianza; verificar_en_terreno?: string[] }
  advertencias?: string[]
}

export type TipoPuntoCamino = 'acceso' | 'casa' | 'corrales' | 'estanque' | 'potrero'
export interface PuntoCamino { nombre: string; tipo: TipoPuntoCamino; lon: number; lat: number }
export interface EntradaCaminos { puntos: PuntoCamino[]; evitar?: { motivo: 'bosque' | 'cultivo' | 'otro'; anillo: number[][] }[] }
export type TipoTramo = 'llana' | 'moderada' | 'zigzag'
export interface RutaCamino {
  desde: string
  hasta: string
  longitud_m: number
  longitud_con_zigzag_m: number
  desnivel_m: number
  geometria: { type: 'LineString'; coordinates: [number, number][] }
  tramos: { tipo: TipoTramo; largo_m: number; desde_m: number; pendiente_media_pct: number; marcas: string[] }[]
  obras: { alcantarillas: { punto: [number, number]; celdas_aguas_arriba: number }[]; cuneta_m: number; ripio_m: number; ripio_m3: number; zigzag_m: number; ladera_sombra_m: number }
  cruza: Partial<Record<'anegable' | 'arbolado' | 'cultivo' | 'agua' | 'evitar', number>>
  confianza: Confianza
  verificar_en_terreno: string[]
}
export interface PlanCaminos {
  disponible: boolean
  motivo?: 'predio_muy_chico' | 'punto_fuera_del_predio' | 'sin_ruta' | string
  punto?: string
  resolucion_m?: number
  rutas?: RutaCamino[]
  longitud_total_m?: number
  ripio_m3?: number
  alcantarillas?: number
  meses?: { disponible: boolean; meses_lluviosos?: number[]; sin_paso_sin_ripio?: number[]; textura_conocida?: boolean }
  bosque?: { cruza_arbolado_m: number; cobertura_leida: boolean; cita: { norma: string } }
  fuentes?: Record<string, string | string[] | null>
}

export interface EntradaArboles { altura_objetivo_m?: number | null; vacas?: number | null; punto_animales?: { lon: number; lat: number } | null }
export interface CortinaArboles {
  centro: [number, number]
  largo_m: number
  ancho_m: number
  altura_m: number
  azimut_eje: number
  continuidad_pct: number
  huecos: { largo_m: number; punto: [number, number] }[]
  transversal_al_viento: boolean | null
  proteccion_m: { fuerte: number; maxima: number }
}
export interface HileraArboles { desde: [number, number]; hasta: [number, number]; largo_m: number; altura_objetivo_m: number; arboles_aprox?: number }
export interface PlanArboles {
  disponible: boolean
  motivo?: string
  predio_ha?: number
  arbolado_en_predio_pct?: number
  viento?: { desde_grados: number; sector: string; frecuencia_pct: number; velocidad_media_ms?: number } | null
  cortinas?: CortinaArboles[]
  bosquetes?: { centro: [number, number]; area_ha: number; altura_m: number }[]
  proteccion?: { disponible?: boolean; fuerte_pct?: number; maxima_pct?: number; con_cortinas_nuevas?: { fuerte_pct: number; maxima_pct: number } }
  cortinas_nuevas?: { hileras: HileraArboles[]; metros_totales?: number; separacion_m?: number; altura_objetivo_m?: number; motivo?: string }
  alturas_sugeridas?: { opciones: { altura_m: number; hileras: number; metros_totales: number; abrigo_fuerte_pct: number; realista: boolean }[]; recomendada_m: number; una_hilera_alcanza: boolean }
  altura_objetivo?: { metros: number; origen: 'indicada' | 'sugerida' | 'por_defecto' }
  sombra_ganado?: {
    disponible: boolean
    motivo?: string
    area_sombra_m2?: number
    vacas_cubiertas?: { min: number; max: number }
    vacas?: number
    necesario_m2?: { min: number; max: number }
    deficit_m2?: { min: number; max: number }
    cubre?: boolean
    hilera_sugerida?: HileraArboles
  }
  confianza?: Confianza
  verificar_en_terreno?: string[]
  limites?: string[]
  fuentes?: Record<string, string | null>
}

export type SubmoduloInfra = 'hidrica' | 'energia' | 'materiales' | 'caminos' | 'arboles'
type EntradaDe = { hidrica: EntradaHidrica; energia: EntradaEnergia; materiales: EntradaMateriales; caminos: EntradaCaminos; arboles: EntradaArboles }
type PlanDe = { hidrica: PlanHidrico; energia: PlanEnergia; materiales: PlanMateriales; caminos: PlanCaminos; arboles: PlanArboles }

// null si el predio todavía no tiene ese plan.
export function leerPlanInfra<S extends SubmoduloInfra>(idParcela: number, submodulo: S): Promise<PlanGuardado<EntradaDe[S], PlanDe[S]> | null> {
  return peticion<PlanGuardado<EntradaDe[S], PlanDe[S]>>(`/api/parcelas/${idParcela}/infraestructura/${submodulo}`).catch((err) => {
    if (err instanceof ApiError && err.status === 404) return null
    throw err
  })
}

export function calcularPlanInfra<S extends SubmoduloInfra>(idParcela: number, submodulo: S, entrada: EntradaDe[S]) {
  return peticion<PlanDe[S]>(`/api/parcelas/${idParcela}/infraestructura/${submodulo}`, { method: 'POST', body: entrada })
}

// Agua subterránea: GET/POST /api/parcelas/{id}/infraestructura/agua-subterranea. El POST no lleva cuerpo.
export type NivelSomero = 'primero' | 'segundo' | 'poco'
export interface PozoDga { nombre: string; tipo?: string | null; vigente: boolean; cuenca?: string | null; altitud_m?: number | null; distancia_km: number; punto: [number, number]; actualizada?: string | null }
export interface SectorDga { acuifero?: string | null; sector?: string | null; estado?: string | null; restringido: boolean; resolucion?: string | null; fecha_resolucion?: string | null }
export interface PlanAguaSubterranea {
  disponible: boolean
  motivo?: string | null
  reutilizado?: boolean
  nivel_predio?: NivelSomero
  por_celda?: boolean
  conteo?: Record<NivelSomero, number>
  celdas_nadi?: number
  avisos?: string[]
  mapa?: { type: 'FeatureCollection'; features: { type: 'Feature'; geometry: Poligono; properties: { nivel: NivelSomero; nadi?: boolean; puntaje?: number; dif_termica_c: number | null; fria: boolean | null } }[] }
  termico?: { disponible: boolean; motivo?: string | null; rango_c?: number | null; escenas: { fecha: string; plataforma: string; validos_pct: number }[]; celdas_frias: number; coinciden_con_primero: number; frias_en_poco_probable: number }
  pozos_dga?: { disponible: boolean; radio_km: number; pozos: PozoDga[]; mas_cercano_km: number | null }
  sector_hidrogeologico?: { disponible: boolean; sectores: SectorDga[]; restringido: boolean }
  confianza?: Confianza
  ventana_verano?: unknown
  fuentes?: Record<string, string | null>
}

export function leerAguaSubterranea(idParcela: number): Promise<{ resultado: PlanAguaSubterranea; actualizado: string } | null> {
  return peticion<{ resultado: PlanAguaSubterranea; actualizado: string }>(`/api/parcelas/${idParcela}/infraestructura/agua-subterranea`).catch((err) => {
    if (err instanceof ApiError && err.status === 404) return null
    throw err
  })
}

export function calcularAguaSubterranea(idParcela: number) {
  return peticion<PlanAguaSubterranea>(`/api/parcelas/${idParcela}/infraestructura/agua-subterranea`, { method: 'POST' })
}

// Vigilancia del entorno: la revisión corre en segundo plano (POST revisar responde 202) y se lee con GET.
export type TipoCambio = 'tala' | 'tranque' | 'movimiento_tierra' | 'anegamiento' | 'fuego'
export type ZonaVigilada = 'cuenca_aguas_arriba' | 'anillo_500m' | 'franja_viento' | 'fuego_2km'
export interface AvisoEntorno {
  id: number
  tipo: TipoCambio
  zona: ZonaVigilada
  confianza: Confianza
  texto: string
  ha?: number | null
  centro?: [number, number] | null
  contorno?: GeoJSON.MultiPolygon | null
  distancia_m?: number | null
  indicadores?: { ndvi_antes?: number | null; ndvi_despues?: number | null; vv_antes_db?: number | null; vv_despues_db?: number | null; focos?: number; frp_max_mw?: number | null }
  verificar_en_terreno?: string[]
  primera_vez: string
  ultima_vez: string
  visto: boolean
}
export interface RevisionEntorno {
  id: number
  origen: string
  terminada: string | null
  fecha: string
  n_avisos: number
  zonas: { cuenca: { area_km2: number; truncada_por: 'distancia' | 'area' | null; tope_km: number; tope_km2: number } | null; anillo_m: number; franja_viento_m: number; viento: { desde_grados: number; sector: string; frecuencia_pct: number } | null; fuego_km: number; area_minima_ha: number; resolucion_m: number; geometrias?: Partial<Record<'cuenca_aguas_arriba' | 'anillo_500m' | 'franja_viento', GeoJSON.MultiPolygon | null>> }
  cobertura: { optico: number; radar: number }
  ventanas: { antes: [string, string]; despues: [string, string] }
  sensores_usados: string[]
  sin_cobertura_suficiente: string[]
  fuentes: Record<string, string | string[] | null>
  confianza: Confianza
  limites: string[]
}
export interface Vigilancia {
  estado: { id: number; estado: 'en_curso' | 'completa' | 'error'; origen: string; iniciada: string; terminada: string | null; error: string | null } | null
  ultima_completa: RevisionEntorno | null
  avisos: AvisoEntorno[]
}

export function leerVigilancia(idParcela: number) {
  return peticion<Vigilancia>(`/api/parcelas/${idParcela}/infraestructura/vigilancia`)
}

export function revisarEntorno(idParcela: number) {
  return peticion<{ estado: string; id_revision: number }>(`/api/parcelas/${idParcela}/infraestructura/vigilancia/revisar`, { method: 'POST' })
}

export function marcarAvisoVisto(idParcela: number, idAviso: number) {
  return peticion<{ visto: boolean }>(`/api/parcelas/${idParcela}/infraestructura/vigilancia/avisos/${idAviso}/visto`, { method: 'POST' })
}
