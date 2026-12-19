import { beforeEach, describe, expect, it } from 'vitest'
import { vi } from 'vitest'
import { guardarPerfilUso, leerPerfilUso, ordenSecciones, rutaInicio } from './perfilUso'

describe('perfil de uso', () => {
  beforeEach(() => {
    const datos = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => datos.get(k) ?? null, setItem: (k: string, v: string) => datos.set(k, v), removeItem: (k: string) => datos.delete(k) })
    vi.stubGlobal('window', { dispatchEvent: () => true })
  })

  it('sin respuesta se comporta como quien ya produce', () => {
    expect(leerPerfilUso()).toBe('produce')
    expect(rutaInicio()).toBe('/hoy')
  })

  it('quien está empezando abre en Mi campo y esa pestaña va primero', () => {
    guardarPerfilUso('empieza')
    expect(leerPerfilUso()).toBe('empieza')
    expect(rutaInicio()).toBe('/campo')
    expect(ordenSecciones('empieza')[0]).toBe('campo')
    expect(ordenSecciones('produce')[0]).toBe('hoy')
  })
})
