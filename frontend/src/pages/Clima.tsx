import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Screen, BarraSuperior, Titulo } from '../components/Screen'
import { IconoCalor, IconoHelada, IconoLluvia } from '../components/icons'
import { ApiError, climaParcela, mensajeDeError, type ClimaPredio, type DiaClima } from '../lib/api'
import { diaSemana, fechaCorta, numero } from '../lib/formato'
import { usePredio } from '../state/PredioContext'
import { useI18n } from '../i18n'
import { tr } from '../i18n/dictionary'
import { Aviso } from '../components/Aviso'
import { MoonStrip } from '../components/MoonStrip'
import { SenalesLocales } from '../components/SenalesLocales'

const PESTANAS = ['Calor', 'Lluvia', 'Heladas'] as const
type Pestana = (typeof PESTANAS)[number]
const DIAS_ATRAS = 30
const LLUVIA_MIN_MM = 1 // bajo esto un día no se muestra como lluvioso
const ALTO = 120

const SERIE: Record<Pestana, { valor: (d: DiaClima) => number | null; color: string }> = {
  Calor: { valor: (d) => d.tmax, color: 'var(--semaforo-amarillo)' },
  Lluvia: { valor: (d) => d.lluvia_mm, color: 'var(--agua)' },
  Heladas: { valor: (d) => d.tmin, color: 'var(--celeste)' },
}

function Grafico({ dias, pestana, hoy }: { dias: DiaClima[]; pestana: Pestana; hoy: string }) {
  const { t } = useI18n()
  const { valor, color } = SERIE[pestana]
  const valores = dias.map(valor).filter((v): v is number => v !== null)
  if (!valores.length) return null
  const minimo = Math.min(0, ...valores)
  const maximo = Math.max(1, ...valores)
  const ancho = 100 / dias.length
  const y = (v: number) => ALTO - ((v - minimo) / (maximo - minimo)) * ALTO
  const indiceHoy = dias.findIndex((d) => d.fecha >= hoy)
  return (
    <svg viewBox={`0 0 100 ${ALTO}`} preserveAspectRatio="none" role="img" aria-label={t('clima_grafico_aria', { leyenda: t(`clima_leyenda_${pestana.toLowerCase()}`), desde: fechaCorta(dias[0].fecha), hasta: fechaCorta(dias[dias.length - 1].fecha) })} style={{ display: 'block', width: '100%', height: ALTO }}>
      {dias.map((d, i) => {
        const v = valor(d)
        if (v === null) return null
        const helada = pestana === 'Heladas' && v <= 0
        const arriba = Math.min(y(v), y(0))
        return (
          <rect
            key={d.fecha}
            x={i * ancho + ancho * 0.15}
            y={arriba}
            width={ancho * 0.7}
            height={Math.max(0.8, Math.abs(y(v) - y(0)))}
            fill={helada ? 'var(--semaforo-rojo)' : color}
            opacity={d.horizonte === 'pronostico' ? 0.45 : 1}
          />
        )
      })}
      <line x1={0} x2={100} y1={y(0)} y2={y(0)} stroke="var(--carbon)" strokeWidth={0.4} vectorEffect="non-scaling-stroke" />
      {indiceHoy > 0 ? (
        <line x1={indiceHoy * ancho} x2={indiceHoy * ancho} y1={0} y2={ALTO} stroke="var(--carbon)" strokeWidth={1} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
      ) : null}
    </svg>
  )
}

export default function Clima() {
  const { t } = useI18n()
  const { idParcela } = usePredio()
  const [pestana, setPestana] = useState<Pestana>('Calor')
  const [clima, setClima] = useState<ClimaPredio | null>(null)
  const [sinClima, setSinClima] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    climaParcela(idParcela, DIAS_ATRAS)
      .then((c) => vigente && setClima(c))
      .catch((err) => {
        if (!vigente) return
        if (err instanceof ApiError && err.status === 409) setSinClima(true)
        else setError(mensajeDeError(err, tr('clima_error_cargar')))
      })
    return () => {
      vigente = false
    }
  }, [idParcela])

  if (!idParcela) return <Navigate to="/terreno/perimetro" replace />

  const dias = clima?.dias ?? []
  const hoy = clima?.hoy ?? ''
  const pasados = dias.filter((d) => d.fecha < hoy)
  const proximos = dias.filter((d) => d.fecha >= hoy).slice(0, 7)
  const maximas = pasados.map((d) => d.tmax).filter((v): v is number => v !== null)
  const lluvia = pasados.reduce((suma, d) => suma + (d.lluvia_mm ?? 0), 0)
  const heladas = pasados.filter((d) => d.tmin !== null && d.tmin <= 0).length

  return (
    <Screen>
      <BarraSuperior volverA="/hoy" />
      <Titulo>{t('clima_titulo')}</Titulo>

      {sinClima ? (
        <Link to="/terreno/preparando" className="ps-card-plana" style={{ margin: 'var(--space-3) var(--space-4) 0', textDecoration: 'none', color: 'var(--carbon)', display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ flex: 1, fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' }}>{t('inicio_reuniendo_clima')}</span>
          <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', color: 'var(--verde)' }}>{t('inicio_ver_avance')}</span>
        </Link>
      ) : null}
      {error ? (
        <div className="ps-pad" style={{ margin: 'var(--space-3) 0 0' }}>
<Aviso tono="error">{error}</Aviso>
</div>
      ) : null}
      {!clima && !sinClima && !error ? <p className="ps-pad ps-atribucion" style={{ margin: 'var(--space-3) 0 0' }}>{t('cargando')}</p> : null}

      {clima ? (
        <>
          <div className="ps-pad-16" style={{ marginTop: 'var(--space-3)' }}>
            <div role="group" aria-label={t('clima_dato_aria')} className="ps-grupo-pestanas" style={{ ['--columnas' as string]: PESTANAS.length }}>
              {PESTANAS.map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={pestana === p}
                  onClick={() => setPestana(p)}
                  className={`ps-pill ${pestana === p ? 'activo' : ''}`}
                >
                  {t(`clima_pestana_${p.toLowerCase()}`)}
                </button>
              ))}
            </div>
          </div>

          <div className="ps-pad-16" style={{ marginTop: 'var(--space-3)' }}>
            <div style={{ background: 'var(--cielo)', borderRadius: 22, padding: '14px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' }}>{t(`clima_leyenda_${pestana.toLowerCase()}`)}</span>
              <Grafico dias={dias} pestana={pestana} hoy={hoy} />
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', color: 'var(--texto-tenue)' }}>
                <span>{fechaCorta(dias[0]?.fecha)}</span>
                <span>{t('clima_linea_hoy')}</span>
                <span>{fechaCorta(dias[dias.length - 1]?.fecha)}</span>
              </div>
            </div>
          </div>

          <div className="ps-pad-16" style={{ marginTop: 'var(--space-3)', display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
            <div className="ps-card" style={{ textAlign: 'center', padding: 12 }}>
              <span style={{ display: 'block', fontSize: 'var(--fs-2xl)', fontWeight: 'var(--fw-titulo)' }}>{maximas.length ? `${numero(Math.max(...maximas), 1)}°` : '—'}</span>
              <span className="ps-nota">{t('clima_dia_calido')}</span>
            </div>
            <div className="ps-card" style={{ textAlign: 'center', padding: 12 }}>
              <span style={{ display: 'block', fontSize: 'var(--fs-2xl)', fontWeight: 'var(--fw-titulo)' }}>{pasados.length ? `${numero(lluvia)} mm` : '—'}</span>
              <span className="ps-nota">{t('clima_lluvia')}</span>
            </div>
            <div className="ps-card" style={{ textAlign: 'center', padding: 12 }}>
              <span style={{ display: 'block', fontSize: 'var(--fs-2xl)', fontWeight: 'var(--fw-titulo)' }}>{pasados.length ? heladas : '—'}</span>
              <span className="ps-nota">{t(heladas === 1 ? 'clima_helada_uno' : 'clima_helada_otros')}</span>
            </div>
          </div>
          <p className="ps-pad ps-atribucion" style={{ margin: 'var(--space-2) 0 0' }}>
            {t('clima_ultimos_dias', { n: pasados.length })}
          </p>

          <section className="ps-pad-16" style={{ marginTop: 'var(--sep-seccion)' }}>
            <h2 className="ps-h2" style={{ margin: '0 0 var(--space-2)' }}>
              {t('clima_proximos_dias')}
            </h2>
            {proximos.length ? (
              <ol style={{ margin: 0, padding: '10px 6px', listStyle: 'none', borderRadius: 20, background: 'var(--blanco)', boxShadow: 'var(--sombra-1)', display: 'grid', gridTemplateColumns: `repeat(${proximos.length}, minmax(0, 1fr))` }}>
                {proximos.map((d) => {
                  const helada = d.tmin !== null && d.tmin <= 0
                  const llueve = (d.lluvia_mm ?? 0) >= LLUVIA_MIN_MM
                  const Icono = helada ? IconoHelada : llueve ? IconoLluvia : IconoCalor
                  return (
                    <li key={d.fecha} aria-label={`${t('clima_dia_aria', { fecha: fechaCorta(d.fecha), min: numero(d.tmin), max: numero(d.tmax) })}${llueve ? t('clima_dia_aria_lluvia', { mm: numero(d.lluvia_mm) }) : ''}${helada ? t('clima_dia_aria_helada') : ''}`} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, borderRadius: 12, background: helada ? 'var(--precaucion-fondo)' : undefined, padding: '2px 0' }}>
                      <span style={{ fontSize: 'var(--fs-sm)', fontWeight: helada ? 'var(--fw-fuerte)' : 'var(--fw-medio)', color: helada ? 'var(--precaucion-texto)' : 'var(--texto-tenue)' }}>{diaSemana(d.fecha)}</span>
                      <Icono tamano={20} stroke={helada ? 'var(--precaucion-texto)' : llueve ? 'var(--agua)' : 'currentColor'} />
                      <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' }}>{numero(d.tmax)}°</span>
                      <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', color: 'var(--texto-tenue)' }}>{numero(d.tmin)}°</span>
                    </li>
                  )
                })}
              </ol>
            ) : (
              <p className="ps-cuerpo" style={{ margin: 0 }}>{t('clima_sin_pronostico')}</p>
            )}
          </section>

          <SenalesLocales idParcela={idParcela} />
          <MoonStrip />

          <Link to="/fuentes" className="ps-pad ps-atribucion" style={{ margin: 'auto 0 0', padding: '16px 20px 8px 20px', textDecoration: 'none' }}>
            {t('clima_fuentes')}
          </Link>
          <p className="ps-pad ps-atribucion" style={{ margin: 0, padding: '0 16px 32px 16px' }}>
            {t('clima_licencia_1')} <a href="https://www.met.no/en" target="_blank" rel="noopener noreferrer">MET Norway</a>, {t('clima_licencia_2')}{' '}
            <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>. {t('clima_licencia_3')}
          </p>
        </>
      ) : null}
    </Screen>
  )
}
