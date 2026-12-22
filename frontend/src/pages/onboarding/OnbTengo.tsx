import { useCallback, useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Screen, BarraSuperior } from '../../components/Screen'
import { Fila, Principal } from '../../components/Accion'
import { Aviso } from '../../components/Aviso'
import { BuscadorEspecies } from '../../components/BuscadorEspecies'
import { FormularioLote } from '../../components/FormularioLote'
import { Paso } from '../../components/Paso'
import { listarCultivos, type Cultivo } from '../../lib/api'
import { nombreEspecie } from '../../lib/formato'
import { nombreLote } from '../../lib/potreros'
import { useGanado } from '../../state/useGanado'
import { usePredio } from '../../state/PredioContext'
import { useI18n } from '../../i18n'

// Tercer paso de la entrada: si ya hay cultivos o animales, se ingresan aquí. Nada es obligatorio: quien no tiene sigue a
// Hoy. Hoy vuelve a traer aquí mientras el campo esté vacío.
export default function OnbTengo() {
  const { t } = useI18n()
  const { idParcela, setCultivoActivo } = usePredio()
  const { datos: ganado, error: errorGanado, recargar: recargarGanado } = useGanado(idParcela)
  const [cultivos, setCultivos] = useState<Cultivo[] | null>(null)
  const [errorCultivos, setErrorCultivos] = useState(false)
  const [agregando, setAgregando] = useState<'cultivo' | 'lote' | null>(null)

  const leerCultivos = useCallback(() => {
    if (!idParcela) return
    listarCultivos(idParcela)
      .then((r) => {
        setCultivos(r.cultivos)
        setErrorCultivos(false)
      })
      .catch(() => setErrorCultivos(true))
  }, [idParcela])
  useEffect(leerCultivos, [leerCultivos])

  if (!idParcela) return <Navigate to="/terreno/perimetro?desde=onboarding" replace />

  const especies = [...new Set((cultivos ?? []).map((c) => nombreEspecie(c.especie)))]
  const lotes = (ganado?.lotes ?? []).map(nombreLote)
  const resumen = (nombres: string[], cargando: boolean, fallo: boolean) =>
    nombres.join(', ') || t(fallo ? 'onb_tengo_error' : cargando ? 'cargando' : 'onb_tengo_ninguno')

  return (
    <Screen>
      <BarraSuperior volverA="/onboarding/potencial" />
      <Paso n={3} />
      {agregando === 'cultivo' ? (
        <>
          <BuscadorEspecies idParcela={idParcela} onAgregada={(id, especie) => { setCultivoActivo(id, especie); setAgregando(null); leerCultivos() }} />
          <div className="ps-pad-16" style={{ marginTop: 'var(--space-4)' }}>
            <button type="button" className="ps-btn-secundario" style={{ width: '100%' }} onClick={() => setAgregando(null)}>{t('buscador_cancelar')}</button>
          </div>
        </>
      ) : agregando === 'lote' ? (
        <FormularioLote
          idParcela={idParcela}
          lote={null}
          onCancelar={() => setAgregando(null)}
          onGuardado={(seguir) => { if (!seguir) setAgregando(null); recargarGanado() }}
          onQuitado={() => setAgregando(null)}
        />
      ) : (
        <>
          <Principal titulo={t('onb_tengo_titulo')} detalle={t('onb_tengo_detalle')} />
          <ul className="ps-filas ps-pad-16" style={{ marginTop: 'var(--space-4)' }}>
            <Fila titulo={t('nav_cultivos')} detalle={resumen(especies, cultivos === null, errorCultivos)}>
              <button type="button" className="ps-btn-secundario" aria-label={t('buscador_titulo')} onClick={() => setAgregando('cultivo')}>{t('onb_tengo_agregar')}</button>
            </Fila>
            <Fila titulo={t('nav_animales')} detalle={resumen(lotes, ganado === null, errorGanado !== null)}>
              <button type="button" className="ps-btn-secundario" aria-label={t('ganado_agregar')} onClick={() => setAgregando('lote')}>{t('onb_tengo_agregar')}</button>
            </Fila>
          </ul>
          {errorCultivos || errorGanado ? <Aviso tono="error" style={{ margin: 'var(--space-4) var(--space-4) 0' }}>{t('onb_tengo_error_detalle')}</Aviso> : null}
          <div style={{ marginTop: 'auto', padding: 'var(--space-6) var(--space-4)' }}>
            <Link to="/hoy" className="ps-btn">{t('onb_ir_a_hoy')}</Link>
          </div>
        </>
      )}
    </Screen>
  )
}
