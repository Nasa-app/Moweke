import { describe, expect, it } from 'vitest'
import { faltaConfigurar } from './configuracion'

const nada = { cultivos: 0, lotes: 0, potreros: 0, aguaLista: false, sueloRespondidas: 0 }

describe('faltaConfigurar', () => {
  it('con el campo vacío no pide nada', () => {
    expect(faltaConfigurar(nada)).toEqual([])
  })

  it('pide solo lo que sirve con lo que hay', () => {
    expect(faltaConfigurar({ ...nada, lotes: 1 })).toEqual(['potreros'])
    expect(faltaConfigurar({ ...nada, cultivos: 2 })).toEqual(['agua', 'suelo'])
  })

  it('no repite lo que ya está', () => {
    expect(faltaConfigurar({ cultivos: 1, lotes: 1, potreros: 2, aguaLista: true, sueloRespondidas: 1 })).toEqual([])
  })
})
