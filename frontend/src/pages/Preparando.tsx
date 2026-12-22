import { useEffect, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { Screen, BarraSuperior, Titulo } from '../components/Screen'
import { Chip, type TonoChip } from '../components/Chip'
import { mensajeDeError, reintentarIngesta, verParcela, type EstadoIngesta, type ParcelaDetalle } from '../lib/api'
import { numero } from '../lib/formato'
import { CLASE_ORIGEN, type Origen } from '../lib/fuentes'
import { usePredio } from '../state/PredioContext'
import { useI18n } from '../i18n'
import { tr } from '../i18n/dictionary'
import { Aviso } from '../components/Aviso'

// Las fuentes de ingesta_predio.py agrupadas como las entiende quien mira su predio.
const GRUPOS = [
  { clave: 'clima_ano', fuentes: ['cr2met'], origenes: ['Chile'] },
  { clave: 'clima_dias', fuentes: ['power', 'pronostico'], origenes: ['NASA', 'Otras fuentes'] },
  { clave: 'suelo', fuentes: ['soilgrids', 'clsoilmaps'], origenes: ['Otras fuentes', 'Chile'] },
  { clave: 'sol', fuentes: ['explorador_solar'], origenes: ['NASA', 'Chile'] },
  { clave: 'relieve', fuentes: ['relieve'], origenes: ['Copernicus'] },
  { clave: 'cauces', fuentes: ['inundacion'], origenes: ['NASA'] },
  { clave: 'satelite', fuentes: ['sentinel2_nubes', 'sentinel2_ndvi', 'hls_ndvi', 'sentinel2_celdas'], origenes: ['Copernicus', 'NASA'] },
  { clave: 'focos', fuentes: ['firms'], origenes: ['NASA'] },
] as const

type Avance = 'cargando' | 'listo' | 'fallo' | 'sin_cobertura' | 'no_disponible'

const ETIQUETA: Record<Avance, { texto: string; tono: TonoChip }> = {
  cargando: { texto: 'preparando_estado_cargando', tono: 'clima' },
  listo: { texto: 'preparando_estado_listo', tono: 'favorable' },
  fallo: { texto: 'preparando_estado_fallo', tono: 'riesgo' },
  sin_cobertura: { texto: 'preparando_estado_sin_cobertura', tono: 'precaucion' },
  no_disponible: { texto: 'preparando_estado_no_disponible', tono: 'neutro' },
}

const CLAVE_ORIGEN: Record<Origen, string> = {
  NASA: 'origen_nasa',
  Copernicus: 'origen_copernicus',
  Chile: 'origen_chile',
  'Otras fuentes': 'origen_otras',
  Comunidad: 'origen_comunidad',
}

function avanceDe(estado: EstadoIngesta, fuentes: readonly string[]): Avance {
  const propios = fuentes.map((f) => estado[f]).filter(Boolean)
  if (propios.some((e) => ['pendiente', 'en_proceso', 'sin_iniciar'].includes(e.estado))) return 'cargando'
  if (propios.some((e) => e.estado === 'error' || e.estado === 'interrumpida')) return 'fallo'
  if (propios.every((e) => e.estado === 'sin_configurar' || e.estado === 'no_aplica')) return 'no_disponible'
  if (propios.some((e) => e.detalle === 'sin_cobertura')) return 'sin_cobertura'
  return 'listo'
}

const SEGUNDOS_ENTRE_CONSULTAS = 4

export default function Preparando() {
  const { t } = useI18n()
  const [params] = useSearchParams()
  const enOnboarding = params.get('desde') === 'onboarding'
  const { idParcela } = usePredio()
  const [parcela, setParcela] = useState<ParcelaDetalle | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reintentando, setReintentando] = useState(false)

  const avances = parcela ? GRUPOS.map((g) => avanceDe(parcela.estado_ingesta, g.fuentes)) : []
  const cargando = !parcela || avances.includes('cargando')

  useEffect(() => {
    if (!idParcela || !cargando) return
    let vigente = true
    let reloj: ReturnType<typeof setTimeout> | undefined
    // La consulta siguiente se agenda cuando vuelve la anterior: mientras el servidor
    // está ocupado con la ingesta, las consultas no se apilan.
    // Con la pestaña oculta no se consulta: se vuelve a mirar al rato, sin gastar red ni batería.
    const consultar = (): Promise<void> | void => {
      if (document.hidden) {
        reloj = setTimeout(consultar, SEGUNDOS_ENTRE_CONSULTAS * 1000)
        return
      }
      return verParcela(idParcela, true)
        .then((p) => {
          if (vigente) {
            setParcela(p)
            setError(null)
          }
        })
        .catch((err) => {
          if (vigente) setError(mensajeDeError(err, tr('preparando_error_ver')))
        })
        .finally(() => {
          if (vigente) reloj = setTimeout(consultar, SEGUNDOS_ENTRE_CONSULTAS * 1000)
        })
    }
    consultar()
    return () => {
      vigente = false
      clearTimeout(reloj)
    }
  }, [idParcela, cargando])

  if (!idParcela) return <Navigate to="/terreno/perimetro" replace />

  const estado = parcela?.estado_ingesta
  // El clima del terreno está listo si lo trajo cualquiera de las tres fuentes: CR2MET (Chile), Daymet (Norteamérica)
  // o NASA POWER (todo el mundo). CR2MET sin cobertura ya no bloquea: fuera de Chile el clima viene de las otras dos.
  const conDatos = (fuente: string) => ['completo', 'vencida'].includes(estado?.[fuente]?.estado ?? '') && estado?.[fuente]?.detalle === null
  const climaConDaymet = conDatos('daymet')
  const climaListo = conDatos('cr2met') || climaConDaymet || conDatos('power')
  const climaSinCobertura = estado?.cr2met.detalle === 'sin_cobertura'
  const climaLlegando = ['pendiente', 'en_proceso', 'sin_iniciar'].includes(estado?.power?.estado ?? '')
  const sinClima = climaSinCobertura && !climaListo
  const hayFallos = avances.includes('fallo')
  const puedeReintentar = estado ? Object.values(estado).some((e) => e.reintentable) : false

  async function reintentar() {
    if (!idParcela) return
    setReintentando(true)
    try {
      const respuesta = await reintentarIngesta(idParcela)
      setParcela((previa) => (previa ? { ...previa, estado_ingesta: respuesta.estado_ingesta } : previa))
    } catch (err) {
      setError(mensajeDeError(err, tr('preparando_error_reintentar')))
    } finally {
      setReintentando(false)
    }
  }

  return (
    <Screen>
      <BarraSuperior fijo volverA={enOnboarding ? '/onboarding/predio' : '/campo'} />
      <Titulo
        sub={
          parcela
            ? `${numero(parcela.hectareas, 2)} ha${parcela.ecorregion ? ` · ${parcela.ecorregion.nombre}` : ''}`
            : undefined
        }
      >
        {cargando ? t('preparando_titulo_cargando') : t('preparando_titulo_listo')}
      </Titulo>
      <p className="ps-pad ps-cuerpo" style={{ margin: 'var(--space-2) 0 0' }}>
        {t('preparando_intro')}
      </p>

      <ul aria-live="polite" className="ps-pad-16" style={{ margin: 'var(--space-3) 0 0', listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {GRUPOS.map((grupo, i) => {
          const avance = avances[i] ?? 'cargando'
          return (
            <li key={grupo.clave} className="ps-card" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px' }}>
              <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
                <span style={{ fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-fuerte)', lineHeight: 1.15 }}>{t(`preparando_${grupo.clave}_titulo`)}</span>
                <span className="ps-detalle">{t(`preparando_${grupo.clave}_detalle`)}</span>
                <span className="ps-atribucion" style={{ marginTop: 'var(--space-1)' }}>{t('preparando_fuente', { fuente: t(`preparando_${grupo.clave}_fuente`) })}</span>
                <span style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 'var(--space-1)' }}>
                  {grupo.origenes.map((o) => (
                    <span key={o} className={`ps-chip ${CLASE_ORIGEN[o]}`}>{t(CLAVE_ORIGEN[o as Origen])}</span>
                  ))}
                </span>
              </span>
              <Chip tono={ETIQUETA[avance].tono}>{t(ETIQUETA[avance].texto)}</Chip>
            </li>
          )
        })}
      </ul>

      {climaSinCobertura ? (
        <p className="ps-pad ps-lectura" role={climaConDaymet ? undefined : 'alert'} style={{ margin: 'var(--space-3) 0 0', color: climaConDaymet ? undefined : 'var(--riesgo-texto)' }}>
          {t(climaConDaymet ? 'preparando_clima_daymet' : 'preparando_clima_global')}
        </p>
      ) : null}
      {hayFallos ? (
        <div className="ps-pad-16" style={{ marginTop: 'var(--space-3)', display: 'flex', alignItems: 'center', gap: 12 }}>
          <span className="ps-atribucion" style={{ flex: 1 }}>
            {puedeReintentar ? t('preparando_fallos_reintentar') : t('preparando_fallos_espera')}
          </span>
          <button type="button" onClick={reintentar} disabled={!puedeReintentar || reintentando} className="ps-btn-secundario" style={{ padding: '0 16px', minHeight: 48 }}>
            {t('reintentar')}
          </button>
        </div>
      ) : null}
      {error ? (
        <div className="ps-pad" style={{ margin: 'var(--space-3) 0 0' }}>
<Aviso tono="error">{error}</Aviso>
</div>
      ) : null}

      <div style={{ position: 'sticky', bottom: 'calc(84px + env(safe-area-inset-bottom, 0px))', marginTop: 'auto', padding: '14px 16px 28px 16px', background: 'var(--arena)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
        {climaListo || !sinClima ? (
          <Link to={enOnboarding ? '/onboarding/meta' : '/campo'} className="ps-btn">
            {enOnboarding ? t(climaListo ? 'preparando_seguir_registro' : 'preparando_seguir_mientras') : t('preparando_ir_terreno')}
          </Link>
        ) : (
          <button type="button" disabled className="ps-btn">
            {climaLlegando ? t('preparando_reuniendo_clima') : t('preparando_sin_datos_lugar')}
          </button>
        )}
        <p className="ps-atribucion" style={{ margin: '0 0 var(--space-2)', textAlign: 'center' }}>
          {climaListo ? (enOnboarding ? t('preparando_nota_onboarding') : t('preparando_nota_terreno')) : sinClima ? t('preparando_nota_espera') : t('preparando_nota_mientras')}
        </p>
        {enOnboarding ? (
          <>
            <Link to="/campo" className="ps-btn-secundario" style={{ minHeight: 52, display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none' }}>
              {t('preparando_ver_mapa')}
            </Link>
            <p className="ps-atribucion" style={{ margin: 0, textAlign: 'center' }}>{t('preparando_mapa_nota')}</p>
          </>
        ) : null}
        {sinClima && !climaLlegando ? (
          <Link to="/terreno/perimetro" className="ps-btn-texto">
            {t('preparando_marcar_de_nuevo')}
          </Link>
        ) : null}
      </div>
    </Screen>
  )
}
