import type { PasadaVerdor, Potrero } from './api'
import { colorEnEscala, coloresDeTokens, COLORES_NDVI, DOMINIO_NDVI } from './escalas'
import { diasEntre, nombreEspecie } from './formato'
import { aCien } from './verdor'
import { tr } from '../i18n/dictionary'

export const nombreLote = (l: { nombre: string | null; especie: string }) =>
  l.nombre ?? tr('ganado_lote_sin_nombre', { especie: tr(`ganado_especie_${l.especie}`).toLowerCase() })

// Cómo se llama un potrero: el nombre que le puso la persona; si no, lo que hay en él; si no, su número en la lista.
export function nombrePotrero(p: Potrero, todos: Potrero[]): string {
  if (p.nombre) return p.nombre
  if (p.cultivo) return nombreEspecie(p.cultivo.especie)
  if (p.lote) return nombreLote(p.lote)
  return tr('potrero_numero', { n: todos.findIndex((o) => o.id === p.id) + 1 })
}

// Cómo distinguir un potrero de los animales que hay en él: sin nombre propio, por su número.
export const nombreDelLugar = (p: Potrero, todos: Potrero[]) => nombrePotrero({ ...p, lote: null }, todos)

// Hace cuánto están los animales o hace cuánto descansa. null si hay un cultivo o no se sabe.
export function ocupacion(p: Potrero, hoy: string): string | null {
  const desde = p.lote ? p.animales_desde : p.cultivo ? null : p.libre_desde
  if (!desde) return null
  const n = Math.max(0, diasEntre(desde, hoy))
  return tr(`potrero_${p.lote ? 'ocupado' : 'descansa'}_${n === 0 ? 'hoy' : n === 1 ? 'uno' : 'dias'}`, { n })
}

// El verdor de un potrero en una fecha y cuánto cambió desde la pasada anterior que se muestra, de 0 a 100. null si las
// nubes lo taparon ese día.
export function verdorEn(pasadas: PasadaVerdor[], fecha: string | undefined, anterior?: string): { valor: number; cambio: number | null; color: string } | null {
  const actual = pasadas.find((p) => p.fecha === fecha)
  if (!actual) return null
  const antes = pasadas.find((p) => p.fecha === anterior)
  return {
    valor: aCien(actual.media),
    cambio: antes ? aCien(actual.media) - aCien(antes.media) : null,
    color: colorEnEscala(coloresDeTokens(COLORES_NDVI), DOMINIO_NDVI, actual.media),
  }
}

// Menos que esto entre dos fotos puede ser la luz o la bruma, no el pasto.
export const CAMBIO_MIN = 5

export function tendencia(cambio: number | null): 'sube' | 'baja' | 'igual' | null {
  if (cambio === null) return null
  return cambio >= CAMBIO_MIN ? 'sube' : cambio <= -CAMBIO_MIN ? 'baja' : 'igual'
}

// Las pasadas que vio al menos un potrero, sin repetir y en orden: las fechas que ofrece el mapa.
export function pasadasDeTodos(potreros: Potrero[]): PasadaVerdor[] {
  const porFecha = new Map(potreros.flatMap((p) => p.pasadas).map((p) => [p.fecha, p]))
  return [...porFecha.values()].sort((a, b) => a.fecha.localeCompare(b.fecha))
}
