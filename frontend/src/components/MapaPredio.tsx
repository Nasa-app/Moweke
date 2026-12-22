import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { MapaCeldas } from './Mapa'
import { SerieVerdor } from './grafico/SerieVerdor'
import { DeDondeSale } from './DeDondeSale'
import { Aviso } from './Aviso'
import { BotonCuenta } from './Screen'
import { mapaParcela, mensajeDeError, type CapaMapa, type CapaServida, type CeldaMapa, type CercaniaCauce, type MapaPredio as Mapa, type Poligono } from '../lib/api'
import { COLORES_NDVI, DOMINIO_NDVI, colorDeToken, colorEnEscala, coloresDeTokens, degradado } from '../lib/escalas'
import { fechaCorta, numero } from '../lib/formato'
import { CAPAS_FIJAS, diasDesdeFecha, estadoDeImagen, fechaDelMapa, haceDias } from '../lib/temporalidad'
import { aCien, pasadasDeLaSerie } from '../lib/verdor'
import { useI18n } from '../i18n'
import { tr } from '../i18n/dictionary'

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
    formato: (v) => numero(aCien(v)),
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

const ORDEN: CapaMapa[] = ['ndvi', 'altitud', 'pendiente', 'hand']
const SEGUNDOS_ENTRE_CONSULTAS = 5

// Arriba flotan el nombre y las capas; abajo, el panel tapa parte del mapa. El predio se encuadra en lo que queda libre.
const MARGENES = { arriba: 132, abajo: 60 }

// La base de Mi campo: el mapa con una capa de color y, en el panel que sube sobre él, la conclusión de esa capa en
// palabras, su cifra y, para el verdor, las fechas. Lo que sigue en el panel llega como `children`. Quien lo usa le pone
// `key={idParcela}` para partir de cero al cambiar de predio.
export function MapaPredio({ idParcela, perimetro, nombre, detalle, cauce, children }: {
  idParcela: number
  perimetro: Poligono | null
  nombre: string
  detalle: ReactNode
  cauce?: CercaniaCauce | null
  children: ReactNode
}) {
  const { t } = useI18n()
  const [capa, setCapa] = useState<CapaMapa>('ndvi')
  const [fecha, setFecha] = useState<string | undefined>()
  const [mapa, setMapa] = useState<Mapa | null>(null)
  const [conHls, setConHls] = useState(false)
  const [elegida, setElegida] = useState<CeldaMapa | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Donde el servidor no tiene acceso a Copernicus, el verdor sale de las imágenes de la NASA (30 m).
  const servida: CapaServida = capa === 'ndvi' && conHls ? 'ndvi_hls' : capa
  const enCurso = mapa?.capa === servida && ['pendiente', 'en_proceso'].includes(mapa.estado_ingesta.estado)

  useEffect(() => {
    let vigente = true
    let reloj: ReturnType<typeof setTimeout> | undefined
    const consultar = (): Promise<void> | void => {
      if (document.hidden && enCurso) {    // pestaña oculta y ingesta en curso: se mira de nuevo al rato
        reloj = setTimeout(consultar, SEGUNDOS_ENTRE_CONSULTAS * 1000)
        return
      }
      return mapaParcela(idParcela, servida, servida === capa || capa === 'ndvi' ? fecha : undefined)
        .then((m) => {
          if (!vigente) return
          if (m.capa === 'ndvi' && m.celdas_con_dato === 0 && m.estado_ingesta.estado === 'sin_configurar') {
            setConHls(true)
            return
          }
          setMapa(m)
          setError(null)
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
  }, [idParcela, capa, servida, fecha, enCurso])

  const config = CAPAS[capa]
  const actual = mapa?.capa === servida ? mapa : null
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

  function cambiarCapa(nueva: CapaMapa) {
    setCapa(nueva)
    setFecha(undefined)
    setElegida(null)
    setError(null)
  }

  function cambiarFecha(nueva: string) {
    setFecha(nueva)
    setElegida(null)
  }

  // La altura se lee en metros; las demás escalas, en palabras: un 0,2 de verdor no le dice nada a nadie.
  const extremo = (i: 0 | 1) => (capa === 'altitud' && dominio ? config.formato(dominio[i]) : t(`zonas_${i ? 'alto' : 'bajo'}_${capa}`))
  const sinDatos = actual !== null && actual.celdas_con_dato === 0
  const fechaImagen = actual && !CAPAS_FIJAS.has(capa) && !sinDatos ? fechaDelMapa(actual) : null
  const pasadas = useMemo(() => pasadasDeLaSerie(actual?.pasadas ?? []), [actual])
  const ultima = pasadas[pasadas.length - 1]
  // El aviso de imagen vieja es para la última foto: si la persona eligió una fecha anterior, ya sabe que es de antes.
  const imagenVieja = fechaImagen !== null && (!ultima || fechaImagen === ultima.fecha) && estadoDeImagen(diasDesdeFecha(fechaImagen)) === 'vieja'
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

  const conclusion = actual?.resumen ? concluir(capa, actual, cauce) : null

  return (
    <>
      <section aria-label={t('zonas_titulo')} className="ps-mapa-base">
        {perimetro ? (
          <MapaCeldas
            conPanel
            margenes={MARGENES}
            perimetro={perimetro}
            celdas={celdas}
            colorDe={colorDe}
            elegida={elegida ? `${elegida.properties.i},${elegida.properties.j}` : null}
            onElegir={setElegida}
          />
        ) : (
          <div className="ps-mapa" aria-hidden="true" />
        )}
        <div className="ps-mapa-encima">
          <div className="ps-mapa-cabecera">
            <h1 className="ps-h1">{nombre}</h1>
            <BotonCuenta />
          </div>
          <div role="group" aria-label={t('zonas_capa_aria')} className="ps-grupo-pestanas">
            {ORDEN.map((clave) => (
              <button key={clave} type="button" aria-pressed={capa === clave} onClick={() => cambiarCapa(clave)} className={`ps-pill ${capa === clave ? 'activo' : ''}`}>
                {t(`zonas_capa_${clave}`)}
              </button>
            ))}
          </div>
        </div>
      </section>

      <div className="ps-panel">
        <div className="ps-pad-16" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {error ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : null}
          <div className="ps-conclusion">
            <div>
              {conclusion ? <h2>{conclusion.titulo}</h2> : aviso && !error ? <p className="ps-cuerpo" role="status" style={{ margin: 0 }}>{aviso}</p> : null}
              <p className="ps-contexto" style={{ margin: 'var(--space-1) 0 0' }}>{detalle}</p>
            </div>
            {conclusion ? (
              <p className="ps-conclusion-cifra" style={{ margin: 0 }}>
                <b>{conclusion.cifra}</b>
                <span className="ps-contexto">{fechaImagen ? fechaCorta(fechaImagen) : conclusion.pie}</span>
              </p>
            ) : null}
          </div>

          {capa === 'ndvi' && pasadas.length > 1 && fechaImagen ? (
            <SerieVerdor pasadas={pasadas} haceUnAno={actual?.hace_un_ano ? aCien(actual.hace_un_ano.media) : null} elegida={fechaImagen} onElegir={cambiarFecha} />
          ) : null}
          {imagenVieja ? <Aviso tono="advertencia" style={{ margin: 0 }}>{t('zonas_imagen_vieja_aviso')}</Aviso> : null}

          {actual?.resumen && dominio ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
              <div className="ps-escala">
                <span>{extremo(0)}</span>
                <div aria-hidden="true" className="ps-escala-barra" style={{ background: degradado(config.colores) }} />
                <span style={{ textAlign: 'right' }}>{extremo(1)}</span>
              </div>
              <div aria-live="polite">
                {elegida ? (
                  <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', marginTop: 'var(--space-2)' }}>
                    <span aria-hidden="true" style={{ width: 36, height: 36, borderRadius: 'var(--radius-chip)', flexShrink: 0, border: '2px solid var(--linea)', background: elegida.properties.valor === null ? 'var(--hundido)' : colorDe(elegida.properties.valor) }} />
                    <span style={{ display: 'flex', flexDirection: 'column' }}>
                      <span style={{ fontWeight: 'var(--fw-fuerte)' }}>
                        {elegida.properties.valor === null ? t('zonas_sin_dato') : `${t(`zonas_capa_${capa}`)}: ${config.formato(elegida.properties.valor)}`}
                      </span>
                      <span className="ps-detalle">
                        {elegida.properties.fecha ? `${elegida.properties.dias_de_antiguedad !== null ? t('zonas_celda_edad', { fecha: fechaCorta(elegida.properties.fecha), edad: haceDias(elegida.properties.dias_de_antiguedad) }) : t('zonas_imagen_del_cap', { fecha: fechaCorta(elegida.properties.fecha) })} · ` : ''}
                        {t('zonas_fraccion_dentro', { n: numero(elegida.properties.fraccion_dentro * 100) })}
                      </span>
                    </span>
                  </span>
                ) : null}
              </div>
              <DeDondeSale>
                {t(`zonas_como_leer_${capa}`)}{' '}{t('zonas_toca_cuadro')}{' '}
                {t('zonas_fuente_detalle', { fuente: actual.fuente, m: actual.resolucion_de_la_fuente_m })}
                {capa === 'ndvi' && !actual.fecha_comun ? ` · ${t('zonas_cada_cuadro')}` : ''}
                {actual.celdas_con_dato < actual.celdas ? ` · ${t('zonas_cuadros_con_dato', { n: actual.celdas_con_dato, total: actual.celdas })}` : ''}
              </DeDondeSale>
            </div>
          ) : null}
        </div>
        {children}
      </div>
    </>
  )
}

// Lo que dice cada capa del predio entero, en una frase, con la cifra que la sostiene. El verdor dice dónde mirar, no que
// algo ande mal: poco verdor también es un potrero recién sembrado.
function concluir(capa: CapaMapa, mapa: Mapa, cauce?: CercaniaCauce | null): { titulo: string; cifra: string; pie?: string } | null {
  const { minimo, maximo, mediana } = mapa.resumen!
  if (capa === 'ndvi') {
    const pasada = mapa.pasadas.find((p) => p.fecha === mapa.fecha_comun)
    if (!pasada) return { titulo: tr('verdor_por_partes'), cifra: numero(aCien(mediana)) }
    const pct = Math.round(pasada.parte_poco_verdor * 100)
    return { titulo: pct === 0 ? tr('verdor_todo') : pct === 100 ? tr('verdor_nada') : tr('verdor_poco', { n: pct }), cifra: numero(aCien(pasada.media)) }
  }
  if (capa === 'altitud') return { titulo: tr('altura_conclusion', { min: numero(minimo), max: numero(maximo) }), cifra: `${numero(Math.round(maximo) - Math.round(minimo))} m`, pie: tr('altura_pie') }
  if (capa === 'pendiente') return { titulo: tr('pendiente_conclusion', { min: numero(minimo), max: numero(maximo) }), cifra: `${numero(mediana)} %`, pie: tr('pendiente_pie') }
  return { titulo: tr(`cauce_conclusion_${cauce?.clase ?? 'sin'}`), cifra: `${numero(minimo, 1)} m`, pie: tr('cauce_pie') }
}
