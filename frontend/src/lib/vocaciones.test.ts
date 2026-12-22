import { describe, expect, it } from 'vitest'
import type { NivelVocacion, NotaVocacion } from './api'
import { mejoresUsos } from './vocaciones'

const nota = (vocacion: NotaVocacion['vocacion'], nivel: NivelVocacion) => ({ vocacion, nivel }) as NotaVocacion

describe('mejoresUsos', () => {
  it('junta los usos que empatan en el mejor nivel', () => {
    expect(mejoresUsos([nota('cultivos', 'bueno'), nota('frutales', 'dificil'), nota('ganado', 'bueno')])).toEqual({ nivel: 'bueno', usos: ['cultivos', 'ganado'] })
  })

  it('sin notas no concluye nada', () => {
    expect(mejoresUsos([])).toBeNull()
  })
})
