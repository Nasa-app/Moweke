import type { SeveridadGanado } from './api'

// De menor a mayor: sirve para ordenar y para elegir la alerta más fuerte.
export const ORDEN_SEVERIDAD: Record<SeveridadGanado, number> = { info: 0, atencion: 1, alta: 2, critica: 3 }
