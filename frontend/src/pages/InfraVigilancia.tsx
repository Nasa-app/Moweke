import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Screen } from '../components/Screen'
import { Aviso } from '../components/Aviso'
import { Chip } from '../components/Chip'
import { Desplegable, TablaDatos } from '../components/TablaDatos'
import { MapaSolViento, type CapasMapaSol } from '../components/Mapa'
import { CifraInfra, EncabezadoInfra, LeyendaMapa, ListaVerificar } from '../components/Infra'
import {
  leerVigilancia, marcarAvisoVisto, mensajeDeError, revisarEntorno, verParcela,
  type AvisoEntorno, type Poligono, type Vigilancia,
} from '../lib/api'
import { colorDeToken } from '../lib/escalas'
import { fechaCorta, numero } from '../lib/formato'
import { sectorViento } from '../lib/infraMapa'
import { usePredio } from '../state/PredioContext'
import { useI18n } from '../i18n'
import { tr } from '../i18n/dictionary'

const ESPERA_MS = 15_000     // la revisión tarda uno o dos minutos
const ESPERAS_MAX = 16
const colorAviso = (a: AvisoEntorno) => (a.confianza === 'media' ? '--semaforo-amarillo' : '--texto-tenue')
const FUENTES = ['Sentinel-2 L2A', 'Sentinel-1 GRD', 'Copernicus GLO-30', 'ESA WorldCover', 'ASF HAND', 'NASA FIRMS', 'NASA POWER']

// Vigilancia del entorno: POST revisar (corre en segundo plano) y GET con el estado, la última revisión y los avisos.
export default function InfraVigilancia() {
  const { t, idioma } = useI18n()
  const { idParcela } = usePredio()
  const [perimetro, setPerimetro] = useState<Poligono | null>(null)
  const [aproximado, setAproximado] = useState(false)
  const [datos, setDatos] = useState<Vigilancia | null>(null)
  const [leido, setLeido] = useState(false)
  const [pidiendo, setPidiendo] = useState(false)
  const [esperas, setEsperas] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const leer = useCallback((id: number) => leerVigilancia(id).then(setDatos), [])

  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    verParcela(idParcela).then((p) => {
      if (!vigente) return
      setPerimetro(p.perimetro)
      setAproximado(p.origen_perimetro !== 'dibujado')
    }).catch((err) => vigente && setError(mensajeDeError(err, tr('infra_error_leer'))))
    leerVigilancia(idParcela)
      .then((d) => vigente && setDatos(d))
      .catch((err) => vigente && setError(mensajeDeError(err, tr('infra_error_leer'))))
      .finally(() => vigente && setLeido(true))
    return () => {
      vigente = false
    }
  }, [idParcela])

  const enCurso = datos?.estado?.estado === 'en_curso'

  // Mientras la revisión corre, se vuelve a leer cada 15 s (hasta 4 minutos).
  useEffect(() => {
    if (!idParcela || !enCurso || esperas >= ESPERAS_MAX) return
    const id = setTimeout(() => {
      leer(idParcela).catch(() => {}).finally(() => setEsperas((n) => n + 1))
    }, ESPERA_MS)
    return () => clearTimeout(id)
  }, [idParcela, enCurso, esperas, leer])

  const avisos = useMemo(() => datos?.avisos ?? [], [datos])
  const geometrias = datos?.ultima_completa?.zonas.geometrias
  const capas = useMemo<CapasMapaSol>(() => {
    const blanco = colorDeToken('--blanco')
    const areas: NonNullable<CapasMapaSol['areas']> = []
    // Zonas vigiladas (revisiones desde dic-2026): el anillo y la cuenca solo con borde punteado; la franja del viento encima,
    // con relleno 0.35 y borde continuo, para que se lea sobre el satélite y no se confunda con el anillo.
    if (geometrias?.anillo_500m) areas.push({ geometria: geometrias.anillo_500m, color: blanco, peso: 2, punteada: true })
    if (geometrias?.franja_viento) areas.push({ geometria: geometrias.franja_viento, color: blanco, peso: 2, relleno: blanco, opacidad: 0.35 })
    if (geometrias?.cuenca_aguas_arriba) areas.push({ geometria: geometrias.cuenca_aguas_arriba, color: colorDeToken('--mapa-flecha'), peso: 2, punteada: true })
    for (const a of avisos) {
      const color = colorDeToken(colorAviso(a))
      if (a.contorno) areas.push({ geometria: a.contorno, color, peso: 3, punteada: a.visto, ...(a.visto ? {} : { relleno: color, opacidad: 0.35 }) })
    }
    return {
      areas,
      puntos: avisos.filter((a) => a.centro).map((a) => ({ lon: a.centro![0], lat: a.centro![1], color: colorDeToken(colorAviso(a)), hueco: a.visto })),
    }
  }, [avisos, geometrias])

  if (!idParcela) return <Navigate to="/terreno/perimetro" replace />

  function revisar() {
    if (!idParcela) return
    setPidiendo(true)
    setError(null)
    revisarEntorno(idParcela)
      .then(() => {
        setEsperas(0)
        return leer(idParcela)
      })
      .catch((err) => setError(mensajeDeError(err, tr('infra_vig_error_revisar'))))
      .finally(() => setPidiendo(false))
  }

  function marcarVisto(a: AvisoEntorno) {
    if (!idParcela) return
    marcarAvisoVisto(idParcela, a.id)
      .then(() => setDatos((d) => d && { ...d, avisos: d.avisos.map((x) => (x.id === a.id ? { ...x, visto: true } : x)) }))
      .catch((err) => setError(mensajeDeError(err, tr('infra_error_calcular'))))
  }

  const rev = datos?.ultima_completa
  const sinVer = avisos.filter((a) => !a.visto).length
  const zonas = rev?.zonas
  const cuenca = zonas?.cuenca
  const ventana = rev ? t('infra_vig_ventana', { a: fechaCorta(rev.ventanas.antes[0]), b: fechaCorta(rev.ventanas.antes[1]), c: fechaCorta(rev.ventanas.despues[0]), d: fechaCorta(rev.ventanas.despues[1]) }) : ''
  const fallida = datos?.estado?.estado === 'error'

  const boton = (
    <button type="button" className="ps-btn" disabled={pidiendo || enCurso || aproximado} onClick={revisar}>
      {pidiendo || enCurso ? t('infra_vig_revisando_btn') : rev ? t('infra_vig_revisar_ahora') : t('infra_vig_revisar')}
    </button>
  )

  return (
    <Screen>
      <EncabezadoInfra titulo={t('infra_vig_titulo')} />

      <div className="ps-pad-16" style={{ marginTop: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        {error ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : null}
        {aproximado ? (
          <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }} accion={<Link to="/terreno/perimetro" style={{ color: 'var(--verde)', fontWeight: 'var(--fw-titulo)' }}>{t('infra_ir_perimetro')}</Link>}>
            {t('infra_dibuja_perimetro')}
          </Aviso>
        ) : null}
        {!leido ? <span className="ps-nota">{t('cargando')}</span> : null}
        {enCurso ? (
          <Aviso tono="info" style={{ margin: 0 }}>{esperas >= ESPERAS_MAX ? t('infra_vig_demora') : t('infra_vig_en_curso')}</Aviso>
        ) : null}
        {fallida ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('infra_vig_fallo')}</Aviso> : null}

        {rev ? (
          <>
            {perimetro ? <MapaSolViento perimetro={perimetro} capas={capas} etiqueta={t('infra_vig_mapa_aria')} ajustarPuntos /> : null}
            <CifraInfra
              rotulo={t('infra_vig_cifra')}
              cifra={numero(sinVer)}
              unidad={t(sinVer === 1 ? 'infra_vig_cambio' : 'infra_vig_cambios')}
              lectura={t('infra_vig_lectura', { fecha: fechaCorta(rev.terminada ?? rev.fecha) })}
            />
            {capas.puntos?.length || capas.areas?.length ? (
              <div className="ps-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                <LeyendaMapa items={[
                  ...(avisos.length ? [
                    { forma: 'punto' as const, color: 'var(--semaforo-amarillo)', texto: t('infra_vig_ley_media') },
                    { forma: 'punto' as const, color: 'var(--texto-tenue)', texto: t('infra_vig_ley_baja') },
                  ] : []),
                  ...(geometrias?.cuenca_aguas_arriba ? [{ forma: 'linea' as const, color: 'var(--mapa-flecha)', punteada: true, texto: t('infra_vig_ley_cuenca') }] : []),
                  ...(geometrias?.anillo_500m ? [{ forma: 'linea' as const, color: 'var(--blanco)', punteada: true, texto: t('infra_vig_ley_anillo') }] : []),
                  ...(geometrias?.franja_viento ? [{ forma: 'area' as const, color: 'var(--blanco)', texto: t('infra_vig_ley_franja') }] : []),
                ]} />
                {avisos.some((a) => a.visto) ? <span className="ps-nota">{t('infra_vig_ley_visto')}</span> : null}
              </div>
            ) : null}

            {avisos.map((a) => (
              <div key={a.id} className="ps-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', opacity: a.visto ? 0.75 : 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                  <h2 className="ps-h2" style={{ margin: 0, flex: 1 }}>{t(`infra_vig_tipo_${a.tipo}`)}</h2>
                  <Chip tono={a.visto ? 'neutro' : a.confianza === 'media' ? 'precaucion' : 'neutro'}>{a.visto ? t('infra_vig_visto') : t(`infra_vig_confianza_${a.confianza}`)}</Chip>
                </div>
                <span className="ps-cuerpo">
                  {a.tipo === 'fuego'
                    ? t((a.indicadores?.focos ?? 1) === 1 ? 'infra_vig_donde_fuego_uno' : 'infra_vig_donde_fuego', { km: numero((a.distancia_m ?? 0) / 1000, 1), n: a.indicadores?.focos ?? 1 })
                    : t('infra_vig_donde', { ha: numero(a.ha, 1), zona: t(`infra_vig_zona_${a.zona}`), m: numero(Math.round((a.distancia_m ?? 0) / 10) * 10) })}
                </span>
                <span className="ps-nota">
                  {a.indicadores?.ndvi_antes != null && a.indicadores.ndvi_despues != null
                    ? `${t('infra_vig_ndvi', { a: numero(a.indicadores.ndvi_antes, 2), b: numero(a.indicadores.ndvi_despues, 2) })} `
                    : ''}
                  {a.indicadores?.vv_antes_db != null && a.indicadores.vv_despues_db != null && (a.tipo === 'tranque' || a.tipo === 'anegamiento')
                    ? `${t('infra_vig_radar', { a: numero(a.indicadores.vv_antes_db, 1), b: numero(a.indicadores.vv_despues_db, 1) })} `
                    : ''}
                  {t(`infra_vig_importa_${a.tipo}`)}
                </span>
                <span className="ps-nota">{t('infra_vig_fechas', { a: fechaCorta(a.primera_vez), b: fechaCorta(a.ultima_vez) })}</span>
                {a.verificar_en_terreno?.length ? (
                  <Desplegable titulo={t('infra_verificar')}>
                    <ListaVerificar claves={a.verificar_en_terreno} />
                  </Desplegable>
                ) : null}
                {a.visto ? null : (
                  <button type="button" className="ps-btn-secundario" onClick={() => marcarVisto(a)} style={{ minHeight: 48 }}>{t('infra_vig_ya_lo_vi')}</button>
                )}
              </div>
            ))}
            {!avisos.length ? <Aviso tono="exito" rol="ninguno" style={{ margin: 0 }}>{t('infra_vig_sin_cambios')}</Aviso> : null}

            <div className="ps-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
              <h2 className="ps-h2" style={{ margin: 0 }}>{t('infra_vig_que_se_mira')}</h2>
              <TablaDatos filas={[
                [t('infra_vig_fila_cuenca'), cuenca ? `${numero(cuenca.area_km2, 2)} km²` : t('infra_vig_sin_dato')],
                [t('infra_vig_fila_anillo'), `${numero(zonas?.anillo_m)} m`],
                [t('infra_vig_fila_franja'), zonas?.viento ? t('infra_vig_franja', { m: numero(zonas.franja_viento_m), sector: sectorViento(zonas.viento.sector, idioma) }) : t('infra_vig_sin_viento')],
                [t('infra_vig_fila_fuego'), `${numero(zonas?.fuego_km)} km`],
                [t('infra_vig_fila_optico'), `${numero(rev.cobertura.optico * 100)} %`],
                [t('infra_vig_fila_radar'), `${numero(rev.cobertura.radar * 100)} %`],
                [t('infra_vig_fila_comparacion'), ventana],
              ]} />
            </div>
            {rev.sin_cobertura_suficiente.length ? (
              <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>
                {t('infra_vig_nubes', { sensores: rev.sin_cobertura_suficiente.map((s) => t(`infra_vig_sensor_${s}`)).join(', ') })}
              </Aviso>
            ) : null}
            {cuenca?.truncada_por ? <span className="ps-nota">{t('infra_vig_cuenca_cortada', { km: numero(cuenca.tope_km), km2: numero(cuenca.tope_km2) })}</span> : null}
          </>
        ) : null}

        {leido && !rev && !aproximado ? <p className="ps-cuerpo" style={{ margin: '0 var(--space-2)' }}>{t('infra_vig_sin_revision')}</p> : null}
        {leido && !rev && !aproximado ? boton : null}

        {rev ? (
          <div className="ps-card">
            <Desplegable titulo={t('infra_como_se_calculo')} resumen={fechaCorta(rev.terminada ?? rev.fecha)}>
              <span className="ps-nota">{t('infra_vig_supuestos')}</span>
            </Desplegable>
            <Desplegable titulo={t('infra_no_muestra')}>
              <span className="ps-nota">{t('infra_vig_no_muestra')}</span>
            </Desplegable>
            <div style={{ paddingTop: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
              {boton}
              <span className="ps-nota">{t('infra_vig_semanal')}</span>
            </div>
          </div>
        ) : null}

        {rev ? (
          <Link to="/fuentes" className="ps-atribucion" style={{ textDecoration: 'none' }}>{t('infra_fuentes', { fuentes: FUENTES.join(' · ') })}</Link>
        ) : null}
      </div>
    </Screen>
  )
}
