import type { TonoChip } from '../components/Chip'
import type { CapaMapa, MapaPredio } from './api'
import { aIso, diasEntre } from './formato'
import { tr } from '../i18n/dictionary'

// Qué capas del mapa son una foto fechada y cuáles no cambian con el tiempo. Debe coincidir con `dinamica` de CAPAS_MAPA
// en services/repositorio_clima.py.
export const CAPAS_FIJAS: ReadonlySet<CapaMapa> = new Set<CapaMapa>(['altitud', 'pendiente', 'hand'])

// Cortes de antigüedad de una imagen de satélite, en días. Criterio de diseño, sin fuente: el verdor de un cultivo cambia
// en una o dos semanas, y pasado un mes ya no describe el predio de hoy.
export const DIAS_IMAGEN_RECIENTE = 10
export const DIAS_IMAGEN_VIEJA = 30

export type EstadoImagen = 'reciente' | 'media' | 'vieja'

export function estadoDeImagen(dias: number): EstadoImagen {
  if (dias <= DIAS_IMAGEN_RECIENTE) return 'reciente'
  return dias <= DIAS_IMAGEN_VIEJA ? 'media' : 'vieja'
}

// El tono del chip de cada estado: verde, ámbar y rojo.
export const TONO_IMAGEN: Record<EstadoImagen, TonoChip> = { reciente: 'favorable', media: 'precaucion', vieja: 'riesgo' }

export function haceDias(n: number): string {
  return n <= 0 ? tr('inicio_hace_hoy') : n === 1 ? tr('inicio_hace_ayer') : tr('inicio_hace_n', { n })
}

// La fecha de la imagen del mapa. Si todas las celdas comparten pasada es esa; si no, la de la celda más antigua, porque
// el aviso de antigüedad no debe verse mejor de lo que es.
export function fechaDelMapa(mapa: Pick<MapaPredio, 'fecha_comun' | 'features'>): string | null {
  if (mapa.fecha_comun) return mapa.fecha_comun
  let masVieja: string | null = null
  for (const celda of mapa.features) {
    const fecha = celda.properties.fecha
    if (fecha && (masVieja === null || fecha < masVieja)) masVieja = fecha
  }
  return masVieja
}

export function diasDesdeFecha(iso: string, hoy: Date = new Date()): number {
  return diasEntre(iso, aIso(hoy))
}
