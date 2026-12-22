import { describe, expect, it } from 'vitest'
import { seccionDe } from './rutas'

describe('seccionDe', () => {
  it('marca la pestaña de cada pantalla', () => {
    expect(seccionDe('/hoy')).toBe('hoy')
    expect(seccionDe('/alertas')).toBe('hoy')
    expect(seccionDe('/cultivo')).toBe('cultivos')
    expect(seccionDe('/especies/analisis')).toBe('cultivos')
    expect(seccionDe('/reportar/observacion')).toBe('cultivos')
    expect(seccionDe('/ganado')).toBe('animales')
    expect(seccionDe('/terreno/parcelas')).toBe('campo')
    expect(seccionDe('/terreno/infra/agua')).toBe('campo')
    expect(seccionDe('/planificar/rotacion')).toBe('campo')
    expect(seccionDe('/configurar')).toBeNull()
    expect(seccionDe('/fuentes')).toBeNull()
    expect(seccionDe('/sesion')).toBeNull()
  })
})
