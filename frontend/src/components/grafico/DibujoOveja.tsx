// La oveja de perfil, mirando a la derecha: lana esponjosa hecha de varios círculos, cara oscura con oreja y ojo, cuatro patas y
// su colita. Ocupa unos 60 × 46 unidades; `x`, `y` es su esquina de arriba a la izquierda y `escala` la agranda o achica.
// Se usa en la escena del campo y en el dibujo de la alerta de esquila.
const LANA: ReadonlyArray<readonly [number, number, number]> = [
  [15, 21, 9], [22, 14, 10], [33, 12, 10], [43, 16, 10], [46, 25, 8], [37, 30, 9], [25, 30, 9], [14, 29, 8],
]

export function DibujoOveja({ x = 0, y = 0, escala = 1 }: { x?: number; y?: number; escala?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${escala})`} strokeLinejoin="round" strokeLinecap="round">
      <ellipse cx={30} cy={45} rx={22} ry={2.6} fill="var(--carbon)" opacity={0.14} />
      <g stroke="var(--carbon)" strokeWidth={2.6} fill="none">
        <path d="M18 34v10M26 35v9M39 35v9M46 33v11" />
      </g>
      <circle cx={8} cy={26} r={4.2} fill="var(--blanco)" stroke="var(--carbon)" strokeWidth={1.2} />
      <g fill="var(--blanco)" stroke="var(--carbon)" strokeWidth={1.2}>
        {LANA.map(([cx, cy, r], i) => <circle key={i} cx={cx} cy={cy} r={r} />)}
      </g>
      <g fill="var(--blanco)">
        {LANA.map(([cx, cy, r], i) => <circle key={i} cx={cx} cy={cy} r={r - 0.6} />)}
        <ellipse cx={30} cy={22} rx={17} ry={11} />
      </g>
      <circle cx={52} cy={17} r={4.6} fill="var(--blanco)" stroke="var(--carbon)" strokeWidth={1.2} />
      <g stroke="var(--carbon)" strokeWidth={1.2}>
        <ellipse cx={55} cy={27} rx={6.2} ry={8} fill="var(--carbon)" transform="rotate(-14 55 27)" />
        <ellipse cx={49.5} cy={22} rx={4.2} ry={2.4} fill="var(--carbon)" transform="rotate(30 49.5 22)" />
      </g>
      <circle cx={57} cy={24} r={1.6} fill="var(--blanco)" />
      <circle cx={57.4} cy={24.2} r={0.7} fill="var(--carbon)" />
    </g>
  )
}
