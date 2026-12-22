import { describe, expect, it } from 'vitest'
import { concluir } from './conclusionMapa'

const resumen = { minimo: 0.2, maximo: 0.9, mediana: 0.71 }

describe('conclusión del mapa', () => {
  it('dice qué parte tiene poco verdor en la fecha que se mira', () => {
    const c = concluir('ndvi', { resumen, fecha_comun: '2026-12-03', pasadas: [{ fecha: '2026-12-03', media: 0.7, parte_poco_verdor: 0.2 }] })
    expect(c?.titulo).toContain('20')
    expect(c?.cifra).toBe('70')
  })
  it('un mapa guardado por una versión anterior, sin pasadas, no rompe la pantalla ni culpa a las nubes', () => {
    const c = concluir('ndvi', { resumen, fecha_comun: '2026-12-03' })
    expect(c?.titulo).toBe('Verdor de tu campo')
    expect(c?.cifra).toBe('71')
  })
})
