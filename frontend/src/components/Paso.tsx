import { useI18n } from '../i18n'

// En qué paso de la entrada va la persona, sobre el título.
export function Paso({ n, total = 3 }: { n: number; total?: number }) {
  const { t } = useI18n()
  return <p className="ps-pad-16 ps-detalle" style={{ margin: 'var(--space-3) 0 0' }}>{t('onb_paso', { n, total })}</p>
}
