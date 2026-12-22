import { Link, useLocation } from 'react-router-dom'
import { IconoCultivos, IconoHoy, IconoTerreno, IconoVaca } from './icons'
import { rutaSinMenu, seccionDe, type Seccion } from '../lib/rutas'
import { ordenSecciones, usePerfilUso } from '../lib/perfilUso'
import { useI18n } from '../i18n'

const ITEMS = [
  { ruta: '/hoy', seccion: 'hoy', clave: 'nav_hoy', Icono: IconoHoy },
  { ruta: '/cultivo', seccion: 'cultivos', clave: 'nav_cultivos', Icono: IconoCultivos },
  { ruta: '/ganado', seccion: 'animales', clave: 'nav_animales', Icono: IconoVaca },
  { ruta: '/campo', seccion: 'campo', clave: 'nav_campo', Icono: IconoTerreno },
] as const

// La pestaña queda marcada en toda su sección, no solo en su pantalla principal: en /terreno/parcelas sigue activa Mi campo.
// `aria-current="page"` solo en la pantalla exacta; en una pantalla interior, "true".
function estadoActivo(pathname: string, ruta: string, seccion: Seccion, actual: Seccion | null) {
  if (pathname === ruta) return 'page' as const
  return actual === seccion ? ('true' as const) : undefined
}

export function BottomNav() {
  const { pathname } = useLocation()
  const { t } = useI18n()
  const perfil = usePerfilUso()

  if (rutaSinMenu(pathname)) return null
  const actual = seccionDe(pathname)

  return (
    <nav className="ps-nav" aria-label={t('nav_principal')}>
      {ordenSecciones(perfil).map((sec) => ITEMS.find((i) => i.seccion === sec)!).map(({ ruta, seccion, clave, Icono }) => {
        const activo = estadoActivo(pathname, ruta, seccion, actual)
        return (
          <Link key={ruta} to={ruta} className={`ps-nav-item ${activo ? 'activo' : ''}`} aria-current={activo}>
            <Icono />
            {t(clave)}
          </Link>
        )
      })}
    </nav>
  )
}
