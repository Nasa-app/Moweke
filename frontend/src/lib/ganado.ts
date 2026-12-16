import type { TonoChip } from '../components/Chip'
import type { DiaClimaGanado, SeveridadGanado } from './api'

// De menor a mayor: sirve para ordenar y para elegir la alerta más fuerte.
export const ORDEN_SEVERIDAD: Record<SeveridadGanado, number> = { info: 0, atencion: 1, alta: 2, critica: 3 }

export const TONO_SEVERIDAD: Record<SeveridadGanado, TonoChip> = { info: 'neutro', atencion: 'precaucion', alta: 'riesgo', critica: 'riesgo' }

// Cómo se ve el día en la escena del campo: cielo y clima dibujados. Los cortes son solo para el dibujo (no una regla
// de manejo): lluvia desde 2 mm, calor desde 28 °C de máxima, frío hasta 10 °C de máxima.
export type AnimoDelDia = 'lluvia' | 'frio' | 'calor' | 'templado'

export function animoDelDia(dia: Pick<DiaClimaGanado, 'tmax' | 'lluvia'> | undefined): AnimoDelDia {
  if (!dia) return 'templado'
  if ((dia.lluvia ?? 0) >= 2) return 'lluvia'
  if (dia.tmax !== null && dia.tmax >= 28) return 'calor'
  if (dia.tmax !== null && dia.tmax <= 10) return 'frio'
  return 'templado'
}

// El día de hoy dentro del clima que se leyó (o el primero que haya).
export function diaDeHoy(clima: DiaClimaGanado[] | undefined, hoy: string): DiaClimaGanado | undefined {
  return clima?.find((d) => d.fecha === hoy) ?? clima?.[0]
}

// La edad del clima como texto: la clave del diccionario y su número. Sin edad conocida no se afirma nada.
export function edadDelClima(horas: number | null | undefined): { clave: string; n?: number } {
  if (horas == null) return { clave: 'ganado_clima_desconocido' }
  if (horas < 1) return { clave: 'ganado_clima_reciente' }
  if (horas < 48) return { clave: 'ganado_clima_horas', n: Math.round(horas) }
  return { clave: 'ganado_clima_dias', n: Math.round(horas / 24) }
}

// Cuánto vale un bloque de una pila: el paso redondo más chico con el que la cantidad cabe en `maximo` bloques.
const PASOS = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000]

export function pasoDeEscala(valor: number, maximo = 8): number {
  return PASOS.find((p) => valor / p <= maximo) ?? PASOS[PASOS.length - 1]
}
