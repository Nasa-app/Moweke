import { describe, expect, it } from 'vitest'
import type { LoteEvaluado, Potrero, Suceso } from './api'
import { armarHistorial, especieRepetida, fechaConAnio, type Fuentes } from './historial'

const HOY = '2026-12-22'
const suceso = (cambios: Partial<Suceso>): Suceso => ({ tipo: 'labor', id: 1, fecha: '2026-11-20', que: 'riego', zona: null, id_cultivo: 4, especie: 'papa', id_potrero: null, id_origen: null, ...cambios })
const base: Fuentes = { hoy: HOY, sucesos: [], potreros: [], hechas: {}, lotes: [], contadas: [] }
const pasada = (fecha: string, media: number) => ({ fecha, media, parte_poco_verdor: 0 })
const potrero: Potrero = {
  id: 9, nombre: 'El bajo', hectareas: 1, perimetro: { type: 'Polygon', coordinates: [] }, punto: [0, 0], cultivo: null,
  lote: { id: 2, nombre: 'Vaquillas', especie: 'bovino', n_animales: 20 }, mezcla: false, animales_desde: null, libre_desde: null,
  pasadas: [pasada('2026-10-04', 0.56), pasada('2026-11-13', 0.33), pasada('2026-12-03', 0.35)],
}

describe('armarHistorial', () => {
  it('junta todo en una lista, de lo más reciente a lo más antiguo', () => {
    const lista = armarHistorial({
      ...base,
      sucesos: [suceso({}), suceso({ tipo: 'aviso', id: 3, fecha: '2026-11-01', que: 'tala', zona: 'anillo_500m', id_cultivo: null, especie: null }), suceso({ tipo: 'siembra', fecha: '2026-10-01', que: null })],
      potreros: [potrero],
    })
    expect(lista.map((e) => e.titulo)).toEqual(['Regaste tu papa', 'El bajo: el verdor bajó a 33', 'Posible tala', 'Sembraste papa'])
    expect(lista.map((e) => e.grupo)).toEqual(['papa', 'potrero-9', null, 'papa'])
  })

  it('un cambio de verdor de menos de 5 puntos no se cuenta', () => {
    expect(armarHistorial({ ...base, potreros: [potrero] }).map((e) => e.fecha)).toEqual(['2026-11-13'])
  })

  it('lo marcado en el teléfono aparece, salvo lo que ya está en el registro del cultivo', () => {
    const lotes = [{ id: 2, nombre: 'Vaquillas', especie: 'bovino' }] as LoteEvaluado[]
    const hechas = { 'ganado-2-post_esquila-2026-12-21': HOY, 'dano-4-helada-2026-12-20': '2026-12-20', 'dano-4-tizon-2026-12-20': '2026-12-20', 'desague-1-2026-12-19': '2026-12-19' }
    const lista = armarHistorial({ ...base, sucesos: [suceso({ tipo: 'siembra', fecha: '2026-10-01', que: null })], potreros: [{ ...potrero, pasadas: [] }], lotes, hechas })
    expect(lista.map((e) => [e.titulo, e.grupo])).toEqual([
      ['Vaquillas: los atendiste', 'potrero-9'], ['Cuidaste tu papa', 'papa'], ['Abriste las salidas de agua', null], ['Sembraste papa', 'papa'],
    ])
  })

  it('un traslado dice de dónde vienen y se ve en los dos potreros', () => {
    const potreros = [{ ...potrero, pasadas: [] }, { ...potrero, id: 5, nombre: null, lote: null, pasadas: [] }]
    const traslado = suceso({ tipo: 'entrada', que: 'Vaquillas', especie: 'bovino', id_cultivo: null, id_potrero: 9, id_origen: 5 })
    const [e] = armarHistorial({ ...base, sucesos: [traslado], potreros })
    expect([e.titulo, e.grupo, e.origen]).toEqual(['Vaquillas: entraron a El bajo', 'potrero-9', 'potrero-5'])
    expect(e.detalle).toMatch(/desde Potrero 2$/)
  })

  it('lo contado de memoria no repite una siembra anotada', () => {
    const contadas = [{ anio: 2026, especie: 'Papa' }, { anio: 2025, especie: 'Papa' }]
    const lista = armarHistorial({ ...base, sucesos: [suceso({ tipo: 'siembra', fecha: '2026-10-01', que: null })], contadas })
    expect(lista.map((e) => e.fecha)).toEqual(['2026-10-01', '2025'])
  })
})

describe('especieRepetida', () => {
  const siembra = (fecha: string, especie = 'papa') => suceso({ tipo: 'siembra', fecha, especie, que: null })
  it('avisa con la misma especie en dos de los últimos tres años', () => {
    expect(especieRepetida({ ...base, sucesos: [siembra('2026-10-01')], contadas: [{ anio: 2025, especie: 'Papa' }] })).toEqual({ especie: 'Papa', anios: 2 })
  })
  it('dos siembras del mismo año o una muy antigua no cuentan', () => {
    expect(especieRepetida({ ...base, sucesos: [siembra('2026-10-01'), siembra('2026-08-01'), siembra('2023-10-01')] })).toBeNull()
  })
})

it('la fecha lleva el año solo si no es el actual', () => {
  expect(fechaConAnio('2026-11-20', HOY)).not.toContain('2026')
  expect(fechaConAnio('2025-11-20', HOY)).toContain('2025')
})
