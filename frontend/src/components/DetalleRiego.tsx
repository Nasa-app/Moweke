import type { Riego } from '../lib/api'
import { diasEntre, fechaCorta, numero } from '../lib/formato'
import { haceDias } from '../lib/temporalidad'
import { useI18n } from '../i18n'
import { DeDondeSale } from './DeDondeSale'

// Con qué se calculó cuándo regar: el agua que queda, la lluvia y la humedad de estos días. Es una estimación con el clima
// y el suelo del predio, no una medición. La tarea y su botón van arriba, en Cultivos.
export function DetalleRiego({ riego: r, hoy }: { riego: Riego; hoy: string }) {
  const { t } = useI18n()
  if (!r.disponible || !('agua_pct' in r)) return null
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
      <h3 id="riego" className="ps-h2">{t('riego_titulo')}</h3>
      <span className="ps-cuerpo">
        {t('riego_agua')}: {r.agua_pct}% · {t('riego_umbral')} {r.umbral_pct}%
        {r.ultimo_riego ? ` · ${t('riego_ultimo')}: ${fechaCorta(r.ultimo_riego)}` : ''}
      </span>
      {r.lluvia_reciente ? (
        <span className="ps-cuerpo">
          {r.lluvia_reciente.dias_con_dato < Math.ceil(r.lluvia_reciente.dias / 2)
            ? t('riego_lluvia_sin_datos')
            : !r.lluvia_reciente.ultima_lluvia
              ? t('riego_no_llovio', { dias: r.lluvia_reciente.dias })
              : t('riego_llovio', { total: numero(r.lluvia_reciente.total_mm, 1), dias: r.lluvia_reciente.dias, cuando: haceDias(r.lluvia_reciente.ultima_lluvia.hace_dias), mm: numero(r.lluvia_reciente.ultima_lluvia.mm, 1) })}
        </span>
      ) : null}
      {r.humedad_suelo_nasa ? (
        <span style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
          <span className="ps-chip ps-chip-clima" style={{ flexShrink: 0 }}>NASA</span>
          <span className="ps-cuerpo">
            {t('riego_humedad_nasa', { cuando: haceDias(diasEntre(r.humedad_suelo_nasa.fecha, hoy)), pct: Math.round(r.humedad_suelo_nasa.zona_raices * 100) })}
          </span>
        </span>
      ) : null}
      <DeDondeSale>
        <p style={{ margin: 0 }}>
          {t('riego_estimacion')}
          {r.suelo_medido ? '' : t('riego_suelo_promedio')}
        </p>
        <p style={{ margin: 'var(--space-2) 0 0' }}>
          {t('riego_fuente_lluvia')}
          {r.humedad_suelo_nasa ? t('riego_fuente_humedad', { km: r.humedad_suelo_nasa.resolucion_km, n: diasEntre(r.humedad_suelo_nasa.fecha, hoy) }) : ''}
        </p>
      </DeDondeSale>
    </div>
  )
}
