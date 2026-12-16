import { Component, type ErrorInfo, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { tr } from '../i18n/dictionary'

// Si una pantalla falla al pintarse, la app no se queda en blanco: avisa y deja recargar o volver al inicio. React
// desmonta todo el árbol ante un error sin capturar, y en un teléfono una pantalla en blanco no tiene salida.
// Un módulo de pantalla que no se pudo bajar (sin señal, o el despliegue cambió los archivos): no es un fallo de la
// pantalla, es la conexión.
const SIN_MODULO = /dynamically imported module|Importing a module script failed|Failed to fetch dynamically|Loading chunk/i

type Estado = { fallo: boolean; sinConexion: boolean; rutaDelFallo: string | null }

class Guarda extends Component<{ children: ReactNode; ruta: string }, Estado> {
  state: Estado = { fallo: false, sinConexion: false, rutaDelFallo: null }

  static getDerivedStateFromError(error: unknown) {
    return { fallo: true, sinConexion: error instanceof Error && SIN_MODULO.test(error.message) }
  }

  // Al ir a otra pantalla (el menú inferior sigue visible) el aviso de error se va: no queda pegado a la ruta nueva.
  static getDerivedStateFromProps(props: { ruta: string }, estado: Estado): Partial<Estado> | null {
    if (estado.fallo && estado.rutaDelFallo === null) return { rutaDelFallo: props.ruta }
    if (estado.fallo && estado.rutaDelFallo !== props.ruta) return { fallo: false, sinConexion: false, rutaDelFallo: null }
    return null
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack)
  }

  render() {
    if (!this.state.fallo) return this.props.children
    return (
      <div role="alert" style={{ minHeight: '100dvh', boxSizing: 'border-box', padding: '72px 24px 24px', display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center', textAlign: 'center', background: 'var(--arena)', color: 'var(--carbon)' }}>
        <h1 style={{ margin: 0, fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: 'var(--fs-2xl)' }}>{tr(this.state.sinConexion ? 'api_sin_conexion' : 'error_pantalla_titulo')}</h1>
        {this.state.sinConexion ? null : <p style={{ margin: 0, fontSize: 'var(--fs-lg)', fontWeight: 700 }}>{tr('error_pantalla_texto')}</p>}
        <button type="button" className="ps-btn" onClick={() => window.location.reload()} style={{ maxWidth: 320 }}>
          {tr('error_pantalla_recargar')}
        </button>
        <a href="/hoy" className="ps-btn-secundario" style={{ maxWidth: 320, boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none', width: '100%' }}>
          {tr('error_pantalla_inicio')}
        </a>
      </div>
    )
  }
}

export function ErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  return <Guarda ruta={pathname}>{children}</Guarda>
}
