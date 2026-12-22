import { Navigate } from 'react-router-dom'
import { Screen, BarraSuperior, Titulo } from '../components/Screen'
import { TarjetaAguaTemporada } from '../components/TarjetaAguaTemporada'
import { TarjetaDesague } from '../components/TarjetaDesague'
import { TarjetaSistemaHidrico } from '../components/TarjetaSistemaHidrico'
import { useSeguimiento } from '../state/useSeguimiento'
import { useI18n } from '../i18n'

// Agua del predio: lo que se diseña una vez (estanque, surcos, canal de desagüe). En Hoy quedan solo las franjas.
export default function AguaPredio() {
  const { t } = useI18n()
  const { idParcela, activo } = useSeguimiento()
  if (!idParcela) return <Navigate to="/terreno/perimetro" replace />
  return (
    <Screen>
      <BarraSuperior volverA="/planificar" />
      <Titulo sub={t('agua_predio_sub')}>{t('agua_predio_titulo')}</Titulo>
      {activo ? <TarjetaAguaTemporada idCultivo={activo.id} /> : <p className="ps-nota" style={{ margin: 'var(--space-3) var(--space-4) 0' }}>{t('agua_predio_sin_cultivo')}</p>}
      <TarjetaDesague idParcela={idParcela} />
      <TarjetaSistemaHidrico key={idParcela} idParcela={idParcela} />
    </Screen>
  )
}
