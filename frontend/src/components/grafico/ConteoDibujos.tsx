import type { ComponentType } from 'react'
import type { TonoCuadro } from '../Cuadro'

export interface CifraConteo {
  cifra: string
  texto: string
  tono?: TonoCuadro
}

export interface FilaConteo {
  texto: string
  total: number
  llenos: number
  Icono: ComponentType<{ tamano?: number }>
  color: string
}

// Cuántos hay contra cuántos caben, con la cifra adelante (se cuenta y se decide con ella) y los dibujos debajo como
// apoyo: "7 vacas aguanta el pasto, tienes 8, 1 de más". Los dibujos vacíos son lo que falta o lo que sobra.
export function ConteoDibujos({ cifras, filas }: { cifras: CifraConteo[]; filas: FilaConteo[] }) {
  return (
    <div className="ps-conteo">
      <div className="ps-conteo-cifras" style={{ gridTemplateColumns: `repeat(${cifras.length}, minmax(0, 1fr))` }}>
        {cifras.map((c) => (
          <div key={c.texto} className={`ps-cuadro ps-cuadro-dato ps-cuadro-${c.tono ?? 'neutro'} ps-conteo-cifra`}>
            <span className="ps-cifra-media">{c.cifra}</span>
            <span className="ps-cuadro-titulo">{c.texto}</span>
          </div>
        ))}
      </div>
      {filas.map((f) => (
        <div key={f.texto} className="ps-conteo-fila">
          <span className="ps-cuadro-titulo">{f.texto}</span>
          <span className="ps-conteo-dibujos" aria-hidden="true">
            {Array.from({ length: f.total }, (_, i) => (
              <span key={i} style={{ color: i < f.llenos ? f.color : 'var(--linea)' }}>
                <f.Icono tamano={30} />
              </span>
            ))}
          </span>
        </div>
      ))}
    </div>
  )
}
