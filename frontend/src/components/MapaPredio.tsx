import { useEffect, useMemo, useState } from 'react'
import { Chip } from './Chip'
import { MapaCeldas } from './Mapa'
import { DeDondeSale } from './DeDondeSale'
import { Aviso } from './Aviso'
import { mapaParcela, mensajeDeError, type CapaMapa, type CeldaMapa, type MapaPredio as Mapa, type Poligono } from '../lib/api'
import { COLORES_NDVI, DOMINIO_NDVI, colorDeToken, colorEnEscala, coloresDeTokens, degradado } from '../lib/escalas'
import { fechaCorta, numero } from '../lib/formato'
import { CAPAS_FIJAS, TONO_IMAGEN, diasDesdeFecha, estadoDeImagen, fechaDelMapa, haceDias } from '../lib/temporalidad'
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

const ORDEN: CapaMapa[] = ['ndvi', 'altitud', 'pendiente', 'hand']
const SEGUNDOS_ENTRE_CONSULTAS = 5

// El predio a la vista: el mapa con una capa de color, debajo las cuatro capas y la escala. Tocar un cuadro cambia la
// pregunta de la tarjeta por su valor. Quien lo usa le pone `key={idParcela}` para partir de cero al cambiar de predio.
export function MapaPredio({ idParcela, perimetro }: { idParcela: number; perimetro: Poligono | null }) {
  const { t } = useI18n()
  const [capa, setCapa] = useState<CapaMapa>('ndvi')
  const [mapa, setMapa] = useState<Mapa | null>(null)
  const [elegida, setElegida] = useState<CeldaMapa | null>(null)
  const [error, setError] = useState<string | null>(null)

  const enCurso = mapa?.capa === capa && ['pendiente', 'en_proceso'].includes(mapa.estado_ingesta.estado)

  useEffect(() => {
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

  function cambiarCapa(nueva: CapaMapa) {
    setCapa(nueva)
    setElegida(null)
    setError(null)
  }

  // La altura se lee en metros; las demás escalas, en palabras: un 0,2 de verdor no le dice nada a nadie.
  const extremo = (i: 0 | 1) => (capa === 'altitud' && dominio ? config.formato(dominio[i]) : t(`zonas_${i ? 'alto' : 'bajo'}_${capa}`))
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
    <section aria-label={t('zonas_titulo')} className="ps-mapa-ancho" style={{ marginTop: 'var(--space-2)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      {perimetro ? (
        <MapaCeldas
          perimetro={perimetro}
          celdas={celdas}
          colorDe={colorDe}
          elegida={elegida ? `${elegida.properties.i},${elegida.properties.j}` : null}
          onElegir={setElegida}
        />
      ) : (
        <div className="ps-mapa" aria-hidden="true" />
      )}

      <div className="ps-pad-16" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      <div role="group" aria-label={t('zonas_capa_aria')} className="ps-grupo-pestanas">
        {ORDEN.map((clave) => (
          <button key={clave} type="button" aria-pressed={capa === clave} onClick={() => cambiarCapa(clave)} className={`ps-pill ${capa === clave ? 'activo' : ''}`}>
            {t(`zonas_capa_${clave}`)}
          </button>
        ))}
      </div>

      {error ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : null}
      {aviso && !error ? <p className="ps-cuerpo" role="status" style={{ margin: '0 var(--space-2)' }}>{aviso}</p> : null}

      {actual?.resumen && dominio ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
          <div className="ps-escala">
            <span>{extremo(0)}</span>
            <div aria-hidden="true" className="ps-escala-barra" style={{ background: degradado(config.colores) }} />
            <span style={{ textAlign: 'right' }}>{extremo(1)}</span>
          </div>
          <div aria-live="polite">
            {elegida ? (
              <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
                <span aria-hidden="true" style={{ width: 36, height: 36, borderRadius: 'var(--radius-chip)', flexShrink: 0, border: '2px solid var(--linea)', background: elegida.properties.valor === null ? 'var(--hundido)' : colorDe(elegida.properties.valor) }} />
                <span style={{ display: 'flex', flexDirection: 'column' }}>
                  <span style={{ fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-fuerte)', lineHeight: 1.1 }}>
                    {elegida.properties.valor === null ? t('zonas_sin_dato') : `${t(`zonas_capa_${capa}`)}: ${config.formato(elegida.properties.valor)}`}
                  </span>
                  <span className="ps-detalle">
                    {elegida.properties.fecha ? `${elegida.properties.dias_de_antiguedad !== null ? t('zonas_celda_edad', { fecha: fechaCorta(elegida.properties.fecha), edad: haceDias(elegida.properties.dias_de_antiguedad) }) : t('zonas_imagen_del_cap', { fecha: fechaCorta(elegida.properties.fecha) })} · ` : ''}
                    {t('zonas_fraccion_dentro', { n: numero(elegida.properties.fraccion_dentro * 100) })}
                  </span>
                </span>
              </span>
            ) : (
              <span className="ps-detalle">
                {capa === 'altitud' ? '' : `${t('zonas_en_tu_predio', { min: config.formato(actual.resumen.minimo), max: config.formato(actual.resumen.maximo) })} `}{t('zonas_toca_cuadro')}
              </span>
            )}
          </div>
          {fechaImagen && diasImagen !== null && estadoImagen ? (
            <span>
              <Chip tono={TONO_IMAGEN[estadoImagen]}>
                {t(`zonas_imagen_${estadoImagen}`)} · {t('zonas_imagen_fecha_edad', { fecha: fechaCorta(fechaImagen), edad: haceDias(diasImagen) })}
              </Chip>
            </span>
          ) : null}
          {estadoImagen === 'vieja' ? <span className="ps-atribucion">{t('zonas_imagen_vieja_aviso')}</span> : null}
          <DeDondeSale>
            {t('zonas_fuente_detalle', { fuente: actual.fuente, m: actual.resolucion_de_la_fuente_m })}
            {capa === 'ndvi'
              ? actual.fecha_comun ? '' : ` · ${t('zonas_cada_cuadro')}`
              : ` · ${t(capa === 'hand' ? 'zonas_altura_cauce' : 'zonas_incluye_arboles')}`}
            {actual.celdas_con_dato < actual.celdas ? ` · ${t('zonas_cuadros_con_dato', { n: actual.celdas_con_dato, total: actual.celdas })}` : ''}
          </DeDondeSale>
        </div>
      ) : null}
      </div>
    </section>
  )
}
