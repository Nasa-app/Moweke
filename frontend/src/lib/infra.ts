import type { CombinacionHidrica } from './api'

// Nombre de cada opción del estanque: el método de riego; si dos comparten método, se agrega cómo llega la presión.
export function nombresOpcionesRiego(combos: CombinacionHidrica[], t: (clave: string) => string): string[] {
  return combos.map((c) => {
    const f = t(`infra_fuente_${c.fuente_presion}`)
    if (!c.metodo_riego) return f.charAt(0).toUpperCase() + f.slice(1)
    const m = t(`infra_metodo_${c.metodo_riego}`)
    return combos.filter((o) => o.metodo_riego === c.metodo_riego).length > 1 ? `${m}, ${f}` : m
  })
}
