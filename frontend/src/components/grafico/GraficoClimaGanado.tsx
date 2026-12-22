import type { DiaClimaGanado } from '../../lib/api'
import { fechaCorta, numero } from '../../lib/formato'
import { useI18n } from '../../i18n'

const ANCHO = 288
const ALTO = 52
const MARGEN = 6

function Panel({ titulo, rango, children, ariaLabel }: { titulo: string; rango: string; children: React.ReactNode; ariaLabel: string }) {
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' }}>{titulo}</span>
        <span style={{ fontSize: 'var(--fs-sm)', color: 'var(--texto-tenue)', fontVariantNumeric: 'tabular-nums' }}>{rango}</span>
      </div>
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} role="img" aria-label={ariaLabel} style={{ display: 'block', width: '100%', height: 'auto' }}>
        {children}
      </svg>
    </div>
  )
}

// El clima que miran las alertas, en tres paneles con los mismos días: temperatura (de la mínima a la máxima),
// lluvia y THI. El primer día (hoy) va con una franja. Los huecos quedan en blanco: no se rellenan con ceros.
export function GraficoClimaGanado({ dias }: { dias: DiaClimaGanado[] }) {
  const { t } = useI18n()
  if (dias.length < 2) return null
  const paso = ANCHO / dias.length
  const x = (i: number) => paso * i + paso / 2
  const ancho = Math.min(paso * 0.6, 14)
  const escala = (min: number, max: number) => {
    const rango = max - min || 1
    return (v: number) => MARGEN + (ALTO - MARGEN * 2) - ((v - min) / rango) * (ALTO - MARGEN * 2)
  }
  const franjaHoy = <rect x={0} y={0} width={paso} height={ALTO} fill="var(--hundido)" />

  const mins = dias.map((d) => d.tmin).filter((v): v is number => v !== null)
  const maxs = dias.map((d) => d.tmax).filter((v): v is number => v !== null)
  const hayTemp = mins.length > 0 && maxs.length > 0
  const t0 = hayTemp ? Math.min(...mins) : 0
  const t1 = hayTemp ? Math.max(...maxs) : 1
  const yT = escala(t0, t1)

  const lluvias = dias.map((d) => d.lluvia).filter((v): v is number => v !== null)
  const hayLluvia = lluvias.length > 0
  const l1 = Math.max(1, ...lluvias)
  const yL = escala(0, l1)

  const thi = dias.map((d) => d.thi_max)
  const thiValores = thi.filter((v): v is number => v !== null)
  const hayThi = thiValores.length > 0
  const h0 = hayThi ? Math.min(...thiValores) : 0
  const h1 = hayThi ? Math.max(...thiValores) : 1
  const yH = escala(h0, h1)
  const puntosThi = thi.map((v, i) => (v === null ? null : `${x(i)},${yH(v)}`))

  const desde = fechaCorta(dias[0].fecha)
  const hasta = fechaCorta(dias[dias.length - 1].fecha)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {hayTemp ? (
        <Panel
          titulo={t('ganado_graf_temp')}
          rango={`${numero(t0)}–${numero(t1)} °C`}
          ariaLabel={t('ganado_graf_temp_aria', { desde, hasta, min: numero(t0), max: numero(t1) })}
        >
          {franjaHoy}
          {dias.map((d, i) =>
            d.tmin !== null && d.tmax !== null ? (
              <rect key={d.fecha} x={x(i) - ancho / 2} y={yT(d.tmax)} width={ancho} height={Math.max(3, yT(d.tmin) - yT(d.tmax))} rx={3} fill="var(--semaforo-amarillo)" />
            ) : null,
          )}
          {t0 < 0 && t1 > 0 ? <line x1={0} x2={ANCHO} y1={yT(0)} y2={yT(0)} stroke="var(--carbon)" strokeWidth={0.8} strokeDasharray="3 3" /> : null}
        </Panel>
      ) : null}
      {hayLluvia ? (
        <Panel
          titulo={t('ganado_graf_lluvia')}
          rango={`0–${numero(l1)} mm`}
          ariaLabel={t('ganado_graf_lluvia_aria', { desde, hasta, max: numero(l1) })}
        >
          {franjaHoy}
          {dias.map((d, i) =>
            d.lluvia !== null ? (
              <rect key={d.fecha} x={x(i) - ancho / 2} y={yL(d.lluvia)} width={ancho} height={Math.max(1.5, ALTO - MARGEN - yL(d.lluvia))} rx={2} fill="var(--agua)" opacity={d.lluvia > 0 ? 0.9 : 0.3} />
            ) : null,
          )}
          <line x1={0} x2={ANCHO} y1={ALTO - MARGEN} y2={ALTO - MARGEN} stroke="var(--carbon)" strokeWidth={0.8} />
        </Panel>
      ) : null}
      {hayThi ? (
        <Panel
          titulo={t('ganado_graf_thi')}
          rango={`${numero(h0)}–${numero(h1)}`}
          ariaLabel={t('ganado_graf_thi_aria', { desde, hasta, min: numero(h0), max: numero(h1) })}
        >
          {franjaHoy}
          <polyline points={puntosThi.filter((p): p is string => p !== null).join(' ')} fill="none" stroke="var(--verde)" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
          {thi.map((v, i) => (v === null ? null : <circle key={dias[i].fecha} cx={x(i)} cy={yH(v)} r={3} fill="var(--verde)" />))}
        </Panel>
      ) : null}
      <div aria-hidden="true" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--fs-xs)', color: 'var(--texto-tenue)' }}>
        <span>{desde}</span>
        <span>{fechaCorta(dias[Math.floor((dias.length - 1) / 2)].fecha)}</span>
        <span>{hasta}</span>
      </div>
    </div>
  )
}
