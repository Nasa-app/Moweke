import type { AvisoPastoreo, Poligono, Rebano, TipoAnimal } from './api'
import { numero } from './formato'
import { leer } from '../state/storage'

export const TIPOS_ANIMAL: TipoAnimal[] = ['vaca', 'vaquilla_novillo', 'ternero', 'oveja']
export const claveRebano = (idParcela: number) => `rebano_${idParcela}`
export const leerRebano = (idParcela: number): Rebano => leer(claveRebano(idParcela), { vaca: 0, vaquilla_novillo: 0, ternero: 0, oveja: 0 })

export function textoAvisoPastoreo(a: AvisoPastoreo, t: (c: string, v?: Record<string, string | number>) => string): string {
  const v: Record<string, string | number> =
    a.tipo === 'ocupacion_fuera_de_rango' ? { a: a.rango?.[0] ?? 0, b: a.rango?.[1] ?? 0 }
      : a.tipo === 'potrero_bajo_minimo' ? { ha: numero(a.minimo_ha, 1) }
        : a.tipo === 'superficie_insuficiente' ? { ha: numero(a.necesaria_ha, 1), ua: numero(a.ua_sostenibles, 1) }
          : a.tipo === 'sobra_pasto' ? { ha: numero(a.necesaria_ha, 1) }
            : a.tipo === 'dividir_rebano' ? { ua: a.ua_max ?? 0, ha: a.ha_max ?? 0 } : {}
  return t(`pastoreo_aviso_${a.tipo}`, v)
}

const idPoste = (c: number[]) => `${c[0]},${c[1]}`

// Los postes que comparten dos potreros o más: los únicos que se mueven, porque cambian el reparto entre vecinos.
export function postesCompartidos(potreros: Poligono[]): { id: string; lon: number; lat: number }[] {
  const veces = new Map<string, { c: number[]; de: Set<number> }>()
  potreros.forEach((p, i) => p.coordinates.flat().forEach((c) => {
    const v = veces.get(idPoste(c)) ?? { c, de: new Set<number>() }
    v.de.add(i)
    veces.set(idPoste(c), v)
  }))
  return [...veces.entries()].filter(([, v]) => v.de.size > 1).map(([id, v]) => ({ id, lon: v.c[0], lat: v.c[1] }))
}

// Mueve un poste en todos los potreros que lo usan. Los anillos siguen cerrados: el primer y el último punto son el mismo.
export function moverPoste(potreros: Poligono[], id: string, lon: number, lat: number): Poligono[] {
  const nuevo = [Number(lon.toFixed(7)), Number(lat.toFixed(7))]
  return potreros.map((p) => ({ ...p, coordinates: p.coordinates.map((a) => a.map((c) => (idPoste(c) === id ? nuevo : c))) }))
}
