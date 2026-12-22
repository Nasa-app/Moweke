import { useCallback, useEffect, useMemo, useState } from 'react'
import { listarParcelas, mapaParcela, type CeldaMapa, type MapaPredio, type ParcelaResumen } from '../lib/api'
import { COLORES_NDVI, DOMINIO_NDVI, colorEnEscala, coloresDeTokens, degradado } from '../lib/escalas'
import { fechaCorta, numero } from '../lib/formato'
import { TONO_IMAGEN, diasDesdeFecha, estadoDeImagen, fechaDelMapa, haceDias } from '../lib/temporalidad'
import { Chip } from './Chip'
import { useI18n } from '../i18n'

const SEGUNDOS_ENTRE_CONSULTAS = 5

// Por qué un predio no tiene imagen. Los predios sin imagen no llevan tarjeta propia: se avisa una sola vez abajo.
type Motivo = 'sin_token' | 'sin_imagen' | 'error'

type Anillo = [number, number][]

// Los anillos exteriores de una celda (la grilla puede traer Polygon o MultiPolygon).
function anillosDe(celda: CeldaMapa): Anillo[] {
  const { type, coordinates } = celda.geometry as { type: string; coordinates: unknown }
  if (type === 'Polygon') return [(coordinates as Anillo[])[0]]
  if (type === 'MultiPolygon') return (coordinates as Anillo[][]).map((poligono) => poligono[0])
  return []
}

// El predio dibujado celda por celda con el NDVI de la imagen de NASA HLS. El este-oeste se acorta con la latitud.
function Imagen({ mapa }: { mapa: MapaPredio }) {
  const { t } = useI18n()
  const dibujo = useMemo(() => {
    const celdas = mapa.features.map((c) => ({ celda: c, anillos: anillosDe(c) })).filter((c) => c.anillos.length)
    const puntos = celdas.flatMap((c) => c.anillos.flat())
    if (!puntos.length) return null
    const k = Math.cos((puntos.reduce((s, p) => s + p[1], 0) / puntos.length) * (Math.PI / 180))
    const x0 = Math.min(...puntos.map((p) => p[0] * k))
    const y0 = Math.min(...puntos.map((p) => -p[1]))
    const ancho = Math.max(...puntos.map((p) => p[0] * k)) - x0 || 1
    const alto = Math.max(...puntos.map((p) => -p[1])) - y0 || 1
    const escala = 200 / Math.max(ancho, alto)
    const aTexto = (anillo: Anillo) => anillo.map((p) => `${((p[0] * k - x0) * escala).toFixed(1)},${((-p[1] - y0) * escala).toFixed(1)}`).join(' ')
    return { ancho: ancho * escala, alto: alto * escala, celdas: celdas.map((c) => ({ i: c.celda.properties.i, j: c.celda.properties.j, valor: c.celda.properties.valor, formas: c.anillos.map(aTexto) })) }
  }, [mapa])
  const colores = useMemo(() => coloresDeTokens(COLORES_NDVI), [])
  if (!dibujo) return null
  return (
    <svg viewBox={`0 0 ${dibujo.ancho.toFixed(1)} ${dibujo.alto.toFixed(1)}`} role="img" aria-label={t('hoy_verdor_imagen_aria')} style={{ width: '100%', maxHeight: 240, display: 'block', borderRadius: 14, background: 'var(--hundido)' }}>
      {dibujo.celdas.map((c) =>
        c.formas.map((puntos, n) => (
          <polygon key={`${c.i},${c.j},${n}`} points={puntos} fill={c.valor === null ? 'var(--hundido)' : colorEnEscala(colores, DOMINIO_NDVI, c.valor)} stroke="var(--blanco)" strokeWidth={0.6} strokeOpacity={0.5} />
        )),
      )}
    </svg>
  )
}

function TarjetaVerdor({ parcela, numeroDeParcela, alResolver }: { parcela: ParcelaResumen; numeroDeParcela: number; alResolver: (id: number, motivo: Motivo | null) => void }) {
  const { t } = useI18n()
  const [mapa, setMapa] = useState<MapaPredio | null>(null)
  const [falla, setFalla] = useState(false)
  const estado = mapa?.estado_ingesta.estado
  const enCurso = estado === 'pendiente' || estado === 'en_proceso'

  useEffect(() => {
    let vigente = true
    let reloj: ReturnType<typeof setTimeout> | undefined
    const consultar = () =>
      mapaParcela(parcela.id, 'ndvi_hls')
        .then((m) => {
          if (!vigente) return
          setMapa(m)
          setFalla(false)
          if (['pendiente', 'en_proceso'].includes(m.estado_ingesta.estado)) reloj = setTimeout(consultar, SEGUNDOS_ENTRE_CONSULTAS * 1000)
        })
        .catch(() => vigente && setFalla(true))
    consultar()
    return () => {
      vigente = false
      clearTimeout(reloj)
    }
  }, [parcela.id])

  const conImagen = mapa !== null && mapa.celdas_con_dato > 0
  const fechaImagen = conImagen ? fechaDelMapa(mapa) : null
  const diasImagen = fechaImagen ? diasDesdeFecha(fechaImagen) : null
  const estadoImagen = diasImagen === null ? null : estadoDeImagen(diasImagen)
  // undefined: todavía no se sabe. null: tiene imagen o se está buscando. Un motivo: no hay imagen y no hay nada más que esperar.
  const motivo: Motivo | null | undefined = conImagen ? null : falla ? 'error' : mapa === null ? undefined : estado === 'sin_configurar' ? 'sin_token' : enCurso ? null : 'sin_imagen'
  useEffect(() => {
    if (motivo !== undefined) alResolver(parcela.id, motivo)
  }, [motivo, parcela.id, alResolver])
  if (motivo) return null

  return (
    <article className="ps-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <h3 style={{ margin: 0, fontWeight: 'var(--fw-fuerte)', fontSize: 'var(--fs-lg)' }}>{t('selector_parcela_n', { n: numeroDeParcela, ha: numero(parcela.hectareas, 2) })}</h3>
      </div>
      {fechaImagen && diasImagen !== null && estadoImagen ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span>
            <Chip tono={TONO_IMAGEN[estadoImagen]}>
              {t(`zonas_imagen_${estadoImagen}`)} · {t('zonas_imagen_fecha_edad', { fecha: fechaCorta(fechaImagen), edad: haceDias(diasImagen) })}
            </Chip>
          </span>
          {estadoImagen === 'vieja' ? <span className="ps-atribucion">{t('zonas_imagen_vieja_aviso')}</span> : null}
        </div>
      ) : null}
      {conImagen ? (
        <>
          <Imagen mapa={mapa} />
          <div aria-hidden="true" style={{ height: 12, borderRadius: 6, background: degradado(COLORES_NDVI) }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }} className="ps-detalle">
            <span>{t('zonas_bajo_ndvi')}</span>
            <span>{t('zonas_alto_ndvi')}</span>
          </div>
          <span className="ps-atribucion">{t('hoy_verdor_fuente')}</span>
        </>
      ) : (
        <p className="ps-atribucion" style={{ margin: 0 }}>{mapa === null ? t('cargando') : t('hoy_verdor_cargando')}</p>
      )}
    </article>
  )
}

// Una imagen de verdor (NASA HLS, 30 m) por cada predio del usuario.
export function VerdorParcelas() {
  const { t } = useI18n()
  const [parcelas, setParcelas] = useState<ParcelaResumen[]>([])
  const [sinImagen, setSinImagen] = useState<Record<number, Motivo>>({})
  const alResolver = useCallback((id: number, motivo: Motivo | null) => {
    setSinImagen((previo) => {
      if (motivo === null) {
        if (!(id in previo)) return previo
        const { [id]: _quitado, ...resto } = previo
        return resto
      }
      return previo[id] === motivo ? previo : { ...previo, [id]: motivo }
    })
  }, [])

  useEffect(() => {
    let vigente = true
    listarParcelas()
      .then((r) => vigente && setParcelas(r.parcelas))
      .catch(() => vigente && setParcelas([]))
    return () => {
      vigente = false
    }
  }, [])

  if (!parcelas.length) return null
  const vacios = parcelas.map((p, i) => ({ n: i + 1, motivo: sinImagen[p.id] })).filter((v) => v.motivo)
  const motivos = new Set(vacios.map((v) => v.motivo))
  const todosIguales = vacios.length === parcelas.length && motivos.size === 1
  const un = parcelas.length === 1
  const avisoVacios = !vacios.length
    ? null
    : todosIguales
      ? t(vacios[0].motivo === 'sin_token' ? 'hoy_verdor_sin_token' : vacios[0].motivo === 'error' ? (un ? 'hoy_verdor_error' : 'hoy_verdor_error_todos') : (un ? 'hoy_verdor_sin_imagen' : 'hoy_verdor_sin_imagen_todos'))
      : t('hoy_verdor_sin_imagen_lista', { lista: vacios.map((v) => t('hoy_verdor_predio_n', { n: v.n })).join(', ') })
  return (
    <section aria-labelledby="verdor-parcelas" style={{ marginTop: 'var(--sep-seccion)' }}>
      <h2 id="verdor-parcelas" className="ps-h2" style={{ margin: '0 var(--space-4)' }}>{t('hoy_verdor_titulo')}</h2>
      <div className="ps-pad-16" style={{ marginTop: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        {parcelas.map((p, i) => (
          <TarjetaVerdor key={p.id} parcela={p} numeroDeParcela={i + 1} alResolver={alResolver} />
        ))}
        {avisoVacios ? <p role="status" className="ps-atribucion" style={{ margin: 0 }}>{avisoVacios}</p> : null}
      </div>
    </section>
  )
}
