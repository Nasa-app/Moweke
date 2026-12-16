import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { Screen, BarraSuperior, Titulo } from '../components/Screen'
import { Cargando } from '../components/Cargando'
import { VistaSolViento } from '../components/VistaSolViento'
import { escenaPredio, mensajeDeError, type EscenaPredio } from '../lib/api'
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
  const actual = leido?.id === idParcela ? leido : null
  const escena = actual?.escena ?? null
  const error = actual?.error ?? null

  if (!idParcela) return <Navigate to="/terreno/perimetro" replace />
  return (
    <Screen>
      <BarraSuperior volverA="/terreno" />
      <Titulo sub={t('sol_sub')}>{t('sol_titulo')}</Titulo>
      <div style={{ margin: '12px 16px 0' }}>
        {error ? <p className="ps-nota">{error}</p>
          : !escena ? <Cargando texto={t('sol_cargando')} />
          : escena.disponible ? <VistaSolViento escena={escena} />
          : <p className="ps-nota">{t('sol_error')}</p>}
      </div>
    </Screen>
  )
}
