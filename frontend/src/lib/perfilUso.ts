import { useSyncExternalStore } from 'react'
import type { Seccion } from './rutas'
import { guardar, leer } from '../state/storage'

// Cómo usa mogen la persona: ya produce (cultivos o animales) o está empezando con su parcela.
// Ordena adónde llega al abrir la app y qué pestaña va primero. Sin respuesta, se comporta como "produce".
export type PerfilUso = 'produce' | 'empieza'

const CLAVE = 'perfil_uso'
const EVENTO = 'mowege-perfil-uso'

export function leerPerfilUso(): PerfilUso {
  return leer<PerfilUso | null>(CLAVE, null) === 'empieza' ? 'empieza' : 'produce'
}

export function guardarPerfilUso(perfil: PerfilUso): void {
  guardar(CLAVE, perfil)
  try {
    window.dispatchEvent(new Event(EVENTO))
  } catch {
    // sin window (pruebas en servidor)
  }
}

export function rutaInicio(perfil: PerfilUso = leerPerfilUso()): '/hoy' | '/campo' {
  return perfil === 'empieza' ? '/campo' : '/hoy'
}

// Orden de las pestañas: quien está empezando parte por Mi campo.
export function ordenSecciones(perfil: PerfilUso): Seccion[] {
  return perfil === 'empieza' ? ['campo', 'cultivos', 'animales', 'hoy'] : ['hoy', 'cultivos', 'animales', 'campo']
}

function suscribir(aviso: () => void) {
  window.addEventListener(EVENTO, aviso)
  window.addEventListener('storage', aviso)
  return () => {
    window.removeEventListener(EVENTO, aviso)
    window.removeEventListener('storage', aviso)
  }
}

export function usePerfilUso(): PerfilUso {
  return useSyncExternalStore(suscribir, leerPerfilUso, () => 'produce')
}
