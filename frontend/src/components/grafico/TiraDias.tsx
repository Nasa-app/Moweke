import { fechaCorta } from '../../lib/formato'

export type TonoDia = 'aviso' | 'fuerte'

export interface FilaTira {
  clave: string
  etiqueta: string
  resumen: string
  celdas: (TonoDia | null)[]
}

// Una fila de días por tipo de aviso: el día con aviso se pinta (ámbar) y el fuerte va en rojo con "!", así el color no
// es lo único que lo distingue. Cada fila se anuncia entera con su resumen; el detalle sigue en las tarjetas de abajo.
export function TiraDias({ dias, filas }: { dias: string[]; filas: FilaTira[] }) {
  if (!dias.length || !filas.length) return null
  const columnas = `repeat(${dias.length}, minmax(0, 1fr))`
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {filas.map((f) => (
        <div key={f.clave}>
          <div style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', marginBottom: 4 }}>{f.etiqueta}</div>
          <div role="img" aria-label={`${f.etiqueta}: ${f.resumen}`} style={{ display: 'grid', gridTemplateColumns: columnas, gap: 2 }}>
            {f.celdas.map((tono, i) => (
              <span
                key={dias[i]}
                aria-hidden="true"
                style={{
                  height: 26,
                  borderRadius: 5,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 'var(--fs-xs)',
                  fontWeight: 'var(--fw-fuerte)',
                  color: 'var(--sobre-verde)',
                  background: tono === 'fuerte' ? 'var(--semaforo-rojo)' : tono === 'aviso' ? 'var(--semaforo-amarillo)' : 'var(--hundido)',
                  boxShadow: i === 0 ? 'inset 0 0 0 2px var(--carbon)' : tono ? 'none' : 'inset 0 0 0 1px var(--linea)',
                }}
              >
                {tono === 'fuerte' ? '!' : ''}
              </span>
            ))}
          </div>
        </div>
      ))}
      <div aria-hidden="true" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--fs-xs)', color: 'var(--texto-tenue)' }}>
        <span>{fechaCorta(dias[0])}</span>
        <span>{fechaCorta(dias[Math.floor((dias.length - 1) / 2)])}</span>
        <span>{fechaCorta(dias[dias.length - 1])}</span>
      </div>
    </div>
  )
}
