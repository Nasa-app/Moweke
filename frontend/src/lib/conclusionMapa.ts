import type { CapaMapa, CercaniaCauce, MapaPredio } from './api'
import { numero } from './formato'
import { aCien } from './verdor'
import { tr } from '../i18n/dictionary'

// Lo que dice cada capa del predio entero, en una frase, con la cifra que la sostiene. El verdor dice dónde mirar, no que
// algo ande mal: poco verdor también es un potrero recién sembrado.
export function concluir(capa: CapaMapa, mapa: Pick<MapaPredio, 'resumen' | 'pasadas' | 'fecha_comun'>, cauce?: CercaniaCauce | null): { titulo: string; cifra: string; pie?: string } | null {
  const { minimo, maximo, mediana } = mapa.resumen!
  if (capa === 'ndvi') {
    // Un mapa guardado en el teléfono por una versión anterior no trae `pasadas`: se muestra su cifra sin inventar la parte.
    const pasada = mapa.pasadas?.find((p) => p.fecha === mapa.fecha_comun)
    if (!pasada) return { titulo: tr(mapa.fecha_comun ? 'verdor_general' : 'verdor_por_partes'), cifra: numero(aCien(mediana)) }
    const pct = Math.round(pasada.parte_poco_verdor * 100)
    return { titulo: pct === 0 ? tr('verdor_todo') : pct === 100 ? tr('verdor_nada') : tr('verdor_poco', { n: pct }), cifra: numero(aCien(pasada.media)) }
  }
  if (capa === 'altitud') return { titulo: tr('altura_conclusion', { min: numero(minimo), max: numero(maximo) }), cifra: `${numero(Math.round(maximo) - Math.round(minimo))} m`, pie: tr('altura_pie') }
  if (capa === 'pendiente') return { titulo: tr('pendiente_conclusion', { min: numero(minimo), max: numero(maximo) }), cifra: `${numero(mediana)} %`, pie: tr('pendiente_pie') }
  return { titulo: tr(`cauce_conclusion_${cauce?.clase ?? 'sin'}`), cifra: `${numero(minimo, 1)} m`, pie: tr('cauce_pie') }
}
