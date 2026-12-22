import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Screen, BarraSuperior, Titulo } from '../components/Screen'
import { Aviso } from '../components/Aviso'
import { Cuadro, Dato } from '../components/Cuadro'
import { DetalleClimaSuelo } from '../components/DetalleClimaSuelo'
import { MapaPredio } from '../components/MapaPredio'
import { SourceLink } from '../components/SourceLink'
import { Desplegable } from '../components/TablaDatos'
import { VocacionesPredio } from '../components/VocacionesPredio'
import { IconoAlerta, IconoUbicacion } from '../components/icons'
import { ApiError, ganadoHoy, listarCultivos, mensajeDeError, sitioParcela, verParcela, type DatosSitio, type LoteEvaluado, type ParcelaDetalle } from '../lib/api'
import { resumenClima } from '../lib/climaPredio'
import { nombreEspecie, nombreMes, numero, unirLista } from '../lib/formato'
import { usePredio } from '../state/PredioContext'
import { useI18n } from '../i18n'
import { tr } from '../i18n/dictionary'

const TONO_CAUCE = { muy_cerca: 'riesgo', cerca: 'precaucion', lejos: 'favorable' } as const
const CLAVE_CAUCE = { muy_cerca: 'terreno_cauce_muy_cerca', cerca: 'terreno_cauce_cerca', lejos: 'terreno_cauce_lejos_chip' } as const

// Mi campo abre con el predio: su mapa, sus cifras, para qué sirve y lo que ya tiene. Nada de esto está detrás de un menú.
export default function Campo() {
  const { t } = useI18n()
  const { idParcela } = usePredio()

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
  return <PredioALaVista key={idParcela} idParcela={idParcela} />
}

function PredioALaVista({ idParcela }: { idParcela: number }) {
  const { t } = useI18n()
  const [parcela, setParcela] = useState<ParcelaDetalle | null>(null)
  const [sitio, setSitio] = useState<DatosSitio | null>(null)
  const [sinClima, setSinClima] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [especies, setEspecies] = useState<string[] | null>(null)
  const [lotes, setLotes] = useState<LoteEvaluado[] | null>(null)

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
    // Lo que tiene el predio: si no llega, el cuadro igual lleva a su pantalla.
    listarCultivos(idParcela).then((r) => vigente && setEspecies([...new Set(r.cultivos.map((c) => c.especie))])).catch(() => {})
    ganadoHoy(idParcela).then((g) => vigente && setLotes(g.lotes)).catch(() => {})
    return () => {
      vigente = false
    }
  }, [idParcela])

  const clima = sitio ? resumenClima(sitio) : null
  const cauce = parcela?.cercania_cauce
  const lugar = parcela ? [parcela.region, parcela.pais].filter(Boolean).join(', ') : ''
  const falta = { valor: sitio ? t('terreno_sin_dato') : '—', palabra: true }
  const animales = lotes?.reduce((suma, l) => suma + l.n_animales, 0) ?? null
  const tiposGanado = [...new Set((lotes ?? []).map((l) => l.especie))]

  return (
    <Screen>
      <BarraSuperior />
      <Titulo
        sub={
          <>
            {parcela ? `${numero(parcela.hectareas, 2)} ha · ` : ''}
            <Link to="/terreno/parcelas" className="ps-enlace-toque">{t('parcelas_titulo')}</Link>
          </>
        }
      >
        {parcela?.nombre ?? t('campo_titulo')}
      </Titulo>

      <MapaPredio idParcela={idParcela} perimetro={parcela?.perimetro ?? null} />
      {error ? <Aviso tono="error" style={{ margin: 'var(--space-3) var(--space-4) 0' }}>{error}</Aviso> : null}

      <section aria-labelledby="clima-titulo" className="ps-pad-16" style={{ marginTop: 'var(--sep-seccion)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        <h2 id="clima-titulo" className="ps-h2">{t('campo_clima_agua')}</h2>
        {sinClima ? (
          <Link to="/terreno/preparando" className="ps-btn-secundario" style={{ textDecoration: 'none', padding: '0 var(--space-3)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)' }}>
            {t('inicio_reuniendo_clima')}
            <span style={{ color: 'var(--verde)' }}>{t('inicio_ver_avance')}</span>
          </Link>
        ) : null}
        <dl className="ps-grid-2" style={{ margin: 0 }}>
          {sinClima ? null : (
            <>
              <Dato rotulo={t('terreno_temperatura')} {...(clima?.masFrio && clima.masCalido ? { valor: t('terreno_periodo', { desde: `${numero(clima.masFrio.valor)}°`, hasta: `${numero(clima.masCalido.valor)}°` }) } : falta)} />
              <Dato rotulo={clima?.helada ? t('campo_minima', { mes: nombreMes(clima.helada.mes) }) : t('campo_minima_sin')} {...(clima?.helada ? { valor: `${numero(clima.helada.valor, 1)}°` } : falta)} />
              <Dato rotulo={t('campo_lluvia_anio')} {...(sitio?.lluvia_anual_mm != null ? { valor: <>{numero(sitio.lluvia_anual_mm)} <small>mm</small></> } : falta)} />
            </>
          )}
          <Dato
            rotulo={t('campo_cauce')}
            palabra
            tono={cauce?.clase ? TONO_CAUCE[cauce.clase] : 'neutro'}
            valor={cauce?.clase ? <>{cauce.clase === 'lejos' ? null : <IconoAlerta tamano={22} />}{t(CLAVE_CAUCE[cauce.clase])}</> : cauce ? t('terreno_sin_calcular') : '—'}
          />
        </dl>
        {cauce?.clase === 'muy_cerca' || cauce?.clase === 'cerca' ? <p className="ps-nota" style={{ margin: 0 }}>{t('campo_cauce_nota')}</p> : null}
        {sitio ? (
          <Desplegable boton titulo={t('campo_detalle')}>
            {cauce?.clase === 'muy_cerca' || cauce?.clase === 'cerca' ? (
              <span className="ps-cuerpo">
                {t('terreno_cauce_parte', { pct: numero(Math.round((cauce.clase === 'muy_cerca' ? cauce.parte_muy_cerca : cauce.parte_cerca)! * 100)), m: numero(cauce.umbrales_m[cauce.clase === 'muy_cerca' ? 0 : 1]) })}. {t('terreno_cauce_nota')}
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

      <VocacionesPredio idParcela={idParcela} />

      <section aria-labelledby="hay-titulo" className="ps-pad-16" style={{ marginTop: 'var(--sep-seccion)' }}>
        <h2 id="hay-titulo" className="ps-h2">{t('campo_lo_que_hay')}</h2>
        <nav aria-label={t('campo_lo_que_hay')} className="ps-grid-2" style={{ marginTop: 'var(--space-3)' }}>
          <Cuadro destino="/cultivo" valor={especies?.length ? numero(especies.length) : undefined} titulo={t('cultivo_titulo')} detalle={especies === null ? t('campo_cultivos_det') : especies.length ? unirLista(especies.map((e) => nombreEspecie(e))) : t('campo_cultivos_vacio')} />
          <Cuadro destino="/ganado" valor={animales ? numero(animales) : undefined} titulo={animales ? t(animales === 1 ? 'campo_animales_uno' : 'campo_animales') : t('ganado_titulo')} detalle={animales === null ? t('campo_ganado_det') : animales ? unirLista(tiposGanado.map((e) => t(`ganado_especie_${e}`))) : t('campo_ganado_vacio')} />
        </nav>
      </section>
    </Screen>
  )
}
