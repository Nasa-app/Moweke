import { Screen } from './Screen'
import { Cargando } from './Cargando'
import { useI18n } from '../i18n'

// Pantalla de espera mientras llega la sesión o el código de la pantalla: sin ella el móvil lento ve la página en blanco.
export function PantallaCargando() {
  const { t } = useI18n()
  return (
    <Screen sinMenu>
      <div className="ps-pad-16" style={{ marginTop: 96 }}>
        <Cargando texto={t('cargando')} />
      </div>
    </Screen>
  )
}
