import { useI18n } from '../../i18n'
import { numero } from '../../lib/formato'

const HORAS_MAX = 12
const R = 70
const CX = 90
const CY = 86

// Las horas de sol pleno del día como un arco de 12 segmentos, uno por hora: los llenos son las horas de sol del predio.
// El último segmento se llena en proporción si las horas no son enteras.
export function ArcoSol({ horas }: { horas: number }) {
  const { t } = useI18n()
  const lleno = Math.min(Math.max(horas, 0), HORAS_MAX)
  const punto = (grados: number, radio: number) => {
    const rad = (grados * Math.PI) / 180
    return [CX + radio * Math.cos(rad), CY - radio * Math.sin(rad)]
  }
  const segmentos = Array.from({ length: HORAS_MAX }, (_, i) => {
    const desde = 180 - (i * 180) / HORAS_MAX - 1.5
    const hasta = 180 - ((i + 1) * 180) / HORAS_MAX + 1.5
    const [x1, y1] = punto(desde, R)
    const [x2, y2] = punto(hasta, R)
    return { d: `M ${x1} ${y1} A ${R} ${R} 0 0 1 ${x2} ${y2}`, parte: Math.min(Math.max(lleno - i, 0), 1) }
  })
  return (
    <div>
      <svg viewBox="0 0 180 96" role="img" aria-label={t('terreno_sol_aria', { n: numero(horas, 1) })} style={{ display: 'block', width: '100%', maxWidth: 260, margin: '0 auto', height: 'auto' }}>
        {segmentos.map((s, i) => (
          <g key={i}>
            <path d={s.d} fill="none" stroke="var(--linea)" strokeWidth={12} strokeLinecap="butt" />
            {s.parte > 0 ? <path d={s.d} fill="none" stroke="var(--semaforo-amarillo)" strokeWidth={12} strokeLinecap="butt" opacity={0.35 + 0.65 * s.parte} /> : null}
          </g>
        ))}
        <circle cx={CX} cy={CY - 8} r={14} fill="var(--semaforo-amarillo)" stroke="var(--carbon)" strokeWidth={2.5} />
        {[0, 45, 90, 135, 180].map((g) => {
          const [x1, y1] = punto(g, 20)
          const [x2, y2] = punto(g, 28)
          return <line key={g} x1={x1} y1={y1 - 8} x2={x2} y2={y2 - 8} stroke="var(--carbon)" strokeWidth={2.5} strokeLinecap="round" />
        })}
      </svg>
      <div aria-hidden="true" style={{ display: 'flex', justifyContent: 'space-between', maxWidth: 260, margin: '0 auto', fontSize: 'var(--fs-xs)', color: 'var(--texto-tenue)' }}>
        <span>0 h</span>
        <span>{HORAS_MAX} h</span>
      </div>
    </div>
  )
}
