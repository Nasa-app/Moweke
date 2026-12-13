import { useEffect, useState } from 'react'
import { aguaTemporada, type AguaTemporada, type CifrasTemporada } from '../lib/api'
import { fechaCorta, numero } from '../lib/formato'
import { useI18n } from '../i18n'

function Columna({ titulo, c }: { titulo: string; c: CifrasTemporada }) {
  const { t } = useI18n()
  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
      <span className="ps-contexto">{titulo}</span>
      <span className="ps-detalle">{t('agua_balance', { etc: numero(c.etc_mm), lluvia: numero(c.lluvia_efectiva_mm), riego: numero(c.bruta_mm) })}</span>
      <span style={{ fontSize: 18, fontWeight: 800 }}>{t('agua_acumular_l_m2', { l: numero(c.acumular_l_m2) })}</span>
      <span className="ps-detalle">{t('agua_acumular', { m3: numero(c.volumen_acumular_m3) })}</span>
    </div>
  )
}

// Agua de riego de la siembra a la cosecha (año normal y seco) y el riego de las próximas semanas con el pronóstico.
export function TarjetaAguaTemporada({ idCultivo }: { idCultivo: number }) {
  const { t } = useI18n()
  const [datos, setDatos] = useState<AguaTemporada | null>(null)

  useEffect(() => {
    let vigente = true
    aguaTemporada(idCultivo).then((d) => vigente && setDatos(d)).catch(() => vigente && setDatos(null))
    return () => { vigente = false }
  }, [idCultivo])

  if (!datos) return null
  const h = datos.historico
  const cal = datos.calendario
  return (
    <section className="ps-card" aria-labelledby="agua-titulo" style={{ margin: '14px 16px 0 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h2 id="agua-titulo" style={{ margin: 0, fontSize: 21, fontWeight: 800 }}>{t('agua_titulo')}</h2>
      {h.disponible ? (
        <div style={{ display: 'flex', gap: 12 }}>
          <Columna titulo={t('agua_normal')} c={h.normal} />
          <Columna titulo={t('agua_seco')} c={h.seco} />
        </div>
      ) : (
        <span className="ps-detalle">{t('agua_pocos_anios', { n: h.anios, min: h.minimo })}</span>
      )}
      {cal.disponible && cal.semanas.length ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span className="ps-contexto">{t('agua_semanas')}</span>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {cal.semanas.map((s) => (
              <li key={s.semana} className="ps-detalle">
                {t('agua_semana', { fecha: fechaCorta(s.semana) })}:{' '}
                {s.riegos.length ? t('agua_semana_riegos', { mm: numero(s.bruta_mm), fechas: s.riegos.map((r) => fechaCorta(r.fecha)).join(', ') }) : t('agua_semana_sin')}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {h.disponible ? <span className="ps-nota">{t('agua_nota', { n: h.anios, ef: Math.round(datos.eficiencia * 100) })}</span> : null}
    </section>
  )
}
