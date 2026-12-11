import { Link, useLocation } from 'react-router-dom'
import { IconoCultivos, IconoGanado, IconoHoy, IconoMas, IconoPlanificar, IconoTerreno } from './icons'
import { rutaSinMenu, seccionDe, type Seccion } from '../lib/rutas'
import { useI18n } from '../i18n'

const ITEMS = [
  { ruta: '/hoy', seccion: 'hoy', clave: 'nav_hoy', Icono: IconoHoy },
  { ruta: '/cultivo', seccion: 'cultivo', clave: 'nav_cultivos', Icono: IconoCultivos },
  { ruta: '/ganado', seccion: 'ganado', clave: 'nav_ganado', Icono: IconoGanado },
] as const

const ITEMS_DERECHA = [
  { ruta: '/terreno', seccion: 'terreno', clave: 'nav_terreno', Icono: IconoTerreno },
  { ruta: '/planificar', seccion: 'planificar', clave: 'nav_planificar', Icono: IconoPlanificar },
] as const

// La pestaña queda marcada en toda su sección, no solo en su pantalla principal: en /terreno/zonas sigue activa Terreno.
// `aria-current="page"` solo en la pantalla exacta; en una pantalla interior, "true".
function estadoActivo(pathname: string, ruta: string, seccion: Seccion, actual: Seccion | null) {
  if (pathname === ruta) return 'page' as const
  return actual === seccion ? ('true' as const) : undefined
}

export function BottomNav() {
  const { pathname } = useLocation()
  const { t } = useI18n()

  if (rutaSinMenu(pathname)) return null
  const actual = seccionDe(pathname)
  const enlace = ({ ruta, seccion, clave, Icono }: (typeof ITEMS)[number] | (typeof ITEMS_DERECHA)[number]) => {
    const activo = estadoActivo(pathname, ruta, seccion, actual)
    return (
      <Link key={ruta} to={ruta} className={`ps-nav-item ${activo ? 'activo' : ''}`} aria-current={activo}>
        <Icono />
        {t(clave)}
      </Link>
    )
  }

  return (
    <nav className="ps-nav" aria-label={t('nav_principal')}>
      {ITEMS.map(enlace)}
      <Link
        to="/reportar"
        aria-label={t('nav_reportar')}
        aria-current={estadoActivo(pathname, '/reportar', 'reportar', actual)}
        className="ps-nav-cta"
      >
        <IconoMas tamano={26} />
      </Link>
      {ITEMS_DERECHA.map(enlace)}
    </nav>
  )
}
