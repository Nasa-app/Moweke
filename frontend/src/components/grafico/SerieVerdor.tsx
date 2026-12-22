import type { PasadaVerdor } from '../../lib/api'
import { fechaCorta } from '../../lib/formato'
import { aCien } from '../../lib/verdor'
import { useI18n } from '../../i18n'

const ANCHO = 358
const ALTO = 78
const [ARRIBA, ABAJO] = [12, 48]   // la línea se dibuja entre estas alturas; queda sitio para las cifras

// El verdor del predio en varias fechas. Cada fecha es un botón que lleva el mapa a esa foto; la línea punteada es el
// mismo momento del año pasado. Sin `onElegir` las fechas solo se leen. El eje va de 0 a 100 salvo que el cambio sea chico: entonces abarca 40 puntos.
export function SerieVerdor({ pasadas, haceUnAno, elegida, onElegir }: { pasadas: PasadaVerdor[]; haceUnAno: number | null; elegida: string; onElegir?: (fecha: string) => void }) {
  const { t } = useI18n()
  const valores = pasadas.map((p) => aCien(p.media))
  const todos = haceUnAno === null ? valores : [...valores, haceUnAno]
  const medio = (Math.min(...todos) + Math.max(...todos)) / 2
  const mitad = Math.max(20, (Math.max(...todos) - Math.min(...todos)) / 2)
  const x = (i: number) => (ANCHO / pasadas.length) * (i + 0.5)
  const y = (v: number) => (ARRIBA + ABAJO) / 2 - ((v - medio) / mitad) * ((ABAJO - ARRIBA) / 2)
  const puntos = valores.map((v, i) => [x(i), y(v)] as const)
  return (
    <div className="ps-serie-verdor">
      {haceUnAno === null ? null : <p className="ps-contexto" style={{ margin: 0, textAlign: 'right' }}>{t('verdor_hace_un_ano', { n: haceUnAno })}</p>}
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} aria-hidden="true">
        {haceUnAno === null ? null : <path d={`M0 ${y(haceUnAno)}H${ANCHO}`} fill="none" strokeWidth={2} strokeDasharray="6 6" style={{ stroke: 'var(--borde-control)' }} />}
        <polyline points={puntos.map((p) => p.join(',')).join(' ')} fill="none" strokeWidth={3} strokeLinejoin="round" style={{ stroke: 'var(--verde)' }} />
        {puntos.map(([cx, cy], i) => (
          <g key={pasadas[i].fecha}>
            <circle cx={cx} cy={cy} r={pasadas[i].fecha === elegida ? 8 : 6} strokeWidth={3} style={{ fill: 'var(--verde)', stroke: 'var(--blanco)' }} />
            <text x={cx} y={cy + 25} textAnchor="middle" strokeWidth={5} style={{ font: 'var(--fw-fuerte) var(--fs-sm) var(--font-texto)', fill: 'var(--carbon)', stroke: 'var(--blanco)', paintOrder: 'stroke' }}>{valores[i]}</text>
          </g>
        ))}
      </svg>
      <div role="group" aria-label={t('verdor_fechas_aria')} className="ps-serie-fechas" style={{ ['--columnas' as string]: pasadas.length }}>
        {pasadas.map((p, i) => (
          !onElegir ? <span key={p.fecha} className="ps-contexto" style={{ textAlign: 'center' }}>{fechaCorta(p.fecha)}</span> :
          <button key={p.fecha} type="button" aria-pressed={p.fecha === elegida} aria-label={t('verdor_fecha_aria', { fecha: fechaCorta(p.fecha), n: valores[i] })} className={`ps-pill ${p.fecha === elegida ? 'activo' : ''}`} onClick={() => onElegir(p.fecha)}>
            {fechaCorta(p.fecha)}
          </button>
        ))}
      </div>
    </div>
  )
}
