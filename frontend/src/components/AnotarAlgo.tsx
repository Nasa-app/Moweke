import { useState } from 'react'
import { useI18n } from '../i18n'
import { Cuadro } from './Cuadro'

// "Anotar algo" y, al tocarlo, qué se puede anotar. Es el botón lleno solo en Historial; en Hoy manda la tarea.
export function AnotarAlgo({ cultivos, principal = false }: { cultivos: number; principal?: boolean }) {
  const { t } = useI18n()
  const [abierto, setAbierto] = useState(false)
  return (
    <section className="ps-pad-16" style={{ marginTop: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      <button type="button" className={principal ? 'ps-btn' : 'ps-btn-secundario'} aria-expanded={abierto} onClick={() => setAbierto(!abierto)}>{t('hoy_anotar_algo')}</button>
      {abierto ? (
        <div className={principal ? 'ps-grid-2' : 'ps-grid-3'}>
          {cultivos ? <Cuadro destino={cultivos === 1 ? '/reportar' : '/cultivo'} titulo={t('hoy_anotar_etapa')} /> : null}
          {cultivos ? <Cuadro destino="/cultivo#labor" titulo={t('hoy_anotar_labor')} /> : null}
          {principal ? <Cuadro destino="/cultivo#buscador-especies" titulo={t('hoy_anotar_siembra')} /> : null}
          <Cuadro destino="/reportar/observacion" titulo={t('hoy_anotar_senal')} />
        </div>
      ) : null}
    </section>
  )
}
