import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Screen, CabeceraPestana } from '../components/Screen'
import { Fila, Principal } from '../components/Accion'
import { Aviso } from '../components/Aviso'
import { Cuadro, Dato } from '../components/Cuadro'
import { SelectorParcelas } from '../components/SelectorParcelas'
import { TareasDelDia } from '../components/TareasDelDia'
import { IconoIncendio, IconoTelefono } from '../components/icons'
import { alertasClimaParcela, climaParcela, verParcela, type AlertaClima, type DiaClima, type DiaConFocos } from '../lib/api'
import { peligrosVigentes } from '../lib/alertas'
import { aIso, diaSemanaLargo, diasEntre, fechaCorta, nombreClave, numero } from '../lib/formato'
import { mayuscula } from '../lib/textoTarea'
import { usePredio } from '../state/PredioContext'
import { useCultivosDelDia } from '../state/useCultivosDelDia'
import { useGanado } from '../state/useGanado'
import { useI18n } from '../i18n'

// Un foco de calor se avisa en la portada si es de los últimos días; más viejo queda en Alertas.
const DIAS_FOCO_RECIENTE = 3
// Alertas de clima que no son un peligro del cultivo: su nombre sale de los textos de clima.
const CLIMA_SIN_DANO = new Set(['lluvia_fuerte', 'calentamiento_brusco', 'enfriamiento_brusco'])

// Hoy responde una pregunta: qué hago hoy. La tarea más urgente con su botón, lo que sigue, el tiempo y anotar algo.
export default function Inicio() {
  const { t } = useI18n()
  const { idParcela } = usePredio()
  const [hoy] = useState(() => aIso(new Date()))
  const titulo = `${mayuscula(diaSemanaLargo(hoy))} ${Number(hoy.slice(8))}`

  if (!idParcela) {
    return (
      <Screen>
        <CabeceraPestana>{titulo}</CabeceraPestana>
        <Principal titulo={t('inicio_sin_parcela_titulo')} detalle={t('hoy_sin_predio')}>
          <Link to="/terreno/perimetro" className="ps-btn">{t('inicio_sin_parcela_link')}</Link>
        </Principal>
      </Screen>
    )
  }
  return (
    <Screen>
      <CabeceraPestana>{titulo}</CabeceraPestana>
      <SelectorParcelas />
      <HoyDelPredio key={idParcela} idParcela={idParcela} hoy={hoy} />
    </Screen>
  )
}

function HoyDelPredio({ idParcela, hoy }: { idParcela: number; hoy: string }) {
  const { t } = useI18n()
  const { idCultivoActivo, setCultivoActivo } = usePredio()
  const { cultivos, error, recargar } = useCultivosDelDia(idParcela)
  const { datos: ganado, error: errorGanado } = useGanado(idParcela)
  const [focos, setFocos] = useState<DiaConFocos[]>([])
  const [diaClima, setDiaClima] = useState<DiaClima | null>(null)
  const [alertasClima, setAlertasClima] = useState<AlertaClima[]>([])
  const [anotando, setAnotando] = useState(false)

  useEffect(() => {
    let vigente = true
    verParcela(idParcela).then((p) => vigente && setFocos(p.incendios_cercanos.dias_con_focos)).catch(() => undefined)
    // El tiempo de hoy, de la misma serie diaria que la pantalla de Clima.
    climaParcela(idParcela, 2).then((c) => vigente && setDiaClima(c.dias.find((d) => d.fecha === c.hoy) ?? null)).catch(() => undefined)
    alertasClimaParcela(idParcela).then((a) => vigente && a.hay_datos && setAlertasClima(a.alertas)).catch(() => undefined)
    return () => {
      vigente = false
    }
  }, [idParcela])

  // Las pantallas que miran un solo cultivo (Reportar, Alertas) necesitan uno elegido.
  useEffect(() => {
    if (cultivos?.length && !cultivos.some((c) => c.id === idCultivoActivo)) setCultivoActivo(cultivos[0].id, cultivos[0].especie)
  }, [cultivos, idCultivoActivo, setCultivoActivo])

  const focoReciente = [...focos].reverse().find((d) => diasEntre(d.fecha, hoy) <= DIAS_FOCO_RECIENTE)
  const avisos = peligrosVigentes((cultivos ?? []).flatMap((c) => c.eventos), alertasClima, hoy)
    .map((p) => (CLIMA_SIN_DANO.has(p) ? t(`alerta_clima_${p}`) : nombreClave(p)))
  // Hasta que respondan los cultivos y los animales no se afirma que no hay nada que hacer.
  const cargando = (cultivos === null && !error) || (ganado === null && !errorGanado)
  const sinNada = cultivos?.length === 0 && ganado !== null && !ganado.hay_lotes
  const grados = (v: number | null | undefined) => (v == null ? '—' : `${numero(v)}°`)

  return (
    <>
      {focoReciente ? (
        <section role="alert" aria-labelledby="emerg" className="ps-banner-emergencia" style={{ margin: 'var(--space-3) var(--space-4) 0' }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
            <IconoIncendio stroke="#fff" tamano={28} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', opacity: 0.9 }}>{t('emergencia_aviso')}</span>
              <h2 id="emerg" style={{ margin: 0, fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-fuerte)', lineHeight: 1.1 }}>{t('inicio_foco_titulo')}</h2>
              <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' }}>
                {focoReciente.distancia_min_km !== null ? t('inicio_foco_distancia', { km: numero(focoReciente.distancia_min_km, 1) }) : ''}
                {t('inicio_foco_visto', { fecha: fechaCorta(focoReciente.fecha) })}
              </span>
            </div>
          </div>
          <div className="ps-grid-2">
            <Link to="/alertas" style={{ minHeight: 52, borderRadius: 16, background: 'var(--blanco)', color: 'var(--riesgo-texto)', textDecoration: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-fuerte)' }}>
              {t('inicio_ver_detalle')}
            </Link>
            <a href="tel:132" style={{ minHeight: 52, borderRadius: 16, border: '2px solid var(--blanco)', color: 'var(--blanco)', textDecoration: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--space-2)', fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-fuerte)' }}>
              <IconoTelefono stroke="#fff" />
              {t('inicio_bomberos')}
            </a>
          </div>
          <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', opacity: 0.95 }}>{t('inicio_foco_aviso')}</span>
        </section>
      ) : null}
      {cargando ? <p className="ps-pad ps-detalle" role="status" style={{ margin: 'var(--space-4) 0 0' }}>{t('cargando')}</p> : null}
      {error ? (
        <div className="ps-pad-16" style={{ marginTop: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Aviso tono="error" style={{ margin: 0 }}>{t('cultivos_error')}</Aviso>
          <button type="button" className="ps-btn-secundario" onClick={recargar}>{t('reintentar')}</button>
        </div>
      ) : null}

      {cargando || error ? null : sinNada ? (
        <Principal titulo={t('hoy_sin_nada')} detalle={t('hoy_sin_nada_det')}>
          <Link to="/cultivo" className="ps-btn">{t('buscador_titulo')}</Link>
          <Link to="/ganado" className="ps-btn-secundario">{t('nav_animales')}</Link>
        </Principal>
      ) : (
        <TareasDelDia
          hoy={hoy}
          idParcela={idParcela}
          cultivos={cultivos ?? []}
          lotes={ganado && !ganado.sin_evaluar ? ganado.lotes : []}
          onCambio={recargar}
          onCultivo={setCultivoActivo}
          extra={
            avisos.length ? (
              <Fila titulo={t(avisos.length === 1 ? 'hoy_avisos_uno' : 'hoy_avisos', { n: avisos.length })} detalle={avisos.join(', ')}>
                <Link to="/alertas" className="ps-btn-secundario">{t('hoy_revisar')}</Link>
              </Fila>
            ) : null
          }
        />
      )}

      <section aria-labelledby="tiempo-titulo" className="ps-pad-16" style={{ marginTop: 'var(--sep-seccion)' }}>
        <div className="ps-titulo-enlace">
          <h2 id="tiempo-titulo" className="ps-h2">{t('hoy_tiempo')}</h2>
          <Link to="/clima" className="ps-enlace">{t('clima_proximos_dias')}</Link>
        </div>
        <dl className="ps-tira">
          <Dato rotulo={t('hoy_maxima')} valor={grados(diaClima?.tmax)} />
          <Dato rotulo={t('hoy_minima')} valor={grados(diaClima?.tmin)} />
          <Dato rotulo={t('main_lluvia')} valor={diaClima?.lluvia_mm == null ? '—' : <>{numero(diaClima.lluvia_mm)} <small>mm</small></>} />
        </dl>
      </section>

      <section className="ps-pad-16" style={{ marginTop: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        <button type="button" className="ps-btn-secundario" aria-expanded={anotando} onClick={() => setAnotando(!anotando)}>{t('hoy_anotar_algo')}</button>
        {anotando ? (
          <div className="ps-grid-3">
            {cultivos?.length ? <Cuadro destino={cultivos.length === 1 ? '/reportar' : '/cultivo'} titulo={t('hoy_anotar_etapa')} /> : null}
            {cultivos?.length ? <Cuadro destino="/cultivo#labor" titulo={t('hoy_anotar_labor')} /> : null}
            <Cuadro destino="/reportar/observacion" titulo={t('hoy_anotar_senal')} />
          </div>
        ) : null}
      </section>
    </>
  )
}
