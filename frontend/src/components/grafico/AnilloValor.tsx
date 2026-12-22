import type { ReactNode } from 'react'

const RADIO = 21.5
const LARGO = 2 * Math.PI * RADIO

export type TonoAnillo = 'agua' | 'cuidado' | 'riesgo'
const COLOR: Record<TonoAnillo, string> = { agua: 'var(--agua)', cuidado: 'var(--semaforo-amarillo)', riesgo: 'var(--semaforo-rojo)' }

// La cifra de la tarea principal dentro de un anillo que se llena. `fraccion` (0 a 1) solo cuando la cifra es una parte de
// un todo; sin ella (mm, grados) el fondo queda liso, porque un anillo lleno a medias no significaría nada.
export function AnilloValor({ valor, rotulo, fraccion, tono = 'cuidado' }: { valor: ReactNode; rotulo: string; fraccion?: number; tono?: TonoAnillo }) {
  return (
    <span className="ps-anillo-valor">
      {fraccion !== undefined ? (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <circle cx={24} cy={24} r={RADIO} fill="none" strokeWidth={4} style={{ stroke: 'var(--linea)' }} />
          {fraccion > 0 ? (
            <circle cx={24} cy={24} r={RADIO} fill="none" strokeWidth={4} strokeLinecap="round" transform="rotate(-90 24 24)" strokeDasharray={`${LARGO * Math.min(1, fraccion)} ${LARGO}`} style={{ stroke: COLOR[tono] }} />
          ) : null}
        </svg>
      ) : null}
      <b>{valor}</b>
      <span>{rotulo}</span>
    </span>
  )
}
