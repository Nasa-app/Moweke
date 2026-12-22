import { useSearchParams } from 'react-router-dom'
import { useI18n } from '../i18n'

// Arriba del panel de Mi campo: el predio completo o potrero por potrero.
export function SelectorVista({ vista }: { vista: 'todo' | 'potreros' }) {
  const { t } = useI18n()
  const [, setParametros] = useSearchParams()
  return (
    <div className="ps-pad-16" style={{ marginBottom: 'var(--space-4)' }}>
      <div role="group" aria-label={t('campo_vista_aria')} className="ps-grupo-pestanas" style={{ ['--columnas' as string]: 2 }}>
        {(['todo', 'potreros'] as const).map((v) => (
          <button key={v} type="button" aria-pressed={vista === v} className={`ps-pill ${vista === v ? 'activo' : ''}`} onClick={() => setParametros(v === 'todo' ? {} : { vista: v }, { replace: true, preventScrollReset: true })}>
            {t(`campo_vista_${v}`)}
          </button>
        ))}
      </div>
    </div>
  )
}
