import { describe, expect, it } from 'vitest'
import type { Potrero } from './api'
import { nombrePotrero, pasadasDeTodos, tendencia } from './potreros'

const pasada = (fecha: string, media = 0.5) => ({ fecha, media, parte_poco_verdor: 0 })
const potrero = (cambios: Partial<Potrero>): Potrero => ({
  id: 1, nombre: null, hectareas: 1, perimetro: { type: 'Polygon', coordinates: [] }, punto: [0, 0], cultivo: null, lote: null, pasadas: [], mezcla: false, ...cambios,
})

describe('nombrePotrero', () => {
  it('usa el nombre propio, lo que hay o el número', () => {
    const cultivo = { id: 4, especie: 'papa', variedad_local: null, fecha_siembra: '2026-10-01' }
    const todos = [potrero({ id: 7, nombre: 'El bajo', cultivo }), potrero({ id: 9, cultivo }), potrero({ id: 12 })]
    expect(todos.map((p) => nombrePotrero(p, todos))).toEqual(['El bajo', 'Papa', 'Potrero 3'])
  })
  it('un lote sin nombre se llama por su especie', () => {
    const p = potrero({ lote: { id: 1, nombre: null, especie: 'ovino', n_animales: 20 } })
    expect(nombrePotrero(p, [p])).toMatch(/^Lote de ovinos/)
  })
})

describe('verdor', () => {
  it('un cambio chico no se llama subida ni bajada', () => {
    expect([12, 5, 4, -4, -5].map(tendencia)).toEqual(['sube', 'sube', 'igual', 'igual', 'baja'])
    expect(tendencia(null)).toBeNull()
  })
  it('junta las fechas de todos sin repetirlas', () => {
    const potreros = [potrero({ pasadas: [pasada('2026-10-04'), pasada('2026-12-03')] }), potrero({ pasadas: [pasada('2026-11-13'), pasada('2026-12-03')] })]
    expect(pasadasDeTodos(potreros).map((p) => p.fecha)).toEqual(['2026-10-04', '2026-11-13', '2026-12-03'])
  })
})
