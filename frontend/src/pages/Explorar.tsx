import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Screen } from '../components/Screen'
import { alertasClimaParcela, climaEnPunto, type AlertasClima, type ClimaZona } from '../lib/api'
import { diaSemana, fechaCorta, numero, textoAlertaClima } from '../lib/formato'
import { cieloDelDia } from '../lib/tiempo'
import { Chip } from '../components/Chip'
import { useAuth } from '../state/AuthContext'
import { usePredio } from '../state/PredioContext'
import { useI18n } from '../i18n'

// El tiempo donde está la persona, sin necesidad de registro: se pide la ubicación del dispositivo y no se supone ningún país.
export default function Explorar() {
  const { t } = useI18n()
  const { autenticado } = useAuth()
  const { idParcela } = usePredio()
  const [alertas, setAlertas] = useState<AlertasClima | null>(null)
  const [alertasFallan, setAlertasFallan] = useState(false)
  const [lugar, setLugar] = useState<[number, number] | null>(null)
  const [sinUbicacion, setSinUbicacion] = useState(false)
  const [intento, setIntento] = useState(0)
  const [clima, setClima] = useState<ClimaZona | null>(null)
  const [falla, setFalla] = useState(false)

  useEffect(() => {
    setSinUbicacion(false)
    if (!('geolocation' in navigator)) {
      setSinUbicacion(true)
      return
    }
    let vigente = true
    navigator.geolocation.getCurrentPosition(
      (pos) => vigente && setLugar([pos.coords.latitude, pos.coords.longitude]),
      () => vigente && setSinUbicacion(true),
      { timeout: 10000, maximumAge: 300000 },
    )
    return () => {
      vigente = false
    }
  }, [intento])

  useEffect(() => {
    if (!lugar) return
    let vigente = true
    setClima(null)
    setFalla(false)
    climaEnPunto(lugar[0], lugar[1])
      .then((c) => vigente && setClima(c))
      .catch(() => vigente && setFalla(true))
    return () => {
      vigente = false
    }
  }, [lugar])

  useEffect(() => {
    if (!idParcela || !autenticado) return
    let vigente = true
    alertasClimaParcela(idParcela)
      .then((a) => vigente && setAlertas(a))
      .catch(() => vigente && setAlertasFallan(true))
    return () => {
      vigente = false
    }
  }, [idParcela, autenticado])

  const cielo = clima ? cieloDelDia(clima.codigo_tiempo, clima.lluvia_hoy_mm) : null

  return (
    <Screen>
      {clima ? (
        <section aria-labelledby="zona" style={{ padding: '48px 16px 16px 16px', borderRadius: '0 0 32px 32px', background: 'var(--verde)', color: 'var(--blanco)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)' }}>
            <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' }}>{t('explorar_tu_ubicacion')}</span>
            <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', opacity: 0.9 }}>{clima ? t('explorar_hoy_fecha', { fecha: fechaCorta(clima.hoy) }) : ''}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <h1 id="zona" style={{ margin: 0, fontSize: 'var(--fs-3xl)', fontWeight: 'var(--fw-titulo)', lineHeight: 1 }}>
                {clima ? `${numero(clima.temperatura_c)}°` : '—'}
              </h1>
              <span style={{ fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-fuerte)' }}>{cielo?.texto ?? (sinUbicacion ? t('explorar_sin_ubicacion') : falla ? t('explorar_sin_datos') : '')}</span>
            </div>
          </div>
          <dl style={{ margin: 0, padding: '10px 6px', borderRadius: 20, background: 'rgba(255,255,255,.12)', display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', textAlign: 'center' }}>
            <div style={{ display: 'flex', flexDirection: 'column-reverse', gap: 2 }}>
              <dt style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', opacity: 0.9 }}>{t('explorar_humedad')}</dt>
              <dd style={{ margin: 0, fontSize: 'var(--fs-2xl)', fontWeight: 'var(--fw-titulo)' }}>{clima ? `${numero(clima.humedad_relativa)}%` : '—'}</dd>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column-reverse', gap: 2, borderLeft: '1px solid rgba(255,255,255,.25)', borderRight: '1px solid rgba(255,255,255,.25)' }}>
              <dt style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', opacity: 0.9 }}>{t('explorar_lluvia')}</dt>
              <dd style={{ margin: 0, fontSize: 'var(--fs-2xl)', fontWeight: 'var(--fw-titulo)' }}>{clima ? `${numero(clima.lluvia_hoy_mm, 1)} mm` : '—'}</dd>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column-reverse', gap: 2 }}>
              <dt style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', opacity: 0.9 }}>{t('explorar_viento')}</dt>
              <dd style={{ margin: 0, fontSize: 'var(--fs-2xl)', fontWeight: 'var(--fw-titulo)' }}>{clima ? `${numero(clima.viento_kmh)} km/h` : '—'}</dd>
            </div>
          </dl>
          {sinUbicacion ? (
            <button type="button" onClick={() => setIntento((n) => n + 1)} className="ps-btn-secundario" style={{ alignSelf: 'flex-start' }}>
              {t('explorar_reintentar_ubicacion')}
            </button>
          ) : null}
        </section>
      ) : (
        <section aria-labelledby="zona" className="ps-card" style={{ margin: '56px var(--space-4) 0', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <h1 id="zona" className="ps-h2" style={{ margin: 0 }}>{t('explorar_tu_ubicacion')}</h1>
          <p className="ps-cuerpo" style={{ margin: 0 }} role="status">
            {sinUbicacion ? t('explorar_sin_ubicacion') : falla ? t('explorar_sin_datos') : t('explorar_cargando')}
          </p>
          {sinUbicacion ? (
            <button type="button" onClick={() => setIntento((n) => n + 1)} className="ps-btn-secundario" style={{ alignSelf: 'flex-start' }}>
              {t('explorar_reintentar_ubicacion')}
            </button>
          ) : null}
        </section>
      )}

      <h2 className="ps-h2" style={{ margin: 'var(--space-4) var(--space-4) 0' }}>
        {t('lo_nuevo_zona')}
      </h2>
      <div className="ps-grid-2 ps-pad-16" style={{ marginTop: 'var(--space-3)' }}>
        {clima ? (
          <Link to="/fuentes" className="ps-card" style={{ textDecoration: 'none', color: 'var(--carbon)', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span className="ps-chip ps-chip-clima" style={{ alignSelf: 'flex-start' }}>
              {t('explorar_pronostico')}
            </span>
            <span className="ps-detalle">{t('explorar_nov_heladas')}</span>
            <b style={{ fontSize: 'var(--fs-2xl)', fontWeight: 'var(--fw-titulo)', lineHeight: 1 }}>
              {clima.primera_helada ? t('explorar_helada_dia', { dia: diaSemana(clima.primera_helada) }) : t('explorar_helada_ninguna')}
            </b>
          </Link>
        ) : null}
      </div>

      {idParcela && autenticado ? (
        <section aria-labelledby="alertas-parcela" style={{ marginTop: 'var(--sep-seccion)' }}>
          <div style={{ margin: '0 var(--space-4)', display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
            <h2 id="alertas-parcela" className="ps-h2" style={{ margin: 0 }}>
              {t('explorar_alertas_titulo')}
            </h2>
            <Link to="/alertas" className="ps-enlace">{t('explorar_alertas_ver')}</Link>
          </div>
          <div className="ps-pad-16" style={{ marginTop: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            {alertas?.alertas.map((a) => {
              const { titulo, cifra } = textoAlertaClima(a)
              return (
                <Link key={`${a.tipo}-${a.primer_dia}`} to="/alertas" className="ps-card" style={{ textDecoration: 'none', color: 'var(--carbon)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--space-2)' }}>
                    <b style={{ fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-fuerte)' }}>{titulo}</b>
                    <Chip tono={a.fuerte ? 'riesgo' : 'precaucion'}>{a.primer_dia === a.ultimo_dia ? fechaCorta(a.primer_dia) : `${fechaCorta(a.primer_dia)} – ${fechaCorta(a.ultimo_dia)}`}</Chip>
                  </div>
                  <span className="ps-detalle">{cifra}</span>
                </Link>
              )
            })}
            {alertas && alertas.hay_datos && alertas.alertas.length === 0 ? (
              <div className="ps-card-plana" style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' }}>{t('explorar_alertas_ninguna', { fecha: fechaCorta(alertas.hasta ?? alertas.hoy) })}</div>
            ) : null}
            {alertas && !alertas.hay_datos ? <p className="ps-nota" style={{ margin: 0 }}>{t('explorar_alertas_sin_datos')}</p> : null}
            {alertasFallan ? <p className="ps-nota" style={{ margin: 0 }}>{t('explorar_alertas_fallo')}</p> : null}
            {!alertas && !alertasFallan ? <p className="ps-nota" style={{ margin: 0 }}>{t('cargando')}</p> : null}
          </div>
        </section>
      ) : null}

      {clima ? (
        <p className="ps-lectura" style={{ margin: 'var(--space-3) var(--space-4) 0' }}>
          {t('explorar_fuente_1')} <a href="https://www.met.no/en" target="_blank" rel="noopener noreferrer">MET Norway</a> (CC BY 4.0)
        </p>
      ) : null}

      <section aria-labelledby="cta-predio" className="ps-pad-16" style={{ margin: 'var(--sep-seccion) var(--space-4) 0', padding: 14, borderRadius: 24, background: 'var(--menta)', display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <h2 id="cta-predio" className="ps-h2">
            {t('datos_predio')}
          </h2>
          <span className="ps-contexto">{t('analisis_terreno')}</span>
        </div>
      </section>

      <div style={{ marginTop: 'auto', padding: '18px 16px 32px 16px', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
        <Link to={autenticado ? '/terreno/perimetro?desde=onboarding' : '/sesion'} className="ps-btn">
          {t('agregar_predio')}
        </Link>
        <Link to="/hoy" className="ps-btn-texto">
          {t('seguir_mirando')}
        </Link>
      </div>
    </Screen>
  )
}
