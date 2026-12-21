import { describe, expect, it } from 'vitest'
import type { AlertaClima, EventoDano } from './api'
import { momentoEvento, peligrosVigentes } from './alertas'

const HOY = '2026-12-21'
const evento = (peligro: string, primer_dia: string, ultimo_dia: string, horizonte: string) =>
  ({ peligro, primer_dia, ultimo_dia, horizonte }) as unknown as EventoDano
const clima = (tipo: string, ultimo_dia: string) => ({ tipo, primer_dia: ultimo_dia, ultimo_dia }) as unknown as AlertaClima

describe('momentoEvento', () => {
  it('lo observado sigue en curso hasta su último día, incluido', () => {
    expect(momentoEvento(evento('sequia', '2026-11-27', '2027-02-11', 'observado'), HOY)).toBe('en_curso')
    expect(momentoEvento(evento('sequia', '2026-11-27', HOY, 'observado'), HOY)).toBe('en_curso')
    expect(momentoEvento(evento('sequia', '2026-10-29', '2026-12-20', 'observado'), HOY)).toBe('observado')
  })
  it('el pronóstico y lo estimado no cambian', () => {
    expect(momentoEvento(evento('helada', HOY, HOY, 'pronostico'), HOY)).toBe('pronostico')
    expect(momentoEvento(evento('calor', '2027-01-03', '2027-02-07', 'estimado'), HOY)).toBe('estimado')
  })
})

describe('peligrosVigentes', () => {
  it('cuenta lo que está en curso y no lo terminado ni lo estimado', () => {
    const eventos = [
      evento('sequia', '2026-10-29', '2026-11-26', 'observado'),
      evento('sequia', '2026-11-27', '2027-02-11', 'observado'),
      evento('calor', '2027-01-03', '2027-02-07', 'estimado'),
    ]
    expect(peligrosVigentes(eventos, [], HOY)).toEqual(['sequia'])
  })
  it('suma los cambios fuertes de clima sin repetir el peligro', () => {
    const eventos = [evento('helada', HOY, HOY, 'pronostico')]
    expect(peligrosVigentes(eventos, [clima('helada', HOY), clima('lluvia_fuerte', '2026-12-23')], HOY)).toEqual(['helada', 'lluvia_fuerte'])
  })
})
