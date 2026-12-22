import type { MouseEvent, ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { IconoPerfil, IconoVolver } from './icons'
import { rutaSinMenu } from '../lib/rutas'
import { useI18n } from '../i18n'

// El contenido de cada pantalla es el <main> de la página: AnuncioDeRuta le pasa el foco al cambiar de pantalla y el enlace
// "Saltar al contenido" lleva a él. Donde el menú inferior se esconde (flujos de una tarea) la reserva de espacio al pie se
// reduce a la zona segura del teléfono; `sinMenu` la quita del todo (portada y pantalla de espera).
export function Screen({ children, sinMenu }: { children: ReactNode; sinMenu?: boolean }) {
  const { pathname } = useLocation()
  return (
    <div className="ps-app">
      <main id="contenido" tabIndex={-1} className={`ps-screen ${rutaSinMenu(pathname) ? 'ps-screen-sin-menu' : ''}`} style={sinMenu ? { paddingBottom: 0 } : undefined}>
        {children}
      </main>
    </div>
  )
}

// "Volver" lleva a la pantalla de la que se vino, no a una fija: casi todas se alcanzan desde varios lados. `volverA` es
// el respaldo cuando no hay historial dentro de la app (un enlace directo, la app instalada). `fijo` fuerza `volverA`
// donde volver atrás repetiría algo que ya se hizo (marcar el predio otra vez).
export function BotonCuenta() {
  const { t } = useI18n()
  return (
    <Link to="/ayuda" className="ps-cuenta" aria-label={t('nav_cuenta')}>
      <IconoPerfil />
    </Link>
  )
}

// Sin `volverA` no hay a dónde volver (Mi campo sin predio) y lleva el botón de la cuenta.
export function BarraSuperior({
  volverA,
  derecha,
  fijo = false,
}: {
  volverA?: string
  derecha?: ReactNode
  fijo?: boolean
}) {
  const { t } = useI18n()
  const navigate = useNavigate()
  function volver(e: MouseEvent) {
    if (fijo || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0
    if (idx > 0) {
      e.preventDefault()
      navigate(-1)
    }
  }
  return (
    <div className={volverA ? 'ps-topbar' : 'ps-topbar ps-topbar-suelta'}>
      <div className="ps-topbar-izq">
        {volverA ? (
          <Link to={volverA} onClick={volver} className="ps-back">
            <IconoVolver tamano={18} />
            {t('volver')}
          </Link>
        ) : null}
      </div>
      <span className="ps-marca">
        <img src="/logo.webp" width={26} height={26} alt="" />
        mogen
      </span>
      {volverA ? null : <BotonCuenta />}
      {derecha ? <div className="ps-topbar-der">{derecha}</div> : null}
    </div>
  )
}

// Cabecera de las pestañas principales: el título y la cuenta en una sola línea.
export function CabeceraPestana({ children }: { children: ReactNode }) {
  return (
    <header className="ps-cabecera">
      <h1 className="ps-h1">{children}</h1>
      <BotonCuenta />
    </header>
  )
}

export function Titulo({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <>
      <h1 className="ps-h1">{children}</h1>
      {sub ? <p className="ps-pad-16 ps-detalle" style={{ margin: 'var(--space-1) 0 0' }}>{sub}</p> : null}
    </>
  )
}
