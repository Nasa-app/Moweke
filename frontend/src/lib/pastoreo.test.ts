import { describe, expect, it } from 'vitest'
import type { Poligono } from './api'
import { moverPoste, postesCompartidos } from './pastoreo'

const cuadro = (x: number): Poligono => ({ type: 'Polygon', coordinates: [[[x, 0], [x + 1, 0], [x + 1, 1], [x, 1], [x, 0]]] })

describe('postes de los potreros', () => {
  it('solo se mueven los que comparten dos potreros', () => {
    expect(postesCompartidos([cuadro(0), cuadro(1)]).map((p) => p.id).sort()).toEqual(['1,0', '1,1'])
  })

  it('mover un poste cambia a los dos vecinos y deja los anillos cerrados', () => {
    const [a, b] = moverPoste([cuadro(0), cuadro(1)], '1,0', 1.2, 0)
    expect(a.coordinates[0][1]).toEqual([1.2, 0])
    expect(b.coordinates[0][0]).toEqual([1.2, 0])
    expect(b.coordinates[0].at(-1)).toEqual([1.2, 0])
  })
})
