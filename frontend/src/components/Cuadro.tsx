import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { IconoSiguiente } from './icons'

export type TonoCuadro = 'favorable' | 'precaucion' | 'riesgo' | 'clima' | 'neutro'

// Un cuadro que usa sus cuatro esquinas: arriba a la izquierda el dibujo, arriba a la derecha el estado o el rótulo,
// abajo a la izquierda lo que se lee (título o cifra) y abajo a la derecha la flecha si se puede tocar o una marca.
// Va de a dos o de a tres por fila (.ps-grid-2, .ps-grid-3): así el dato usa el ancho y no se apila hacia abajo.
//
// "dato": fondo del tono, sin borde, la cifra o la frase en grande. "boton": blanco con borde, lleva a otra pantalla.
export function Cuadro({
  icono,
  esquina,
  titulo,
  detalle,
  tono = 'neutro',
  variante = 'dato',
  destino,
  onTocar,
  marca,
  ariaLabel,
}: {
  icono?: ReactNode
  esquina?: ReactNode
  titulo: ReactNode
  detalle?: ReactNode
  tono?: TonoCuadro
  variante?: 'dato' | 'boton'
  destino?: string
  onTocar?: () => void
  marca?: ReactNode
  ariaLabel?: string
}) {
  const tocable = Boolean(destino || onTocar)
  const clase = `ps-cuadro ps-cuadro-${variante} ps-cuadro-${tono}`
  const contenido = (
    <>
      <span className="ps-cuadro-fila">
        {icono ? <span className="ps-cuadro-icono">{icono}</span> : <span />}
        {esquina ? <span className="ps-cuadro-esquina">{esquina}</span> : null}
      </span>
      <span className="ps-cuadro-fila ps-cuadro-abajo">
        <span className="ps-cuadro-texto">
          <span className={variante === 'dato' ? 'ps-cuadro-valor' : 'ps-cuadro-titulo'}>{titulo}</span>
          {detalle ? <span className="ps-cuadro-detalle">{detalle}</span> : null}
        </span>
        {marca ?? (tocable ? <IconoSiguiente tamano={20} className="ps-cuadro-flecha" /> : null)}
      </span>
    </>
  )
  if (destino) {
    return (
      <Link to={destino} className={clase} aria-label={ariaLabel}>
        {contenido}
      </Link>
    )
  }
  if (onTocar) {
    return (
      <button type="button" className={clase} onClick={onTocar} aria-label={ariaLabel}>
        {contenido}
      </button>
    )
  }
  return (
    <div className={clase} aria-label={ariaLabel}>
      {contenido}
    </div>
  )
}
