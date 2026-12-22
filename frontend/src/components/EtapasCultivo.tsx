import type { Fenologia } from '../lib/api'
import { fechaCorta, nombreClave } from '../lib/formato'
import { useI18n } from '../i18n'

const POR_FILA = 4

// Las etapas del cultivo con su fecha: llenas las que ya pasaron. El título dice la que viene.
export function EtapasCultivo({ fenologia }: { fenologia: Fenologia }) {
  const { t } = useI18n()
  const { hoy, horizontes } = fenologia
  const etapas = [{ etapa: 'siembra', fecha: fenologia.siembra as string | null, horizonte: null, confirmada: false }, ...fenologia.etapas]
  const proxima = etapas.find((e) => e.fecha !== null && e.fecha > hoy)
  const columnas = etapas.length > POR_FILA ? Math.min(POR_FILA, Math.ceil(etapas.length / 2)) : etapas.length
  return (
    <section aria-labelledby="etapas-titulo" className="ps-pad-16" style={{ marginTop: 'var(--sep-seccion)' }}>
      <h2 id="etapas-titulo" className="ps-h2">
        {proxima ? t('cultivo_proxima', { etapa: nombreClave(proxima.etapa), fecha: fechaCorta(proxima.fecha) }) : t('main_ciclo_completo')}
      </h2>
      <ol className="ps-etapas-linea" style={{ ['--columnas' as string]: columnas }}>
        {etapas.map((e) => (
          <li key={e.etapa} className={e.fecha !== null && e.fecha <= hoy ? 'pasada' : undefined} aria-current={e === proxima ? 'step' : undefined}>
            <b>{nombreClave(e.etapa)}</b>
            <span>{e.fecha ? fechaCorta(e.fecha) : t('main_sin_fecha')}</span>
            {e.confirmada ? <span className="ps-hecho">{t('main_etapa_reportada')}</span> : null}
          </li>
        ))}
      </ol>
      <p className="ps-lectura" style={{ margin: 'var(--space-2) 0 0' }}>
        {fenologia.calendario_aproximado ? t('main_calendario_aproximado') : t('main_horizontes', { obs: fechaCorta(horizontes.observado_hasta), pron: fechaCorta(horizontes.pronostico_hasta) })}
      </p>
    </section>
  )
}
