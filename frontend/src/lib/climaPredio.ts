import type { DatosSitio } from './api'
import { tr } from '../i18n/dictionary'

export interface ExtremoMes {
  valor: number
  mes: number
}

function extremo(serie: number[] | null, elegir: (...valores: number[]) => number): ExtremoMes | null {
  if (!serie || serie.length === 0) return null
  const valor = elegir(...serie)
  return { valor, mes: serie.indexOf(valor) }
}

// Los meses que importan del año del predio: el más frío, el más cálido, la noche más fría, el más lluvioso y el más seco.
export function resumenClima(sitio: DatosSitio) {
  return {
    masFrio: extremo(sitio.temperatura_media_mensual, Math.min),
    masCalido: extremo(sitio.temperatura_media_mensual, Math.max),
    helada: extremo(sitio.temperatura_minima_mas_baja_mensual, Math.min),
    mesHumedo: extremo(sitio.lluvia_mensual_mm, Math.max),
    mesSeco: extremo(sitio.lluvia_mensual_mm, Math.min),
  }
}

// De dónde sale el clima del predio: CR2MET dentro de Chile; fuera, NASA POWER (corregido con Daymet donde alcanza).
const FUENTE_CLIMA = { cr2met: 'CR2MET', power: 'NASA POWER', power_daymet: 'NASA POWER · Daymet' } as const

export function fuenteClima(sitio: DatosSitio): string {
  return FUENTE_CLIMA[sitio.fuente_clima ?? 'cr2met']
}

export function periodoClima(sitio: DatosSitio): string {
  return tr('terreno_periodo', { desde: sitio.periodo_clima[0].slice(0, 4), hasta: sitio.periodo_clima[1].slice(0, 4) })
}
