// Geometría para dibujar en el mapa lo que devuelven caminos y árboles. Distancias en metros con la aproximación local
// de los servicios (111.320 m por grado de longitud en el ecuador, 110.540 por grado de latitud).
type LonLat = [number, number]

const M_LAT = 110_540
const mLon = (lat: number) => 111_320 * Math.cos((lat * Math.PI) / 180)

function distancia(a: LonLat, b: LonLat): number {
  return Math.hypot((b[0] - a[0]) * mLon((a[1] + b[1]) / 2), (b[1] - a[1]) * M_LAT)
}

// Corta una línea [lon, lat] en tramos consecutivos de los largos dados (en metros) y devuelve cada uno como [lat, lon]
// para Leaflet. Si los largos no suman lo mismo que la línea (redondeos), se reparten en proporción.
export function cortarLinea(linea: LonLat[], largos: number[]): [number, number][][] {
  if (linea.length < 2 || !largos.length) return [linea.map(([lon, lat]) => [lat, lon])]
  const acum = [0]
  for (let i = 1; i < linea.length; i++) acum.push(acum[i - 1] + distancia(linea[i - 1], linea[i]))
  const total = acum[acum.length - 1]
  const suma = largos.reduce((a, b) => a + b, 0) || 1
  const cortes: number[] = []
  let corrido = 0
  for (const l of largos) {
    corrido += l
    cortes.push((corrido / suma) * total)
  }
  const punto = (d: number): LonLat => {
    const i = Math.max(1, acum.findIndex((a) => a >= d))
    const [a, b] = [linea[i - 1], linea[i]]
    const f = acum[i] === acum[i - 1] ? 0 : (d - acum[i - 1]) / (acum[i] - acum[i - 1])
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
  }
  const salida: [number, number][][] = []
  let desde = 0
  for (const hasta of cortes) {
    const tramo: LonLat[] = [punto(desde), ...linea.filter((_, i) => acum[i] > desde && acum[i] < hasta), punto(hasta)]
    salida.push(tramo.map(([lon, lat]) => [lat, lon]))
    desde = hasta
  }
  return salida
}

// Segmento de `largo` metros centrado en `centro`, a lo largo del azimut dado (0 = norte, horario), como [lat, lon].
export function segmento(centro: LonLat, azimut: number, largo: number): [number, number][] {
  const a = (azimut * Math.PI) / 180
  const dLon = ((Math.sin(a) * largo) / 2) / mLon(centro[1])
  const dLat = ((Math.cos(a) * largo) / 2) / M_LAT
  return [[centro[1] - dLat, centro[0] - dLon], [centro[1] + dLat, centro[0] + dLon]]
}

// Rumbo del viento en el idioma: los servicios usan O (oeste); en inglés es W.
export function sectorViento(sector: string, idioma: 'es' | 'en'): string {
  return idioma === 'en' ? sector.replace(/O/g, 'W') : sector
}
