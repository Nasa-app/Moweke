import type { SeveridadGanado } from './api'

// De menor a mayor: sirve para ordenar y para elegir la alerta más fuerte.
export const ORDEN_SEVERIDAD: Record<SeveridadGanado, number> = { info: 0, atencion: 1, alta: 2, critica: 3 }

// La edad del clima como texto: la clave del diccionario y su número. Sin edad conocida no se afirma nada.
export function edadDelClima(horas: number | null | undefined): { clave: string; n?: number } {
  if (horas == null) return { clave: 'ganado_clima_desconocido' }
  if (horas < 1) return { clave: 'ganado_clima_reciente' }
  if (horas < 48) return { clave: 'ganado_clima_horas', n: Math.round(horas) }
  return { clave: 'ganado_clima_dias', n: Math.round(horas / 24) }
}
