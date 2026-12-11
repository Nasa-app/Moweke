import type { AnimoDelDia } from '../../lib/ganado'

// El campo de hoy dibujado: el cielo, el sol, las nubes o la lluvia según el clima, y los animales que hay en el predio.
// Solo usa los colores del sistema de diseño. Es decorativa: el clima va en texto aparte.
const CIELO: Record<AnimoDelDia, string> = { templado: 'var(--cielo)', lluvia: 'var(--celeste)', frio: 'var(--celeste)', calor: 'var(--precaucion-fondo)' }
const POSICIONES = [52, 118, 184, 250]

function Nube({ x, y }: { x: number; y: number }) {
  return (
    <g fill="var(--blanco)" opacity={0.95}>
      <circle cx={x} cy={y} r={11} />
      <circle cx={x + 13} cy={y - 6} r={13} />
      <circle cx={x + 27} cy={y} r={10} />
      <rect x={x} y={y} width={27} height={10} />
    </g>
  )
}

function Vaca({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 96)`} stroke="var(--carbon)" strokeWidth={1.2} strokeLinejoin="round">
      <rect x={4} y={22} width={4} height={12} rx={1} fill="var(--blanco)" />
      <rect x={34} y={22} width={4} height={12} rx={1} fill="var(--blanco)" />
      <rect x={0} y={6} width={42} height={22} rx={9} fill="var(--blanco)" />
      <ellipse cx={14} cy={14} rx={6} ry={5} fill="var(--carbon)" stroke="none" />
      <ellipse cx={30} cy={20} rx={5} ry={4} fill="var(--carbon)" stroke="none" />
      <rect x={38} y={0} width={16} height={14} rx={6} fill="var(--blanco)" />
      <ellipse cx={51} cy={11} rx={4} ry={3} fill="var(--ilus-maceta)" stroke="none" />
      <circle cx={46} cy={5} r={1.3} fill="var(--carbon)" stroke="none" />
      <path d="M42 0l2-5M52 0l-1-5" fill="none" />
    </g>
  )
}

function Oveja({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 88) scale(1.3)`} stroke="var(--carbon)" strokeWidth={1.1} strokeLinejoin="round">
      <rect x={8} y={20} width={3} height={11} fill="var(--carbon)" />
      <rect x={26} y={20} width={3} height={11} fill="var(--carbon)" />
      <circle cx={10} cy={14} r={9} fill="var(--blanco)" />
      <circle cx={21} cy={10} r={10} fill="var(--blanco)" />
      <circle cx={30} cy={15} r={8} fill="var(--blanco)" />
      <ellipse cx={42} cy={12} rx={6} ry={7} fill="var(--carbon)" />
    </g>
  )
}

export function EscenaGanado({ animo, especies }: { animo: AnimoDelDia; especies: Array<'bovino' | 'ovino'> }) {
  const animales = especies.slice(0, POSICIONES.length)
  return (
    <svg viewBox="0 0 360 150" width="100%" aria-hidden="true" focusable="false" style={{ display: 'block', borderRadius: 'var(--radius-tarjeta)' }}>
      <rect width={360} height={150} fill={CIELO[animo]} />
      {animo === 'templado' || animo === 'calor' ? (
        <g stroke="var(--ilus-sol)" strokeWidth={3} strokeLinecap="round">
          <circle cx={304} cy={36} r={animo === 'calor' ? 20 : 15} fill="var(--ilus-sol)" stroke="none" />
          {animo === 'calor'
            ? [0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
                <line key={a} x1={304 + 26 * Math.cos((a * Math.PI) / 180)} y1={36 + 26 * Math.sin((a * Math.PI) / 180)} x2={304 + 34 * Math.cos((a * Math.PI) / 180)} y2={36 + 34 * Math.sin((a * Math.PI) / 180)} />
              ))
            : null}
        </g>
      ) : null}
      {animo === 'lluvia' || animo === 'frio' ? <><Nube x={40} y={34} /><Nube x={170} y={26} /><Nube x={270} y={40} /></> : <Nube x={70} y={36} />}
      {animo === 'lluvia' ? (
        <g stroke="var(--agua)" strokeWidth={2} strokeLinecap="round">
          {Array.from({ length: 16 }, (_, i) => <line key={i} x1={30 + i * 20} y1={58 + (i % 3) * 8} x2={25 + i * 20} y2={72 + (i % 3) * 8} />)}
        </g>
      ) : null}
      {animo === 'frio' ? (
        <g fill="var(--blanco)">
          {Array.from({ length: 14 }, (_, i) => <circle key={i} cx={22 + i * 24} cy={62 + (i % 4) * 9} r={2.4} />)}
        </g>
      ) : null}
      <path d="M0 98 Q90 64 180 88 T360 82 V150 H0Z" fill="var(--ilus-pasto)" />
      <path d="M0 122 Q120 92 230 114 T360 106 V150 H0Z" fill="var(--ilus-hoja)" />
      {animales.map((e, i) => (e === 'ovino' ? <Oveja key={i} x={POSICIONES[i]} /> : <Vaca key={i} x={POSICIONES[i]} />))}
    </svg>
  )
}
