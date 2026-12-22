import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Screen, BarraSuperior } from '../../components/Screen'
import { Principal } from '../../components/Accion'
import { Aviso } from '../../components/Aviso'
import { Cargando } from '../../components/Cargando'
import { Paso } from '../../components/Paso'
import { NivelesVocacion } from '../../components/VocacionesPredio'
import { CATEGORIAS_COMIDA, candidatasSiembra, type Candidata } from '../../lib/api'
import { aPorcentaje, nombreEspecie } from '../../lib/formato'
import { mejoresUsos } from '../../lib/vocaciones'
import { usePredio } from '../../state/PredioContext'
import { useVocaciones } from '../../state/useVocaciones'
import { useI18n } from '../../i18n'

const MEJORES = 3

// Segundo paso de la entrada: recién dibujado el campo, para qué sirve y qué se da mejor en él. El clima puede tardar unos
// minutos: la pantalla lo espera sola y nunca impide seguir.
export default function OnbPotencial() {
  const { t } = useI18n()
  const { idParcela } = usePredio()
  const estado = useVocaciones(idParcela, true)
  const datos = estado?.datos ?? null
  const hayDatos = datos !== null
  const [mejores, setMejores] = useState<Candidata[] | null>(null)

  useEffect(() => {
    if (!idParcela || !hayDatos) return
    let vigente = true
    candidatasSiembra(idParcela, { categorias: CATEGORIAS_COMIDA, limite: MEJORES })
      .then((r) => vigente && setMejores(r.candidatas.filter((c) => c.apta).slice(0, MEJORES)))
      .catch(() => vigente && setMejores([]))
    return () => {
      vigente = false
    }
  }, [idParcela, hayDatos])

  if (!idParcela) return <Navigate to="/terreno/perimetro?desde=onboarding" replace />

  const mejor = mejoresUsos(datos?.vocaciones ?? [])
  const usos = mejor?.usos.map((u) => t(`voc_${u}`).toLowerCase()) ?? []
  const conclusion = mejor
    ? t(`onb_potencial_${mejor.nivel}`, { usos: usos.length > 1 ? t('onb_potencial_y', { varios: usos.slice(0, -1).join(', '), ultimo: usos[usos.length - 1] }) : usos[0] })
    : t('onb_potencial_titulo')

  return (
    <Screen>
      <BarraSuperior fijo volverA="/" />
      <Paso n={2} />
      {datos ? (
        <>
          <Principal titulo={conclusion} detalle={t('onb_potencial_toca')} />
          <div className="ps-pad-16" style={{ marginTop: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            <NivelesVocacion vocaciones={datos.vocaciones} enlaces={false} />
            {datos.faltan.length ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('voc_falta_info')}</Aviso> : null}
          </div>
          <section aria-labelledby="mejores" className="ps-pad-16" style={{ marginTop: 'var(--sep-seccion)' }}>
            <h2 id="mejores" className="ps-h2">{t('onb_potencial_cultivos')}</h2>
            {mejores === null ? <Cargando compacto texto={t('especies_buscando')} /> : null}
            {mejores?.length === 0 ? <p className="ps-cuerpo" style={{ margin: 'var(--space-2) 0 0' }}>{t('onb_potencial_sin_especies')}</p> : null}
            {mejores?.length ? (
              <ul className="ps-filas">
                {mejores.map((c) => (
                  <li key={c.especie} className="ps-fila">
                    <div><b>{nombreEspecie(c.especie, c)}</b></div>
                    <span className="ps-cuerpo">{t('especies_pct_compatible', { n: aPorcentaje(c.puntaje) })}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        </>
      ) : (
        <>
          <Principal titulo={t('onb_potencial_titulo')} detalle={estado?.fallo === 'error' ? undefined : t('onb_potencial_espera')} />
          <div className="ps-pad-16" style={{ marginTop: 'var(--space-4)' }}>
            {estado?.fallo === 'error' ? <Aviso tono="error" style={{ margin: 0 }}>{t('voc_error')}</Aviso> : <Cargando texto={t('preparando_reuniendo_clima')} />}
          </div>
        </>
      )}
      <div style={{ marginTop: 'auto', padding: 'var(--space-6) var(--space-4)' }}>
        <Link to="/onboarding/tengo" className="ps-btn">{t(datos ? 'seguir' : 'onb_potencial_mientras')}</Link>
      </div>
    </Screen>
  )
}
