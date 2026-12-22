import { useEffect, useMemo, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { Screen, BarraSuperior, Titulo } from '../components/Screen'
import { Cargando } from '../components/Cargando'
import { PanelSolViento } from '../components/PanelSolViento'
import { escenaPredio, mensajeDeError, sistemaHidrico, type EscenaPredio, type SistemaHidrico } from '../lib/api'
import { aguaLocal } from '../lib/escena3d'
import { useSeguimiento } from '../state/useSeguimiento'
import { useI18n } from '../i18n'

// Sol, viento y sombras sobre el terreno en 3D: para ver, sin números técnicos, dónde da el sol, dónde hay sombra y qué
// protegen los árboles del viento.
export default function SolViento() {
  const { t } = useI18n()
  const { idParcela } = useSeguimiento()
  const [leido, setLeido] = useState<{ id: number; escena?: EscenaPredio; error?: string } | null>(null)

  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    escenaPredio(idParcela)
      .then((escena) => { if (vigente) setLeido({ id: idParcela, escena }) })
      .catch((e: unknown) => { if (vigente) setLeido({ id: idParcela, error: mensajeDeError(e, t('sol_error')) }) })
    return () => { vigente = false }
  }, [idParcela, t])
  // El sistema hídrico va aparte: si falla, la vista sale igual, sin el botón del agua.
  const [hidrico, setHidrico] = useState<{ id: number; datos: SistemaHidrico } | null>(null)
  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    sistemaHidrico(idParcela).then((datos) => { if (vigente) setHidrico({ id: idParcela, datos }) }).catch(() => undefined)
    return () => { vigente = false }
  }, [idParcela])
  const actual = leido?.id === idParcela ? leido : null
  const escena = actual?.escena ?? null
  const error = actual?.error ?? null
  const agua = useMemo(
    () => (escena?.disponible && hidrico?.id === idParcela ? aguaLocal(hidrico.datos, escena.origen) : null),
    [escena, hidrico, idParcela])

  if (!idParcela) return <Navigate to="/terreno/perimetro" replace />
  return (
    <Screen>
      <BarraSuperior volverA="/planificar" />
      <Titulo sub={t('sol_sub')}>{t('sol_titulo')}</Titulo>
      <div style={{ margin: 'var(--space-3) var(--space-4) 0' }}>
        {error ? <p className="ps-nota">{error}</p>
          : !escena ? <Cargando texto={t('sol_cargando')} />
          : escena.disponible ? <PanelSolViento escena={escena} agua={agua} />
          : <p className="ps-nota">{t('sol_error')}</p>}
      </div>
    </Screen>
  )
}
