import { useI18n } from '../../i18n'
import { numero } from '../../lib/formato'

const ESCALA_MM = 500

// El agua que guarda el suelo como un vaso que se llena. La escala (0 a 500 litros por m²) es de la pantalla, no una
// norma: solo sirve para comparar un suelo con otro, y un suelo que pasa de 500 llena el vaso.
// Con `fraccion` (0 a 1) el vaso muestra cuánto queda de algo, por ejemplo el agua útil en la zona de raíces.
export function VasoAgua({ mm, fraccion, ariaLabel }: { mm: number; fraccion?: number; ariaLabel?: string }) {
  const { t } = useI18n()
  const lleno = Math.min(Math.max(fraccion ?? mm / ESCALA_MM, 0), 1)
  const alto = 62
  const nivel = alto * lleno
  return (
    <svg viewBox="0 0 44 76" width={44} height={76} role="img" aria-label={ariaLabel ?? t('terreno_agua_aria', { n: numero(mm) })} style={{ flex: 'none' }}>
      <clipPath id="vaso-agua">
        <path d="M6 6h32l-3 62a4 4 0 0 1-4 4H13a4 4 0 0 1-4-4Z" />
      </clipPath>
      <path d="M6 6h32l-3 62a4 4 0 0 1-4 4H13a4 4 0 0 1-4-4Z" fill="var(--hundido)" />
      <rect x={0} y={70 - nivel} width={44} height={nivel + 2} fill="var(--agua)" opacity={0.85} clipPath="url(#vaso-agua)" />
      <path d="M6 6h32l-3 62a4 4 0 0 1-4 4H13a4 4 0 0 1-4-4Z" fill="none" stroke="var(--carbon)" strokeWidth={2.5} strokeLinejoin="round" />
    </svg>
  )
}
