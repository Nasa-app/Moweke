import { useId } from 'react'
import { guardarBorrador } from '../lib/comunas'
import { useI18n } from '../i18n'
import { Aviso } from './Aviso'

export const ID_CASILLA_ACEPTO = 'casilla-acepto'

// Permiso para guardar la ubicación del predio. `falta` se enciende al intentar seguir sin marcarla.
export function CasillaAcepto({ acepto, falta, onCambio }: { acepto: boolean; falta: boolean; onCambio: (acepto: boolean) => void }) {
  const { t } = useI18n()
  const idError = useId()
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 48, padding: '0 12px', borderRadius: 'var(--radius-control)', border: `2px solid var(${falta ? '--riesgo-texto' : '--borde-control'})`, background: 'var(--blanco)', cursor: 'pointer' }}>
        <input
          id={ID_CASILLA_ACEPTO}
          type="checkbox"
          checked={acepto}
          aria-required="true"
          aria-invalid={falta}
          aria-describedby={falta ? idError : undefined}
          onChange={(e) => {
            guardarBorrador({ acepto: e.target.checked })
            onCambio(e.target.checked)
          }}
          style={{ width: 24, height: 24, flex: 'none', accentColor: 'var(--verde)' }}
        />
        <span style={{ flex: 1, fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' }}>{t('onb_acepto')}</span>
      </label>
      {falta ? <div id={idError}><Aviso tono="error" style={{ margin: 0 }}>{t('onb_acepto_falta')}</Aviso></div> : null}
    </div>
  )
}
