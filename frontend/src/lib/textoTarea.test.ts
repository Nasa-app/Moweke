import { describe, expect, it } from 'vitest'
import type { Tarea } from './tareas'
import { cuandoEs, textoTarea } from './textoTarea'

const HOY = '2026-12-22'

describe('cuandoEs', () => {
  it('dice hasta cuándo dura lo que ya empezó y cuándo parte lo que viene', () => {
    expect(cuandoEs(HOY, HOY, HOY)).toBe('hoy')
    expect(cuandoEs(HOY, '2026-12-23', HOY)).toBe('hasta mañana')
    expect(cuandoEs(HOY, '2026-12-25', HOY)).toBe('hasta el 25 dic')
    expect(cuandoEs('2026-12-23', '2026-12-23', HOY)).toBe('mañana')
    expect(cuandoEs('2026-12-24', '2026-12-25', HOY)).toBe('el jueves 24')
  })
})

describe('textoTarea', () => {
  const dano = (efecto: string, valor: number) =>
    ({ tipo: 'dano', clave: 'x', desde: HOY, hasta: HOY, urgente: true, anotacion: null, idCultivo: 1, especie: 'papa', peligro: 'helada', efecto, valor, fase: 'f' }) as Tarea

  it('la pérdida llena el anillo; un atraso viene en días y no lleva cifra', () => {
    expect(textoTarea(dano('parcial', 0.25), HOY).cifra).toMatchObject({ valor: '25%', fraccion: 0.25 })
    expect(textoTarea(dano('atraso', 6), HOY).cifra).toBeNull()
  })
})
