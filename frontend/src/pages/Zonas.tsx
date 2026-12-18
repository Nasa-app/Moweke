import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Chip } from '../components/Chip'
import { Screen, BarraSuperior, Titulo } from '../components/Screen'
import { MapaCeldas } from '../components/Mapa'
import { mapaParcela, mensajeDeError, sistemaHidrico, verParcela, type SistemaHidrico, type CapaMapa, type CeldaMapa, type MapaPredio, type Poligono } from '../lib/api'
import { COLORES_NDVI, DOMINIO_NDVI, colorDeToken, colorEnEscala, coloresDeTokens, degradado } from '../lib/escalas'
import { fechaCorta, numero } from '../lib/formato'
import { CAPAS_FIJAS, TONO_IMAGEN, diasDesdeFecha, estadoDeImagen, fechaDelMapa, haceDias } from '../lib/temporalidad'
import { usePredio } from '../state/PredioContext'
import { useI18n } from '../i18n'
import { tr } from '../i18n/dictionary'
import { Aviso } from '../components/Aviso'
import { TarjetaAguaTemporada } from '../components/TarjetaAguaTemporada'
import { TarjetaDesague } from '../components/TarjetaDesague'
import { TarjetaAguaSomera } from '../components/TarjetaAguaSomera'
import { Desplegable, TablaDatos } from '../components/TablaDatos'

// Cada capa de GET /api/parcelas/{id}/mapa: cómo se nombra, con qué colores (los de
// tokens.css) y entre qué valores se reparte la escala. El verdor y la pendiente usan una
// escala fija, para que un color signifique lo mismo en cualquier predio; la altura, la
// del propio predio, porque lo que importa es qué parte queda más alta.
const CAPAS: Record<CapaMapa, {
  colores: string[]
  dominio: (resumen: { minimo: number; maximo: number }) => [number, number]
  formato: (valor: number) => string
}> = {
  ndvi: {
    colores: COLORES_NDVI,
    dominio: () => DOMINIO_NDVI,
    formato: (v) => numero(v, 2),
  },
  altitud: {
    colores: ['--escala-altura-1', '--escala-altura-2', '--escala-altura-3'],
    dominio: (r) => [r.minimo, Math.max(r.maximo, r.minimo + 1)],
    formato: (v) => `${numero(v)} m`,
  },
  pendiente: {
    colores: ['--escala-pendiente-1', '--escala-pendiente-2', '--escala-pendiente-3'],
    dominio: () => [0, 30],
    formato: (v) => `${numero(v, 1)} %`,
  },
  hand: {
    colores: ['--escala-hand-1', '--escala-hand-2', '--escala-hand-3'],
    dominio: () => [0, 10],
    formato: (v) => `${numero(v, 1)} m`,
  },
}
// Sistema hídrico: leyenda en una fila.
const LEYENDA = { display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)' } as const
const PUNTO = { width: 14, height: 14, borderRadius: 7, border: '2px solid var(--blanco)', boxShadow: '0 0 0 1px rgba(0,0,0,.25)' } as const

const ORDEN: CapaMapa[] = ['ndvi', 'altitud', 'pendiente', 'hand']
const SEGUNDOS_ENTRE_CONSULTAS = 5

export default function Zonas() {
  const { t } = useI18n()
  const { idParcela, idCultivoActivo } = usePredio()
  const [capa, setCapa] = useState<CapaMapa>('ndvi')
  const [perimetro, setPerimetro] = useState<Poligono | null>(null)
  const [mapa, setMapa] = useState<MapaPredio | null>(null)
  const [elegida, setElegida] = useState<CeldaMapa | null>(null)
  const [verHidrico, setVerHidrico] = useState(false)
  const [verRiego, setVerRiego] = useState(false)
  const [hidrico, setHidrico] = useState<SistemaHidrico | null>(null)
  const [errorHidrico, setErrorHidrico] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!idParcela) return
    verParcela(idParcela)
      .then((p) => setPerimetro(p.perimetro))
      .catch((err) => setError(mensajeDeError(err, tr('zonas_error_parcela'))))
  }, [idParcela])

  const enCurso = mapa?.capa === capa && ['pendiente', 'en_proceso'].includes(mapa.estado_ingesta.estado)

  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    let reloj: ReturnType<typeof setTimeout> | undefined
    const consultar = (): Promise<void> | void => {
      if (document.hidden && enCurso) {    // pestaña oculta y ingesta en curso: se mira de nuevo al rato
        reloj = setTimeout(consultar, SEGUNDOS_ENTRE_CONSULTAS * 1000)
        return
      }
      return mapaParcela(idParcela, capa)
        .then((m) => {
          if (vigente) {
            setMapa(m)
            setError(null)
          }
        })
        .catch((err) => {
          if (vigente) setError(mensajeDeError(err, tr('zonas_error_mapa')))
        })
        .finally(() => {
          if (vigente && enCurso) reloj = setTimeout(consultar, SEGUNDOS_ENTRE_CONSULTAS * 1000)
        })
    }
    consultar()
    return () => {
      vigente = false
      clearTimeout(reloj)
    }
  }, [idParcela, capa, enCurso])

  const config = CAPAS[capa]
  const actual = mapa?.capa === capa ? mapa : null
  const dominio = useMemo<[number, number] | null>(
    () => (actual?.resumen ? CAPAS[capa].dominio(actual.resumen) : null),
    [actual, capa],
  )
  const colorDe = useMemo(
    () => {
      const colores = coloresDeTokens(CAPAS[capa].colores)
      const blanco = colorDeToken('--blanco')
      return (valor: number) => (dominio ? colorEnEscala(colores, dominio, valor) : blanco)
    },
    [capa, dominio],
  )
  const celdas = useMemo(() => actual?.features ?? [], [actual])

  if (!idParcela) return <Navigate to="/terreno/perimetro" replace />

  function alternarHidrico() {
    const nuevo = !verHidrico
    setVerHidrico(nuevo)
    if (nuevo && !hidrico && idParcela) {
      setErrorHidrico(false)
      sistemaHidrico(idParcela).then(setHidrico).catch(() => setErrorHidrico(true))
    }
  }

  function cambiarCapa(nueva: CapaMapa) {
    setCapa(nueva)
    setElegida(null)
  }

  const sinDatos = actual !== null && actual.celdas_con_dato === 0
  const fechaImagen = actual && !CAPAS_FIJAS.has(capa) && !sinDatos ? fechaDelMapa(actual) : null
  const diasImagen = fechaImagen ? diasDesdeFecha(fechaImagen) : null
  const estadoImagen = diasImagen === null ? null : estadoDeImagen(diasImagen)
  const estadoCapa = actual?.estado_ingesta.estado
  const aviso = !actual
    ? t('cargando')
    : !sinDatos
      ? null
      : enCurso
        ? t('zonas_reuniendo')
        : estadoCapa === 'sin_configurar'
          ? t('zonas_no_disponible')
          : estadoCapa === 'error'
            ? t('zonas_error_reintento')
            : capa === 'ndvi'
              ? t('zonas_nubes')
              : t('zonas_sin_datos_mapa')

  return (
    <Screen>
      <BarraSuperior volverA="/terreno" derecha={actual ? <span className="ps-contexto">{numero(actual.hectareas, 2)} ha</span> : undefined} />
      <Titulo>{t('zonas_titulo')}</Titulo>

      <div className="ps-pad-16" style={{ marginTop: 14 }}>
        <div role="group" aria-label={t('zonas_capa_aria')} style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 4, padding: 4, borderRadius: 30, background: 'var(--hundido)' }}>
          {ORDEN.map((clave) => (
            <button key={clave} type="button" aria-pressed={capa === clave} onClick={() => cambiarCapa(clave)} className={`ps-pill ${capa === clave ? 'activo' : ''}`} style={{ borderRadius: 26, minHeight: 48 }}>
              {t(`zonas_capa_${clave}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="ps-pad-16" style={{ marginTop: 12 }}>
        {perimetro ? (
          <MapaCeldas
            perimetro={perimetro}
            celdas={celdas}
            colorDe={colorDe}
            elegida={elegida ? `${elegida.properties.i},${elegida.properties.j}` : null}
            onElegir={setElegida}
            hidrico={verHidrico ? hidrico : null}
          />
        ) : (
          <div className="ps-mapa" aria-hidden="true" />
        )}
      </div>

      {actual && !sinDatos ? (
        <div className="ps-pad" role="status" style={{ margin: '10px 0 0 0', display: 'flex', flexDirection: 'column', gap: 6 }}>
          {fechaImagen && diasImagen !== null && estadoImagen ? (
            <>
              <span>
                <Chip tono={TONO_IMAGEN[estadoImagen]}>
                  {t(`zonas_imagen_${estadoImagen}`)} · {t('zonas_imagen_fecha_edad', { fecha: fechaCorta(fechaImagen), edad: haceDias(diasImagen) })}
                </Chip>
              </span>
              {estadoImagen === 'vieja' ? <span className="ps-atribucion">{t('zonas_imagen_vieja_aviso')}</span> : null}
            </>
          ) : CAPAS_FIJAS.has(capa) ? (
            <>
              <span>
                <Chip tono="neutro">{t('zonas_dato_fijo')}</Chip>
              </span>
              <span className="ps-atribucion">{t('zonas_dato_fijo_detalle')}</span>
            </>
          ) : null}
        </div>
      ) : null}

      {aviso ? (
        <p className="ps-pad ps-cuerpo" role="status" style={{ margin: '10px 0 0 0' }}>
          {aviso}
        </p>
      ) : null}
      {error ? (
        <div className="ps-pad" style={{ margin: '10px 0 0 0' }}>
<Aviso tono="error">{error}</Aviso>
</div>
      ) : null}

      {actual?.resumen && dominio ? (
        <section aria-label={t('zonas_leyenda_aria')} className="ps-pad-16" style={{ marginTop: 12 }}>
          <div className="ps-card-plana" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div aria-hidden="true" style={{ height: 14, borderRadius: 7, background: degradado(config.colores) }} />
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--fs-sm)', fontWeight: 700 }}>
              <span>
                {t(`zonas_bajo_${capa}`)} · {config.formato(dominio[0])}
              </span>
              <span>
                {t(`zonas_alto_${capa}`)} · {config.formato(dominio[1])}
              </span>
            </div>
            <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, textAlign: 'center' }}>
              {([['zonas_minimo', actual.resumen.minimo], ['zonas_mitad', actual.resumen.mediana], ['zonas_maximo', actual.resumen.maximo]] as const).map(([etiqueta, valor]) => (
                <div key={etiqueta} style={{ display: 'flex', flexDirection: 'column-reverse' }}>
                  <dt className="ps-atribucion">{t(etiqueta)}</dt>
                  <dd style={{ margin: 0, fontSize: 'var(--fs-xl)', fontWeight: 800 }}>{config.formato(valor)}</dd>
                </div>
              ))}
            </dl>
            <Link to="/fuentes" className="ps-atribucion" style={{ textDecoration: 'none' }}>
              {t('zonas_fuente_detalle', { fuente: actual.fuente, m: actual.resolucion_de_la_fuente_m })}
              {capa === 'ndvi'
                ? actual.fecha_comun
                  ? ''
                  : ` · ${t('zonas_cada_cuadro')}`
                : capa === 'hand'
                  ? ` · ${t('zonas_altura_cauce')}`
                  : ` · ${t('zonas_incluye_arboles')}`}
              {` · ${t('zonas_cuadros_con_dato', { n: actual.celdas_con_dato, total: actual.celdas })}`}
            </Link>
          </div>
        </section>
      ) : null}

      <section aria-live="polite" className="ps-pad-16" style={{ marginTop: 12 }}>
        <div className="ps-card" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {elegida ? (
            <>
              <span aria-hidden="true" style={{ width: 36, height: 36, borderRadius: 10, flexShrink: 0, border: '2px solid var(--linea)', background: elegida.properties.valor === null ? 'var(--hundido)' : colorDe(elegida.properties.valor) }} />
              <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
                <span style={{ fontSize: 'var(--fs-xl)', fontWeight: 800, lineHeight: 1.1 }}>
                  {elegida.properties.valor === null ? t('zonas_sin_dato') : `${t(`zonas_capa_${capa}`)}: ${config.formato(elegida.properties.valor)}`}
                </span>
                <span className="ps-detalle">
                  {elegida.properties.fecha ? `${elegida.properties.dias_de_antiguedad !== null ? t('zonas_celda_edad', { fecha: fechaCorta(elegida.properties.fecha), edad: haceDias(elegida.properties.dias_de_antiguedad) }) : t('zonas_imagen_del_cap', { fecha: fechaCorta(elegida.properties.fecha) })} · ` : ''}
                  {t('zonas_fraccion_dentro', { n: numero(elegida.properties.fraccion_dentro * 100) })}
                </span>
              </span>
            </>
          ) : (
            <span className="ps-cuerpo">{t('zonas_toca_cuadro')}</span>
          )}
        </div>
        <div className="ps-card" style={{ marginTop: 'var(--space-4)', padding: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <button type="button" aria-pressed={verHidrico} className={verHidrico ? 'ps-btn' : 'ps-btn-secundario'} onClick={alternarHidrico} style={{ minHeight: 48 }}>
            {t('hidrico_boton')}
          </button>
          {verHidrico ? (
            errorHidrico ? <Aviso tono="error" style={{ margin: 0 }}>{t('hidrico_error')}</Aviso>
              : !hidrico ? <span className="ps-nota">{t('cargando')}</span>
              : !hidrico.disponible ? (
                hidrico.motivo === 'perimetro_aproximado' ? (
                  <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('hidrico_motivo_perimetro_aproximado')}{' '}<Link to="/terreno/perimetro" style={{ color: 'var(--verde)', fontWeight: 800 }}>{t('desague_dibujar')}</Link></Aviso>
                ) : <span className="ps-nota">{t('desague_motivo_sin_dem')}</span>
              )
              : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, auto)', justifyContent: 'start', gap: 'var(--space-2) var(--space-5)', fontSize: 'var(--fs-md)', fontWeight: 800 }}>
                    <span style={LEYENDA}><span aria-hidden="true" style={{ width: 22, height: 5, borderRadius: 3, background: 'var(--mapa-canal)' }} />{t('hidrico_ley_desague')}</span>
                    <span style={LEYENDA}><span aria-hidden="true" style={{ ...PUNTO, background: 'var(--mapa-punto-alto)' }} />{t('hidrico_alto_corto')}</span>
                    <span style={LEYENDA}><span aria-hidden="true" style={{ ...PUNTO, background: 'var(--mapa-canal)' }} />{t('hidrico_bajo_corto')}</span>
                  </div>
                  <TablaDatos filas={[
                    [t('hidrico_fila_alto'), `${numero(hidrico.alto?.altitud_m)} m`],
                    [t('hidrico_fila_bajo'), `${numero(hidrico.bajo?.altitud_m)} m`],
                    [t('hidrico_fila_desnivel'), `${numero(hidrico.desnivel_m, 1)} m`],
                    [t('hidrico_fila_lineas'), `${hidrico.lineas?.length ?? 0}`],
                  ]} />
                  {!hidrico.confiable && hidrico.motivo ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t(`hidrico_motivo_${hidrico.motivo}`)}</Aviso> : null}
                  <div>
                    <Desplegable titulo={t('hidrico_desague')} nivel={2}>
                      {idParcela ? <TarjetaDesague idParcela={idParcela} incrustada /> : null}
                    </Desplegable>
                    <Desplegable titulo={t('somera_titulo')} nivel={2}>
                      {idParcela ? <TarjetaAguaSomera idParcela={idParcela} perimetro={perimetro} /> : null}
                    </Desplegable>
                    <Desplegable titulo={t('hidrico_como_leer')}>
                      <span className="ps-nota">{t('hidrico_nota', { d: numero(hidrico.desnivel_m, 1) })}</span>
                    </Desplegable>
                  </div>
                </div>
              )
          ) : null}
        </div>
        <div className="ps-card" style={{ marginTop: 'var(--space-4)', padding: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <button type="button" aria-pressed={verRiego} className={verRiego ? 'ps-btn' : 'ps-btn-secundario'} onClick={() => setVerRiego((v) => !v)} style={{ minHeight: 48 }}>
            {t('hidrico_riego')}
          </button>
          {verRiego ? (idCultivoActivo ? <TarjetaAguaTemporada idCultivo={idCultivoActivo} incrustada /> : <span className="ps-nota">{t('agua_predio_sin_cultivo')}</span>) : null}
        </div>
      </section>

      <div style={{ marginTop: 'auto', padding: '16px 16px 32px 16px' }}>
        <Link to="/especies" className="ps-btn">
          {t('onb_ver_que_sembrar')}
        </Link>
      </div>
    </Screen>
  )
}
