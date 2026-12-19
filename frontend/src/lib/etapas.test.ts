import { describe, expect, it } from 'vitest'
import { armarEtapas, etapaActual, type DatosEtapas } from './etapas'
import type { NotaVocacion } from './api'

const voc = (vocacion: NotaVocacion['vocacion'], puntaje: number): NotaVocacion => ({ vocacion, nivel: 'bueno', puntaje, especies: [], frena: null, evaluadas: 1, nivel_con_riego: null, confianza: 'aproximada' })
const base: DatosEtapas = { vocaciones: [voc('cultivos', 0.5), voc('ganado', 0.8)], planes: { hidrica: null, materiales: null, caminos: null, arboles: null, energia: null }, hechas: [] }

describe('plan por etapas', () => {
  it('sin vocación, la etapa actual es conocer el terreno', () => {
    expect(etapaActual(armarEtapas({ ...base, vocaciones: null }))?.clave).toBe('conocer')
  })

  it('con la vocación vista, la etapa actual es guardar agua; materiales espera el estanque', () => {
    const etapas = armarEtapas(base)
    expect(etapas[0].estado).toBe('hecha')
    expect(etapaActual(etapas)?.clave).toBe('agua')
    expect(etapas[1].items.find((i) => i.obra === 'materiales')?.estado).toBe('requiere')
  })

  it('con el agua marcada como hecha, sigue entrar al campo', () => {
    const etapas = armarEtapas({ ...base, planes: { ...base.planes, hidrica: '600 m³', materiales: '' }, hechas: ['hidrica', 'materiales'] })
    expect(etapas[1].estado).toBe('hecha')
    expect(etapaActual(etapas)?.clave).toBe('entrar')
  })

  it('producir lleva al ganado cuando es la mejor vocación', () => {
    const producir = armarEtapas(base)[4].items.find((i) => i.obra === 'producir')
    expect(producir?.destino).toBe('/ganado')
    expect(producir?.cifra).toBe('ganado')
  })

  it('una obra con plan queda por hacer y lleva su cifra', () => {
    const agua = armarEtapas({ ...base, planes: { ...base.planes, hidrica: '600 m³' } })[1].items[0]
    expect(agua).toMatchObject({ estado: 'por_hacer', cifra: '600 m³', marcable: true })
  })
})
