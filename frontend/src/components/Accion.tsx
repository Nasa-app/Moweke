import type { ReactNode } from 'react'

// Lo primero de Hoy, Cultivos y Animales: la cifra, qué hacer y, pegados abajo, sus botones. Uno por pantalla.
export function Principal({ cifra, titulo, detalle, children }: { cifra?: ReactNode; titulo: ReactNode; detalle?: ReactNode; children?: ReactNode }) {
  return (
    <section className="ps-principal">
      <div className={cifra ? 'ps-principal-dato' : undefined}>
        {cifra}
        <div>
          <h2>{titulo}</h2>
          {detalle ? <p className="ps-detalle">{detalle}</p> : null}
        </div>
      </div>
      {children ? <div className="ps-acciones">{children}</div> : null}
    </section>
  )
}

// Una línea de la lista: qué es, un detalle y su botón a la derecha.
export function Fila({ titulo, detalle, children }: { titulo: ReactNode; detalle?: ReactNode; children?: ReactNode }) {
  return (
    <li className="ps-fila">
      <div>
        <b>{titulo}</b>
        {detalle ? <span className="ps-detalle">{detalle}</span> : null}
      </div>
      {children}
    </li>
  )
}
