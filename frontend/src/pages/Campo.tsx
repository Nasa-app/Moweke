import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Screen, BarraSuperior, Titulo } from '../components/Screen'
import { Aviso } from '../components/Aviso'
import { Dato } from '../components/Cuadro'
import { DetalleClimaSuelo } from '../components/DetalleClimaSuelo'
import { MapaPredio } from '../components/MapaPredio'
import { PotrerosCampo } from '../components/PotrerosCampo'
import { SelectorVista } from '../components/SelectorVista'
import { SourceLink } from '../components/SourceLink'
import { Desplegable } from '../components/TablaDatos'
import { VocacionesPredio } from '../components/VocacionesPredio'
import { IconoUbicacion } from '../components/icons'
import { ApiError, mensajeDeError, sitioParcela, verParcela, type DatosSitio, type ParcelaDetalle } from '../lib/api'
import { resumenClima } from '../lib/climaPredio'
import { nombreMes, numero } from '../lib/formato'
import { usePotreros } from '../state/usePotreros'
import { usePredio } from '../state/PredioContext'
import { useI18n } from '../i18n'
import { tr } from '../i18n/dictionary'

// Mi campo abre con el análisis del predio completo: el mapa como base y, sobre él, qué muestra, para qué sirve y su
// clima. Potreros (`?vista=potreros`) muestra lo mismo por partes. La acción principal es dibujarlos y, ya dibujados, pasar a
// mejorar el campo.
export default function Campo() {
  const { t } = useI18n()
  const { idParcela } = usePredio()
  const [parametros] = useSearchParams()

  if (!idParcela) {
    return (
      <Screen>
        <BarraSuperior />
        <Titulo>{t('campo_titulo')}</Titulo>
        <p className="ps-pad ps-cuerpo" style={{ margin: 'var(--space-3) 0 0' }}>{t('inicio_sin_parcela_titulo')}.</p>
        <div className="ps-pad-16" style={{ marginTop: 'var(--space-4)' }}>
          <Link to="/terreno/perimetro" className="ps-btn" style={{ gap: 8 }}>
            <IconoUbicacion stroke="var(--blanco)" />
            {t('inicio_sin_parcela_link')}
          </Link>
        </div>
      </Screen>
    )
  }
  if (parametros.get('vista') === 'potreros') return <PotrerosCampo key={idParcela} idParcela={idParcela} />
  return <PredioALaVista key={idParcela} idParcela={idParcela} />
}

function PredioALaVista({ idParcela }: { idParcela: number }) {
  const { t } = useI18n()
  const [parcela, setParcela] = useState<ParcelaDetalle | null>(null)
  const [sitio, setSitio] = useState<DatosSitio | null>(null)
  const [sinClima, setSinClima] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { potreros } = usePotreros(idParcela)

  useEffect(() => {
    let vigente = true
    const fallo = (err: unknown) => {
      if (vigente) setError(mensajeDeError(err, tr('terreno_error_cargar')))
    }
    verParcela(idParcela).then((p) => vigente && setParcela(p)).catch(fallo)
    sitioParcela(idParcela)
      .then((r) => vigente && setSitio(r.datos_sitio))
      .catch((err) => {
        if (!(err instanceof ApiError && err.status === 409)) fallo(err)
        else if (vigente) setSinClima(true)
      })
    return () => {
      vigente = false
    }
  }, [idParcela])

  const clima = sitio ? resumenClima(sitio) : null
  const cauce = parcela?.cercania_cauce
  const lugar = parcela ? [parcela.region, parcela.pais].filter(Boolean).join(', ') : ''
  const falta = { valor: sitio ? t('terreno_sin_dato') : '—', palabra: true }

  const cerca = cauce?.clase === 'muy_cerca' || cauce?.clase === 'cerca' ? cauce.clase : null

  return (
    <Screen>
      <MapaPredio
        idParcela={idParcela}
        perimetro={parcela?.perimetro ?? null}
        nombre={parcela?.nombre ?? t('campo_titulo')}
        cauce={cauce}
        vista={<SelectorVista vista="todo" />}
        detalle={
          <>
            {parcela ? `${numero(parcela.hectareas, 1)} ha · ` : ''}
            <Link to="/terreno/parcelas" className="ps-enlace-toque">{t('parcelas_titulo')}</Link>
          </>
        }
      >
        {error ? <Aviso tono="error" style={{ margin: 'var(--space-3) var(--space-4) 0' }}>{error}</Aviso> : null}

        <VocacionesPredio idParcela={idParcela} />

        <section aria-labelledby="clima-titulo" className="ps-pad-16" style={{ marginTop: 'var(--sep-seccion)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <h2 id="clima-titulo" className="ps-h2">{t('campo_clima_agua')}</h2>
          {sinClima ? (
            <Link to="/terreno/preparando" className="ps-btn-secundario">{t('inicio_reuniendo_clima')}</Link>
          ) : (
            <dl className="ps-tira">
              <Dato rotulo={t('campo_temperatura')} {...(clima?.masFrio && clima.masCalido ? { valor: t('campo_rango', { desde: numero(clima.masFrio.valor), hasta: numero(clima.masCalido.valor) }) } : falta)} />
              <Dato rotulo={clima?.helada ? t('campo_minima', { mes: nombreMes(clima.helada.mes).slice(0, 3) }) : t('campo_minima_sin')} {...(clima?.helada ? { valor: `${numero(clima.helada.valor, 1)}°` } : falta)} />
              <Dato rotulo={t('campo_lluvia_anio')} {...(sitio?.lluvia_anual_mm != null ? { valor: numero(sitio.lluvia_anual_mm) } : falta)} />
            </dl>
          )}
          {cerca ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}><b>{t(`cauce_conclusion_${cerca}`)}.</b> {t('campo_cauce_nota')}</Aviso> : null}
          {sitio ? (
            <Desplegable boton titulo={t('campo_detalle')}>
              {cauce && cerca ? (
                <span className="ps-cuerpo">
                  {t('terreno_cauce_parte', { pct: numero(Math.round((cerca === 'muy_cerca' ? cauce.parte_muy_cerca : cauce.parte_cerca)! * 100)), m: numero(cauce.umbrales_m[cerca === 'muy_cerca' ? 0 : 1]) })}. {t('terreno_cauce_nota')}
                </span>
              ) : null}
              {sitio.fuente_clima === 'power' ? <span className="ps-cuerpo">{t('terreno_clima_global')}</span> : null}
              <DetalleClimaSuelo sitio={sitio} pasadas={parcela?.curva_satelital.ventanas_con_pasada_pct} />
              {lugar && parcela ? (
                <>
                  <span className="ps-cuerpo">{[lugar, parcela.altitud_msnm !== null ? t('terreno_msnm', { n: numero(parcela.altitud_msnm) }) : null].filter(Boolean).join(' · ')}</span>
                  <SourceLink>{t('terreno_ubicacion_osm')}</SourceLink>
                </>
              ) : null}
            </Desplegable>
          ) : null}
        </section>

        <div className="ps-pad-16" style={{ marginTop: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {potreros?.length === 0 ? <Link to="/campo/potrero/nuevo" className="ps-btn">{t('potreros_dibujar')}</Link> : null}
          <div className="ps-acciones">
            <Link to="/planificar" className={potreros?.length === 0 ? 'ps-btn-secundario' : 'ps-btn'}>{t('campo_mejorar')}</Link>
            <Link to="/historial" className="ps-btn-secundario">{t('historial_titulo')}</Link>
          </div>
        </div>
      </MapaPredio>
    </Screen>
  )
}
