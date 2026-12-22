import { describe, expect, it } from 'vitest'
import { aCien, pasadasDeLaSerie } from './verdor'

const p = (fecha: string) => ({ fecha, media: 0.5, parte_poco_verdor: 0 })
const cada5 = (n: number) => Array.from({ length: n }, (_, i) => p(new Date(Date.UTC(2026, 8, 1 + i * 5)).toISOString().slice(0, 10)))

describe('serie de verdor', () => {
  it('reparte cuatro fechas y siempre termina en la última', () => {
    const todas = cada5(22)
    const serie = pasadasDeLaSerie(todas)
    expect(serie).toHaveLength(4)
    expect(serie[3]).toBe(todas[21])
    expect([...serie].sort((a, b) => a.fecha.localeCompare(b.fecha))).toEqual(serie)
  })
  it('no muestra dos fotos casi del mismo día', () => {
    expect(pasadasDeLaSerie([p('2026-11-28'), p('2026-12-03')])).toEqual([p('2026-12-03')])
    expect(pasadasDeLaSerie([p('2026-10-04'), p('2026-11-13'), p('2026-12-03')])).toHaveLength(3)
  })
  it('sin pasadas o con una sola, devuelve lo que hay', () => {
    expect(pasadasDeLaSerie([])).toEqual([])
    expect(pasadasDeLaSerie([p('2026-12-03')])).toHaveLength(1)
  })
  it('lleva el verdor a una escala de 0 a 100', () => expect(aCien(0.734)).toBe(73))
})
