import { useEffect, useRef, type MouseEvent } from 'react'
import { useLocation } from 'react-router-dom'
import { useI18n } from '../i18n'

// Al cambiar de pantalla, quien usa un lector de pantalla o el teclado no ve que algo cambió: el foco queda en el enlace
// del menú que tocó. Aquí se le pasa el foco al contenido nuevo y se pone su título en la pestaña del navegador, tomado del
// <h1> de la pantalla (así sigue al idioma y no hay una tabla de títulos que mantener). Las pantallas cargan por partes
// (lazy), así que se espera a que aparezca el <h1>, hasta 3 s. Al abrir la app por primera vez no se mueve el foco.
const ESPERA_MAX_MS = 3000

export function AnuncioDeRuta() {
  const { pathname } = useLocation()
  const { idioma } = useI18n()
  const anterior = useRef<string | null>(null)

  useEffect(() => {
    const cambio = anterior.current !== null && anterior.current !== pathname
    anterior.current = pathname
    const limite = performance.now() + ESPERA_MAX_MS
    let cuadro = 0
    const buscar = () => {
      const titulo = document.querySelector('main#contenido h1')?.textContent?.trim()
      if (titulo) {
        document.title = titulo.toLowerCase() === 'mogen' ? 'mogen' : `${titulo} · mogen`
        if (cambio) document.getElementById('contenido')?.focus({ preventScroll: true })
        return
      }
      if (performance.now() < limite) cuadro = requestAnimationFrame(buscar)
    }
    buscar()
    return () => cancelAnimationFrame(cuadro)
  }, [pathname, idioma])

  return null
}

// El primer enlace de la página, oculto hasta que recibe el foco con el teclado.
export function SaltarAlContenido() {
  const { t } = useI18n()
  function saltar(e: MouseEvent) {
    e.preventDefault()
    document.getElementById('contenido')?.focus()
  }
  return (
    <a href="#contenido" onClick={saltar} className="ps-saltar">
      {t('nav_saltar')}
    </a>
  )
}
