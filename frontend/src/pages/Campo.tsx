import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Screen, BarraSuperior, Titulo } from '../components/Screen'
import { Aviso } from '../components/Aviso'
import { Chip } from '../components/Chip'
import { Cuadro } from '../components/Cuadro'
import { DetalleClimaSuelo } from '../components/DetalleClimaSuelo'
import { MapaPredio } from '../components/MapaPredio'
import { SourceLink } from '../components/SourceLink'
import { Desplegable, TablaDatos } from '../components/TablaDatos'
import { VocacionesPredio } from '../components/VocacionesPredio'
import { IconoCultivos, IconoUbicacion, IconoVaca } from '../components/icons'
import { ApiError, ganadoHoy, listarCultivos, mensajeDeError, sitioParcela, verParcela, type DatosSitio, type ParcelaDetalle } from '../lib/api'
import { fuenteClima, periodoClima, resumenClima } from '../lib/climaPredio'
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
        <p className="ps-pad ps-cuerpo" style={{ margin: 'var(--space-3) 0 0 0' }}>{t('inicio_sin_parcela_titulo')}.</p>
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
  const [animales, setAnimales] = useState<number | null>(null)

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
    ganadoHoy(idParcela).then((g) => vigente && setAnimales(g.lotes.reduce((suma, l) => suma + l.n_animales, 0))).catch(() => {})
    return () => {
      vigente = false
    }
  }, [idParcela])

  const clima = sitio ? resumenClima(sitio) : null
  const cauce = parcela?.cercania_cauce
  const lugar = parcela ? [parcela.region, parcela.pais].filter(Boolean).join(', ') : ''
  const sinDato = sitio ? t('terreno_sin_dato') : '—'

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

      <section aria-label={t('terreno_medido')} className="ps-card" style={{ margin: 'var(--space-3) var(--space-4) 0', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
        {sinClima ? (
          <Link to="/terreno/preparando" style={{ textDecoration: 'none', color: 'var(--carbon)', display: 'flex', alignItems: 'center', gap: 'var(--space-3)', minHeight: 'var(--toque-min)' }}>
            <span style={{ flex: 1, fontSize: 'var(--fs-md)', fontWeight: 700 }}>{t('inicio_reuniendo_clima')}</span>
            <span style={{ fontSize: 'var(--fs-md)', fontWeight: 700, color: 'var(--verde)' }}>{t('inicio_ver_avance')}</span>
          </Link>
        ) : null}
        <TablaDatos
          filas={[
            ...(sinClima
              ? []
              : ([
                  [t('terreno_temperatura'), clima?.masFrio && clima.masCalido ? t('terreno_periodo', { desde: `${numero(clima.masFrio.valor)}°`, hasta: `${numero(clima.masCalido.valor)}°` }) : sinDato],
                  [t('campo_noche_fria'), clima?.helada ? t('campo_noche_fria_valor', { t: numero(clima.helada.valor, 1), mes: nombreMes(clima.helada.mes) }) : sinDato],
                  [t('campo_lluvia_anio'), sitio?.lluvia_anual_mm != null ? `${numero(sitio.lluvia_anual_mm)} mm` : sinDato],
                ] as [string, string][])),
            [t('terreno_cauce_titulo'), cauce?.clase ? <Chip key="cauce" tono={TONO_CAUCE[cauce.clase]}>{t(CLAVE_CAUCE[cauce.clase])}</Chip> : cauce ? t('terreno_sin_calcular') : '—'],
          ]}
        />
        {cauce?.clase === 'muy_cerca' || cauce?.clase === 'cerca' ? (
          <p className="ps-nota" style={{ margin: 0 }}>
            {t('terreno_cauce_parte', { pct: numero(Math.round((cauce.clase === 'muy_cerca' ? cauce.parte_muy_cerca : cauce.parte_cerca)! * 100)), m: numero(cauce.umbrales_m[cauce.clase === 'muy_cerca' ? 0 : 1]) })}. {t('terreno_cauce_nota')}
          </p>
        ) : null}
        {sitio?.fuente_clima === 'power' ? <p className="ps-nota" style={{ margin: 0 }}>{t('terreno_clima_global')}</p> : null}
        {sitio ? <SourceLink>{`${fuenteClima(sitio)} · ${periodoClima(sitio)}`}</SourceLink> : null}
        {sitio ? (
          <Desplegable titulo={t('campo_detalle')}>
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

      <h2 className="ps-h2 ps-pad" style={{ margin: 'var(--space-5) 0 0 0' }}>{t('campo_lo_que_hay')}</h2>
      <nav aria-label={t('campo_lo_que_hay')} className="ps-pad-16 ps-grid-2" style={{ marginTop: 'var(--space-3)' }}>
        <Cuadro variante="boton" destino="/cultivo" icono={<IconoCultivos tamano={26} />} titulo={t('cultivo_titulo')} detalle={especies === null ? t('campo_cultivos_det') : especies.length ? unirLista(especies.map((e) => nombreEspecie(e))) : t('campo_cultivos_vacio')} />
        <Cuadro variante="boton" destino="/ganado" icono={<IconoVaca tamano={26} />} titulo={t('ganado_titulo')} detalle={animales === null ? t('campo_ganado_det') : animales ? t(animales === 1 ? 'campo_animales_uno' : 'campo_animales', { n: numero(animales) }) : t('campo_ganado_vacio')} />
      </nav>
    </Screen>
  )
}
