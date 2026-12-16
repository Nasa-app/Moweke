import { useI18n } from '../../i18n'
import { numero } from '../../lib/formato'

const MIN = 4
const MAX = 9
const ACIDO_HASTA = 6.5
const NEUTRO_HASTA = 7.5
const pct = (v: number) => ((Math.min(Math.max(v, MIN), MAX) - MIN) / (MAX - MIN)) * 100

// La regla del pH: de 4 a 9, con las zonas ácido, neutro y alcalino y una marca donde cae el suelo. Los cortes 6,5 y
// 7,5 son los mismos con los que la pantalla ya dice "ácido" o "alcalino".
export function ReglaPH({ ph }: { ph: number }) {
  const { t } = useI18n()
  const zonas = [
    { desde: MIN, hasta: ACIDO_HASTA, color: 'var(--semaforo-amarillo)', nombre: 'terreno_ph_acido' },
    { desde: ACIDO_HASTA, hasta: NEUTRO_HASTA, color: 'var(--semaforo-verde)', nombre: 'terreno_ph_neutro' },
    { desde: NEUTRO_HASTA, hasta: MAX, color: 'var(--agua)', nombre: 'terreno_ph_alcalino' },
  ]
  return (
    <div role="img" aria-label={t('terreno_ph_aria', { n: numero(ph, 1) })} style={{ position: 'relative', paddingTop: 16 }}>
      <div style={{ display: 'flex', height: 12, borderRadius: 6, overflow: 'hidden' }}>
        {zonas.map((z) => (
          <div key={z.nombre} style={{ width: `${pct(z.hasta) - pct(z.desde)}%`, background: z.color, opacity: 0.55 }} />
        ))}
      </div>
      <svg
        viewBox="0 0 20 16"
        width={20}
        height={16}
        aria-hidden="true"
        style={{ position: 'absolute', top: 0, left: `${pct(ph)}%`, transform: 'translateX(-50%)' }}
      >
        <path d="M2 2h16L10 14Z" fill="var(--carbon)" stroke="var(--blanco)" strokeWidth={1.5} strokeLinejoin="round" />
      </svg>
      <div aria-hidden="true" style={{ display: 'flex', marginTop: 2, fontSize: 'var(--fs-xs)', color: 'var(--texto-tenue)' }}>
        {zonas.map((z) => (
          <span key={z.nombre} style={{ width: `${pct(z.hasta) - pct(z.desde)}%`, textAlign: 'center' }}>
            {t(z.nombre)}
          </span>
        ))}
      </div>
    </div>
  )
}
