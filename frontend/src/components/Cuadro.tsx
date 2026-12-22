import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Chip } from './Chip'
import { IconoSiguiente } from './icons'

export type TonoCuadro = 'favorable' | 'precaucion' | 'riesgo' | 'clima' | 'neutro'

// Lo que se toca. Arriba a la izquierda va el dato (una cifra o un AnilloNivel) o, si no hay, el estado en palabras; arriba
// a la derecha, la flecha o una marca. Debajo, el nombre y un detalle corto. Sin dato ni estado, el nombre sube a la
// primera fila: no se rellena con un ícono, porque lo que se destaca siempre es un valor.
// Va de a dos o de a tres por fila (.ps-grid-2, .ps-grid-3). Para lo que solo se lee está Dato.
export function Cuadro({
  valor,
  estado,
  titulo,
  detalle,
  tono = 'neutro',
  destino,
  onTocar,
  elegido,
  marca,
  ariaLabel,
}: {
  valor?: ReactNode
  estado?: ReactNode
  titulo: ReactNode
  detalle?: ReactNode
  tono?: TonoCuadro
  destino?: string
  onTocar?: () => void
  elegido?: boolean
  marca?: ReactNode
  ariaLabel?: string
}) {
  const tocable = Boolean(destino || onTocar)
  const clase = `ps-cuadro ps-cuadro-${tono}${elegido ? ' ps-cuadro-elegido' : ''}`
  const nombre = <span className="ps-cuadro-titulo">{titulo}</span>
  const chip = estado ? <Chip tono={tono} conPunto={false}>{estado}</Chip> : null
  const primero = valor !== undefined ? <span className="ps-cuadro-valor">{valor}</span> : chip
  const contenido = (
    <>
      <span className="ps-cuadro-fila">
        {primero ?? nombre}
        {marca ?? (tocable ? <IconoSiguiente tamano={24} className="ps-cuadro-flecha" /> : null)}
      </span>
      {primero ? nombre : null}
      {valor !== undefined && chip ? <span>{chip}</span> : null}
      {detalle ? <span className="ps-cuadro-detalle">{detalle}</span> : null}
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
      <button type="button" className={clase} onClick={onTocar} aria-label={ariaLabel} aria-pressed={elegido}>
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

// Lo que se lee: rótulo y cifra en un recuadro hundido, dentro de un <dl className="ps-grid-2">. `palabra` achica el
// texto cuando el valor es una palabra y no una cifra.
export function Dato({ rotulo, valor, tono = 'neutro', palabra }: { rotulo: ReactNode; valor: ReactNode; tono?: TonoCuadro; palabra?: boolean }) {
  return (
    <div className={`ps-dato ps-dato-${tono}`}>
      <dt>{rotulo}</dt>
      <dd className={palabra ? 'ps-dato-palabra' : undefined}>{valor}</dd>
    </div>
  )
}
