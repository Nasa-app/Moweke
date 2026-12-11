// Una cantidad dibujada como una pila de bloques en perspectiva: se compara a simple vista sin leer números. La cifra va
// siempre aparte, en texto (EtiquetaCifra), y la pila lleva su escala escrita ("cada bloque = 5 kg"): el dibujo sin
// escala no dice nada. Es decorativa para el lector de pantalla.
const ANCHO = 40
const ALTO = 13
const FONDO = 8
function Bloque({ x, y, alto, color }: { x: number; y: number; alto: number; color: string }) {
  const frente = `${x},${y} ${x + ANCHO},${y} ${x + ANCHO},${y + alto} ${x},${y + alto}`
  const arriba = `${x},${y} ${x + FONDO},${y - FONDO} ${x + ANCHO + FONDO},${y - FONDO} ${x + ANCHO},${y}`
  const lado = `${x + ANCHO},${y} ${x + ANCHO + FONDO},${y - FONDO} ${x + ANCHO + FONDO},${y + alto - FONDO} ${x + ANCHO},${y + alto}`
  return (
    <g stroke="var(--carbon)" strokeWidth={1} strokeLinejoin="round">
      <polygon points={frente} fill={color} />
      <polygon points={arriba} fill={color} />
      <polygon points={arriba} fill="var(--blanco)" opacity={0.4} stroke="none" />
      <polygon points={lado} fill={color} />
      <polygon points={lado} fill="var(--carbon)" opacity={0.2} stroke="none" />
    </g>
  )
}

// `base` y `extra` son cantidades de bloques (pueden llevar decimales: el último se dibuja a medias). El extra se apila
// encima y con otro color: lo que sobra sobre lo normal.
export function PilaGrafica({ base, extra = 0, colorBase, colorExtra = colorBase }: { base: number; extra?: number; colorBase: string; colorExtra?: string }) {
  const total = base + extra
  if (!(total > 0)) return null
  const n = Math.ceil(total - 1e-9)
  const alto = n * ALTO + FONDO + 2
  const bloques = []
  for (let i = 0; i < n; i++) {
    const parte = Math.min(1, total - i)
    if (parte < 0.1) continue
    const h = ALTO * parte
    const y = FONDO + (n - 1 - i) * ALTO + (ALTO - h) + 1
    bloques.push(<Bloque key={i} x={1} y={y} alto={h} color={i < Math.ceil(base - 1e-9) ? colorBase : colorExtra} />)
  }
  return (
    <svg width={ANCHO + FONDO + 2} height={alto} viewBox={`0 0 ${ANCHO + FONDO + 2} ${alto}`} aria-hidden="true" focusable="false" style={{ display: 'block' }}>
      {bloques}
    </svg>
  )
}
