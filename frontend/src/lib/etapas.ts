// Plan por etapas: qué hacer primero en una parcela y en qué época. Función pura: recibe lo que ya calculó el servidor
// (vocaciones y planes de obras) y lo que la persona marcó como hecho, y devuelve 5 etapas en orden.
//
// El orden sale de dos reglas, no de un costo (la app no calcula precios):
//  - dependencia: los materiales y el permiso piden el estanque; el camino va al estanque y a los potreros; los paneles
//    se dimensionan con la bomba del riego;
//  - época: el estanque se llena con la lluvia de invierno y debe estar antes de la primavera; el camino se hace con el
//    suelo seco; los árboles se plantan en invierno y tardan años en abrigar. Las épocas son del hemisferio sur.
import type { NotaVocacion } from './api'

export type ObraEtapa = 'vocacion' | 'subterranea' | 'vigilancia' | 'hidrica' | 'materiales' | 'caminos' | 'arboles' | 'producir' | 'energia'
// visto: dato para conocer ya calculado. hecha: la persona la marcó. por_hacer: hay plan. sin_plan: falta calcularlo.
// requiere: depende de otra obra que todavía no tiene plan.
export type EstadoItem = 'visto' | 'hecha' | 'por_hacer' | 'sin_plan' | 'requiere'
export type EstadoEtapa = 'hecha' | 'ahora' | 'despues'

export interface ItemEtapa { obra: ObraEtapa; estado: EstadoItem; cifra: string | null; destino: string; marcable: boolean }
export interface Etapa { numero: number; clave: string; estado: EstadoEtapa; items: ItemEtapa[] }

export interface DatosEtapas {
  vocaciones: NotaVocacion[] | null
  // Para cada obra: undefined si todavía no llega la respuesta, null si no hay plan, la cifra (o '') si lo hay.
  planes: Partial<Record<'subterranea' | 'vigilancia' | 'hidrica' | 'materiales' | 'caminos' | 'arboles' | 'energia', string | null>>
  hechas: ObraEtapa[]
}

const DESTINO: Record<ObraEtapa, string> = {
  vocacion: '/campo',
  subterranea: '/terreno/infra/subterranea',
  vigilancia: '/terreno/infra/vigilancia',
  hidrica: '/terreno/infra/agua',
  materiales: '/terreno/infra/materiales',
  caminos: '/terreno/infra/caminos',
  arboles: '/terreno/infra/arboles',
  producir: '/especies',
  energia: '/terreno/infra/energia',
}

const ORDEN: { clave: string; obras: ObraEtapa[] }[] = [
  { clave: 'conocer', obras: ['vocacion', 'subterranea', 'vigilancia'] },
  { clave: 'agua', obras: ['hidrica', 'materiales'] },
  { clave: 'entrar', obras: ['caminos'] },
  { clave: 'proteger', obras: ['arboles'] },
  { clave: 'producir', obras: ['producir', 'energia'] },
]

const PARA_CONOCER: ObraEtapa[] = ['vocacion', 'subterranea', 'vigilancia']

export function mejorVocacion(vocaciones: NotaVocacion[] | null): NotaVocacion | null {
  if (!vocaciones?.length) return null
  return [...vocaciones].sort((a, b) => b.puntaje - a.puntaje)[0]
}

function item(obra: ObraEtapa, d: DatosEtapas): ItemEtapa {
  const marcada = d.hechas.includes(obra)
  if (obra === 'vocacion') {
    const voc = mejorVocacion(d.vocaciones)
    return { obra, estado: voc ? 'visto' : 'sin_plan', cifra: voc ? voc.vocacion : null, destino: DESTINO.vocacion, marcable: false }
  }
  if (obra === 'producir') {
    const voc = mejorVocacion(d.vocaciones)
    const destino = voc?.vocacion === 'ganado' ? '/ganado' : DESTINO.producir
    return { obra, estado: marcada ? 'hecha' : 'por_hacer', cifra: voc ? voc.vocacion : null, destino, marcable: true }
  }
  const plan = d.planes[obra]
  const conocer = PARA_CONOCER.includes(obra)
  let estado: EstadoItem
  if (conocer) estado = plan === undefined || plan === null ? 'sin_plan' : 'visto'
  else if (marcada) estado = 'hecha'
  else if (plan !== undefined && plan !== null) estado = 'por_hacer'
  else if (obra === 'materiales' && (d.planes.hidrica === null || d.planes.hidrica === undefined)) estado = 'requiere'
  else estado = 'sin_plan'
  return { obra, estado, cifra: plan || null, destino: DESTINO[obra], marcable: !conocer && estado !== 'requiere' }
}

const LISTO: EstadoItem[] = ['visto', 'hecha']

// La primera etapa con algo pendiente es "ahora"; las anteriores completas, "hecha"; el resto, "después".
// Conocer el terreno basta con la vocación: el agua bajo tierra y la vigilancia ayudan pero no frenan el plan.
export function armarEtapas(d: DatosEtapas): Etapa[] {
  let ahoraAsignada = false
  return ORDEN.map(({ clave, obras }, i) => {
    const items = obras.map((o) => item(o, d))
    const completa = clave === 'conocer' ? items[0].estado === 'visto' : items.every((x) => LISTO.includes(x.estado))
    let estado: EstadoEtapa
    if (completa && !ahoraAsignada) estado = 'hecha'
    else if (!ahoraAsignada) {
      estado = 'ahora'
      ahoraAsignada = true
    } else estado = completa ? 'hecha' : 'despues'
    return { numero: i + 1, clave, estado, items }
  })
}

export function etapaActual(etapas: Etapa[]): Etapa | null {
  return etapas.find((e) => e.estado === 'ahora') ?? null
}
