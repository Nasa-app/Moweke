import { useLocation } from 'react-router-dom'
import { rutaSinMenu } from '../lib/rutas'
import { useI18n } from '../i18n'

// Antes de entrar a la app el idioma se elige arriba; adentro vive en Cuenta y ayuda, y deja la esquina a la cuenta.
export function IdiomaArriba() {
  const { pathname } = useLocation()
  if (!rutaSinMenu(pathname)) return null
  return (
    <div className="ps-chrome-top">
      <LangSwitch />
    </div>
  )
}

export function LangSwitch() {
  const { idioma, cambiarIdioma } = useI18n()
  return (
    <div role="radiogroup" aria-label="Idioma · Language" className="ps-lang">
      <button
        role="radio"
        aria-checked={idioma === 'es'}
        lang="es"
        aria-label="Español"
        className={idioma === 'es' ? 'activo' : ''}
        onClick={() => cambiarIdioma('es')}
      >
        ES
      </button>
      <button
        role="radio"
        aria-checked={idioma === 'en'}
        lang="en"
        aria-label="English"
        className={idioma === 'en' ? 'activo' : ''}
        onClick={() => cambiarIdioma('en')}
      >
        EN
      </button>
    </div>
  )
}
