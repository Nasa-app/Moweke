import { describe, expect, it } from 'vitest'
import { seccionDe } from './rutas'

describe('seccionDe', () => {
  it('marca la pestaña de cada pantalla', () => {
    expect(seccionDe('/hoy')).toBe('hoy')
    expect(seccionDe('/alertas')).toBe('hoy')
    expect(seccionDe('/cultivo')).toBe('campo')
    expect(seccionDe('/terreno/parcelas')).toBe('campo')
    expect(seccionDe('/terreno/agua')).toBe('planificar')
    expect(seccionDe('/terreno/sol-viento')).toBe('planificar')
    expect(seccionDe('/ganado')).toBe('campo')
    expect(seccionDe('/planificar/rotacion')).toBe('planificar')
    expect(seccionDe('/terreno/infra/agua')).toBe('planificar')
    expect(seccionDe('/perfil')).toBe('ayuda')
    expect(seccionDe('/fuentes')).toBe('ayuda')
    expect(seccionDe('/sesion')).toBeNull()
  })
})
