// Nivel de 1 a 4 en un anillo de cuatro tramos, con el número al centro: se lee sin depender del color.
const COLOR = ['var(--semaforo-rojo)', 'var(--semaforo-amarillo)', 'var(--semaforo-verde)', 'var(--verde)']
const TRAMOS = COLOR.length

function arco(tramo: number): string {
  const giro = 360 / TRAMOS
  const punto = (grados: number) => {
    const a = ((grados - 90) * Math.PI) / 180
    return `${(24 + 20 * Math.cos(a)).toFixed(2)} ${(24 + 20 * Math.sin(a)).toFixed(2)}`
  }
  return `M${punto(tramo * giro + 8)}A20 20 0 0 1 ${punto((tramo + 1) * giro - 8)}`
}

export function AnilloNivel({ nivel }: { nivel: number }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" style={{ display: 'block', width: 'var(--anillo)', height: 'var(--anillo)' }}>
      {COLOR.map((_, i) => (
        <path key={i} d={arco(i)} fill="none" strokeWidth={7} style={{ stroke: i < nivel ? COLOR[nivel - 1] : 'var(--linea)' }} />
      ))}
      <text x={24} y={31} textAnchor="middle" style={{ font: 'var(--fw-fuerte) 20px var(--font-texto)', fill: 'var(--carbon)' }}>{nivel}</text>
    </svg>
  )
}
