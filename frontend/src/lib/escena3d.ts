// Cálculos de la vista "Sol, viento y sombras": la posición del sol, la sombra sobre el predio y la zona que abrigan los
// árboles del viento. Funciones puras sobre la escena que entrega /api/parcelas/{id}/escena-3d (services/escena_3d.py):
// metros locales, x hacia el este, y hacia el norte, grillas fila por fila desde el sur.

export interface Grilla {
  nx: number
  ny: number
  x0: number
  y0: number
}
export interface Relieve extends Grilla {
  paso_m: number
  base_msnm: number
  alturas: number[]
}
export interface Arboles extends Grilla {
  celda_m: number
  alturas: number[]
}
export interface VientoMes {
  desde_grados: number
  sector: string
  frecuencia_pct: number
  velocidad_media_ms: number
  dias: number
}
export interface Paneles {
  disponible: boolean
  motivo?: string
  kwp?: number
  area_paneles_m2?: number
  centro?: [number, number]
  lado_m?: number
  mirando_a?: 'norte' | 'sur'
  inclinacion_grados?: number
  sol_pct?: number
  cabe_entero?: boolean
  kwh_ano?: number
  kwp_origen: 'plan_de_energia' | 'por_defecto'
}
export interface SitioMolino {
  punto: [number, number]
  torre_m: number
  sobre_el_entorno_m: number
  viento_rotor_ms: number
}
export interface Molinos {
  disponible: boolean
  motivo?: 'sin_viento' | 'sin_sitio_despejado'
  sitios?: SitioMolino[]
  viento_10m_ms?: number
  veredicto?: 'poco_viento' | 'justo' | 'bueno'
}
// Mapa de energía (services/energia_predio.py): % del sol directo del año que llega a cada celda, paneles y molinos.
export interface Energia {
  disponible: boolean
  sol: Grilla & { celda_m: number; pct: number[]; pct_medio_predio: number | null }
  paneles: Paneles
  molinos: Molinos
}
export interface Escena {
  disponible: true
  origen: { lon: number; lat: number }
  relieve: Relieve
  arboles: Arboles | null
  perimetro: [number, number][]
  viento_mensual: (VientoMes | null)[] | null
  limites: string[]
  energia?: Energia
}

// Sistema hídrico del predio (services/sistema_hidrico.py: D8 sobre GLO-30) en metros locales de la escena.
export interface HidricoLonLat {
  disponible: boolean
  confiable?: boolean
  motivo?: string | null
  alto?: { punto: number[]; altitud_m: number }
  bajo?: { punto: number[]; altitud_m: number }
  desnivel_m?: number
  lineas?: { desde: number[]; hasta: number[]; celdas: number }[]
}
export interface AguaLocal {
  confiable: boolean
  motivo: string | null
  alto: { x: number; y: number; altitud_m: number } | null
  bajo: { x: number; y: number; altitud_m: number } | null
  desnivel_m: number | null
  lineas: { desde: [number, number]; hasta: [number, number]; celdas: number }[]
}

// (lon, lat) a metros locales (este, norte) desde el origen de la escena: la misma cuenta de services/escena_3d.a_local.
export function aLocal(lon: number, lat: number, origen: { lon: number; lat: number }): [number, number] {
  return [(lon - origen.lon) * 111_320 * Math.cos(origen.lat * RAD), (lat - origen.lat) * 110_540]
}

// Metros locales a [lat, lon] (el orden de Leaflet).
export function aLatLon(x: number, y: number, origen: { lon: number; lat: number }): [number, number] {
  return [origen.lat + y / 110_540, origen.lon + x / (111_320 * Math.cos(origen.lat * RAD))]
}

// Caja de una grilla en lon/lat, para ponerla como imagen sobre el mapa.
export function cajaGrilla(g: Grilla & { celda_m: number }, origen: { lon: number; lat: number }) {
  const [sur, oeste] = aLatLon(g.x0, g.y0, origen)
  const [norte, este] = aLatLon(g.x0 + g.nx * g.celda_m, g.y0 + g.ny * g.celda_m, origen)
  return { sur, oeste, norte, este }
}

// Imagen (data URL) de una grilla: un píxel por celda, con el color que dé `color` (null = transparente). Fila 0 es el sur.
export function imagenGrilla(g: Grilla, color: (k: number) => [number, number, number, number] | null): string {
  const c = document.createElement('canvas')
  c.width = g.nx
  c.height = g.ny
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(g.nx, g.ny)
  for (let j = 0; j < g.ny; j++)
    for (let i = 0; i < g.nx; i++) {
      const v = color(j * g.nx + i)
      if (!v) continue
      img.data.set(v, ((g.ny - 1 - j) * g.nx + i) * 4)
    }
  ctx.putImageData(img, 0, 0)
  return c.toDataURL('image/png')
}

// Flechas de viento sobre el predio: una grilla de n x n puntos dentro del perímetro, cada flecha hacia donde VA el viento
// (desde + 180°), más larga cuanto más fuerte. Devuelve trazos en metros locales: [cuerpo, punta] por flecha.
export function flechasViento(anillo: [number, number][], desdeGrados: number, velocidadMs: number, n = 6): [number, number][][] {
  const xs = anillo.map((p) => p[0])
  const ys = anillo.map((p) => p[1])
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const paso = Math.max(x1 - x0, y1 - y0) / n
  const largo = paso * Math.min(0.85, 0.35 + velocidadMs * 0.08)
  const hacia = ((desdeGrados + 180) % 360) * RAD
  const ux = Math.sin(hacia)
  const uy = Math.cos(hacia)
  const salida: [number, number][][] = []
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const cx = x0 + (i + 0.5) * ((x1 - x0) / n)
      const cy = y0 + (j + 0.5) * ((y1 - y0) / n)
      if (!dentroDelPoligono(cx, cy, anillo)) continue
      const ini: [number, number] = [cx - (ux * largo) / 2, cy - (uy * largo) / 2]
      const fin: [number, number] = [cx + (ux * largo) / 2, cy + (uy * largo) / 2]
      const ala = (giro: number): [number, number] => {
        const a = hacia + Math.PI + giro
        return [fin[0] + Math.sin(a) * largo * 0.3, fin[1] + Math.cos(a) * largo * 0.3]
      }
      salida.push([ini, fin], [ala(0.45), fin, ala(-0.45)])
    }
  return salida
}

// Rumbo desde el centro del predio hasta el borde de la escena, en metros locales (para el sol y su salida y puesta).
export function rayo(centro: [number, number], azimut: number, largo: number): [number, number][] {
  return [centro, [centro[0] + Math.sin(azimut * RAD) * largo, centro[1] + Math.cos(azimut * RAD) * largo]]
}

export function aguaLocal(h: HidricoLonLat | null, origen: { lon: number; lat: number }): AguaLocal | null {
  if (!h?.disponible) return null
  const punto = (p?: { punto: number[]; altitud_m: number }) => {
    if (!p) return null
    const [x, y] = aLocal(p.punto[0], p.punto[1], origen)
    return { x, y, altitud_m: p.altitud_m }
  }
  return {
    confiable: h.confiable !== false,
    motivo: h.motivo ?? null,
    alto: punto(h.alto),
    bajo: punto(h.bajo),
    desnivel_m: h.desnivel_m ?? null,
    lineas: (h.lineas ?? []).map((l) => ({ desde: aLocal(l.desde[0], l.desde[1], origen), hasta: aLocal(l.hasta[0], l.hasta[1], origen), celdas: l.celdas })),
  }
}

// Grosor de una línea de agua (m): crece con la raíz de las celdas que drenan por ella, como un cauce.
export function grosorAgua(celdas: number, umbral: number): number {
  return Math.min(6, 1.2 + 1.1 * Math.sqrt(Math.max(0, celdas / Math.max(1, umbral) - 1)))
}

// % de sol del mapa de energía en (x, y), o null fuera del mapa.
export function solEn(e: Energia, x: number, y: number): number | null {
  const s = e.sol
  const i = Math.floor((x - s.x0) / s.celda_m)
  const j = Math.floor((y - s.y0) / s.celda_m)
  if (i < 0 || j < 0 || i >= s.nx || j >= s.ny) return null
  return s.pct[j * s.nx + i]
}

// Color del mapa de energía: morado (sombra) a amarillo (pleno sol). 60 % o menos es el morado entero.
// Los colores salen de --mapa-sol-anio-1/2/3 (tokens.css); el valor por defecto es el mismo, para la vista 3D y las pruebas.
type Rgb = readonly [number, number, number]
const COLORES_SOL: readonly [Rgb, Rgb, Rgb] = [[75, 63, 114], [201, 154, 78], [247, 208, 70]]
export function colorSol(pct: number, colores: readonly [Rgb, Rgb, Rgb] = COLORES_SOL): [number, number, number] {
  const paradas: [number, Rgb][] = [[60, colores[0]], [85, colores[1]], [100, colores[2]]]
  if (pct <= paradas[0][0]) return [...paradas[0][1]]
  for (let n = 1; n < paradas.length; n++) {
    const [p1, c1] = paradas[n]
    const [p0, c0] = paradas[n - 1]
    if (pct <= p1) {
      const t = (pct - p0) / (p1 - p0)
      return [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t]
    }
  }
  return [...paradas[paradas.length - 1][1]]
}

export const ALTURA_ARBOL_MIN_M = 3
export const PROTECCION_FUERTE = 10 // veces la altura del árbol, a sotavento
export const PROTECCION_MAXIMA = 15
const RAD = Math.PI / 180

export function diaDelAnio(mes: number, dia: number): number {
  return Math.round((Date.UTC(2025, mes - 1, dia) - Date.UTC(2025, 0, 1)) / 86_400_000) + 1
}

export function fechaDelDia(n: number): { mes: number; dia: number } {
  const f = new Date(Date.UTC(2025, 0, n))
  return { mes: f.getUTCMonth() + 1, dia: f.getUTCDate() }
}

// Azimut (grados desde el norte, en sentido horario) y elevación del sol. Fórmulas de la NOAA (Spencer), las mismas de
// services/infra_arboles.posicion_solar: error de décimas de grado.
export function posicionSolar(lat: number, lon: number, mes: number, dia: number, horaLocal: number, utcOffset: number) {
  const n = diaDelAnio(mes, dia)
  const g = ((2 * Math.PI) / 365) * (n - 1 + (horaLocal - 12) / 24)
  const ecuacion = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g))
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
    - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g)
  const solar = horaLocal * 60 + ecuacion + 4 * lon - 60 * utcOffset
  const ha = (solar / 4 - 180) * RAD
  const la = lat * RAD
  const cosCenit = Math.sin(la) * Math.sin(decl) + Math.cos(la) * Math.cos(decl) * Math.cos(ha)
  const elevacion = 90 - Math.acos(Math.max(-1, Math.min(1, cosCenit))) / RAD
  const azimut = (Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(la) - Math.tan(decl) * Math.cos(la)) / RAD + 180 + 360) % 360
  return { azimut, elevacion }
}

// Diferencia con UTC (horas) en la zona horaria, el día dado a mediodía: Chile cambia de hora en abril y septiembre.
export function offsetUtc(anio: number, mes: number, dia: number, zona = 'America/Santiago'): number {
  const instante = new Date(Date.UTC(anio, mes - 1, dia, 16))
  const partes = new Intl.DateTimeFormat('en-US', { timeZone: zona, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
    .formatToParts(instante)
  const v = (t: string) => Number(partes.find((p) => p.type === t)?.value)
  const local = Date.UTC(v('year'), v('month') - 1, v('day'), v('hour'), v('minute'))
  return Math.round((local - instante.getTime()) / 900_000) / 4
}

// Hora local de salida y de puesta del sol (centro del disco en el horizonte), o null si no sale o no se pone.
export function salidaYPuesta(lat: number, lon: number, mes: number, dia: number, utcOffset: number) {
  let salida: number | null = null
  let puesta: number | null = null
  let antes = posicionSolar(lat, lon, mes, dia, 0, utcOffset).elevacion
  for (let m = 2; m <= 24 * 60; m += 2) {
    const h = m / 60
    const e = posicionSolar(lat, lon, mes, dia, h, utcOffset).elevacion
    if (antes < 0 && e >= 0 && salida === null) salida = h - (2 / 60) * (e / (e - antes))
    if (antes >= 0 && e < 0) puesta = h - (2 / 60) * (e / (e - antes))
    antes = e
  }
  return { salida, puesta }
}

// Vector unitario hacia un azimut y elevación: [este, arriba, norte].
export function haciaElSol(azimut: number, elevacion: number): [number, number, number] {
  const a = azimut * RAD
  const e = elevacion * RAD
  return [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)]
}

const SECTORES_16 = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO']

// Nombre del punto cardinal en palabras (8 rumbos), para quien no lee "NNO".
export function rumboEnPalabras(grados: number): string {
  const ocho = ['norte', 'noreste', 'este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste']
  return ocho[Math.floor((((grados % 360) + 360 + 22.5) % 360) / 45)]
}

export function sector16(grados: number): string {
  return SECTORES_16[Math.floor((((grados % 360) + 360 + 11.25) % 360) / 22.5)]
}

// Altura del suelo (m sobre la base de la escena) en (x, y), interpolada.
export function alturaSuelo(r: Relieve, x: number, y: number): number {
  const fx = Math.max(0, Math.min(r.nx - 1.0001, (x - r.x0) / r.paso_m))
  const fy = Math.max(0, Math.min(r.ny - 1.0001, (y - r.y0) / r.paso_m))
  const i = Math.floor(fx)
  const j = Math.floor(fy)
  const tx = fx - i
  const ty = fy - j
  const a = r.alturas
  const k = j * r.nx + i
  return a[k] * (1 - tx) * (1 - ty) + a[k + 1] * tx * (1 - ty) + a[k + r.nx] * (1 - tx) * ty + a[k + r.nx + 1] * tx * ty
}

export function dentroDelPoligono(x: number, y: number, anillo: [number, number][]): boolean {
  let dentro = false
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i]
    const [xj, yj] = anillo[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dentro = !dentro
  }
  return dentro
}

// Celdas de la grilla de árboles que caen dentro del predio.
export function mascaraPredio(g: Arboles, anillo: [number, number][]): Uint8Array {
  const m = new Uint8Array(g.nx * g.ny)
  for (let j = 0; j < g.ny; j++)
    for (let i = 0; i < g.nx; i++) m[j * g.nx + i] = dentroDelPoligono(g.x0 + (i + 0.5) * g.celda_m, g.y0 + (j + 0.5) * g.celda_m, anillo) ? 1 : 0
  return m
}

// Zona abrigada del viento: a sotavento de un árbol, a menos de 10 alturas (2 = fuerte) o de 15 (1 = algo de abrigo).
// La misma regla geométrica de services/infra_arboles.abrigo; no mide la porosidad de la cortina.
export function abrigo(g: Arboles, vientoDesde: number): Uint8Array {
  const { nx, ny, celda_m: c, alturas: h } = g
  const salida = new Uint8Array(nx * ny)
  let hmax = 0
  for (const v of h) if (v >= ALTURA_ARBOL_MIN_M && v > hmax) hmax = v
  if (hmax === 0) return salida
  const di = Math.sin(vientoDesde * RAD) // hacia donde viene el viento: ahí está el árbol que abriga
  const dj = Math.cos(vientoDesde * RAD)
  const pasos = Math.ceil((PROTECCION_MAXIMA * hmax) / c)
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      let nivel = 0
      for (let d = 1; d <= pasos && nivel < 2; d++) {
        const ii = Math.round(i + di * d)
        const jj = Math.round(j + dj * d)
        if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) break
        const alt = h[jj * nx + ii]
        if (alt < ALTURA_ARBOL_MIN_M) continue
        const dist = d * c
        if (dist <= PROTECCION_FUERTE * alt) nivel = 2
        else if (dist <= PROTECCION_MAXIMA * alt) nivel = Math.max(nivel, 1)
      }
      salida[j * nx + i] = nivel
    }
  return salida
}

// Celdas a la sombra (1) con el sol en (azimut, elevación): el rayo hacia el sol topa con un cerro o un árbol. Cuenta el
// relieve y los árboles; el suelo bajo una copa también es sombra. Con el sol bajo el horizonte, todo es sombra.
export function sombra(r: Relieve, g: Arboles, azimut: number, elevacion: number): Uint8Array {
  const { nx, ny, celda_m: c, alturas: h } = g
  const salida = new Uint8Array(nx * ny)
  if (elevacion <= 0.5) return salida.fill(1)
  const suelo = new Float32Array(nx * ny)
  let techo = 0
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i
      suelo[k] = alturaSuelo(r, g.x0 + (i + 0.5) * c, g.y0 + (j + 0.5) * c)
      techo = Math.max(techo, suelo[k] + h[k])
    }
  const tan = Math.tan(elevacion * RAD)
  const di = Math.sin(azimut * RAD)
  const dj = Math.cos(azimut * RAD)
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i
      if (h[k] >= ALTURA_ARBOL_MIN_M) {
        salida[k] = 1
        continue
      }
      const z0 = suelo[k]
      for (let d = 1; ; d++) {
        const rayo = z0 + d * c * tan
        if (rayo > techo) break
        const ii = Math.round(i + di * d)
        const jj = Math.round(j + dj * d)
        if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) break
        const kk = jj * nx + ii
        if (suelo[kk] + h[kk] > rayo) {
          salida[k] = 1
          break
        }
      }
    }
  return salida
}

// Porcentaje del predio marcado en una máscara (sombra o abrigo).
export function porcentaje(mascara: Uint8Array, predio: Uint8Array, minimo = 1): number {
  let total = 0
  let marcadas = 0
  for (let k = 0; k < predio.length; k++)
    if (predio[k]) {
      total++
      if (mascara[k] >= minimo) marcadas++
    }
  return total ? Math.round((100 * marcadas) / total) : 0
}

export function horaTexto(h: number): string {
  const total = Math.round(h * 60)
  return `${Math.floor(total / 60) % 24}:${String(total % 60).padStart(2, '0')}`
}
