import type { PasadaVerdor } from './api'
import { diasEntre } from './formato'

export const FECHAS_EN_LA_SERIE = 4
const DIAS_ENTRE_FECHAS = 14   // más juntas, dos fotos dicen casi lo mismo

// El NDVI se muestra de 0 a 100: "73" se compara de un vistazo, "0,73" no.
export const aCien = (ndvi: number) => Math.round(ndvi * 100)

// Las fechas que muestra la serie: siempre la primera y la última pasada, y las demás repartidas entre ambas. De la más
// antigua a la más reciente.
export function pasadasDeLaSerie(pasadas: PasadaVerdor[], tope = FECHAS_EN_LA_SERIE): PasadaVerdor[] {
  if (pasadas.length < 2) return pasadas
  const ultima = pasadas[pasadas.length - 1]
  const dias = (p: PasadaVerdor) => diasEntre(p.fecha, ultima.fecha)
  const paso = Math.max(DIAS_ENTRE_FECHAS, dias(pasadas[0]) / (tope - 1))
  const elegidas = [ultima]
  for (let i = pasadas.length - 2; i >= 0 && elegidas.length < tope; i--) {
    const esPrimera = i === 0
    const falta = dias(pasadas[i]) - dias(elegidas[0])
    // Se toma la pasada que cumple el paso; si la siguiente se aleja más de él, esta es la mejor que hay.
    if (falta >= paso * 0.85 || (esPrimera && falta >= DIAS_ENTRE_FECHAS)) elegidas.unshift(pasadas[i])
  }
  return elegidas
}
