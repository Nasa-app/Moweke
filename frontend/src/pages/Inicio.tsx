import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Screen } from '../components/Screen'
import { MoonStrip } from '../components/MoonStrip'
import { EscenaTerreno } from '../components/EscenaTerreno'
import { SelectorCultivos } from '../components/SelectorCultivos'
import { SelectorParcelas } from '../components/SelectorParcelas'
import { SenalesLocales } from '../components/SenalesLocales'
import { TarjetaGanado } from '../components/TarjetaGanado'
import { TarjetaRiego } from '../components/TarjetaRiego'
import { TarjetaAguaTemporada } from '../components/TarjetaAguaTemporada'
import { TareasDelDia } from '../components/TareasDelDia'
import { useGanado } from '../state/useGanado'
import { IconoCalor, IconoCampana, IconoHelada, IconoIncendio, IconoInundacion, IconoLapiz, IconoLluvia, IconoAlerta, IconoOjo, IconoReportar, IconoSequia, IconoSol, IconoTelefono } from '../components/icons'
import { useSeguimiento } from '../state/useSeguimiento'
import { alertasClimaParcela, climaParcela, verParcela, type AlertaClima, type DiaClima, type DiaConFocos } from '../lib/api'
import { peligrosVigentes } from '../lib/alertas'
import { cieloDelDia } from '../lib/tiempo'
import { aIso, diasEntre, fechaCorta, nombreClave, nombreEspecie, nombreFase, numero } from '../lib/formato'
import { fasesLunares } from '../lib/luna'
import { VerdorParcelas } from '../components/VerdorParcelas'
import { PasosSiguientes } from '../components/PasosSiguientes'
import { ComoFunciona } from '../components/ComoFunciona'
import { useReportes } from '../state/useReportes'
import { useI18n } from '../i18n'
import { localeVigente } from '../i18n/dictionary'
import { Aviso } from '../components/Aviso'
import { Cuadro } from '../components/Cuadro'

// Un foco de calor se avisa en la portada si es de los últimos días; más viejo queda en Alertas.
const DIAS_FOCO_RECIENTE = 3
// Alertas de clima que no son un peligro del cultivo: su nombre sale de los textos de clima.
const CLIMA_SIN_DANO = new Set(['lluvia_fuerte', 'calentamiento_brusco', 'enfriamiento_brusco'])

export default function Inicio() {
  const { t } = useI18n()
  const { idParcela, cultivos, errorCultivos, activo, fenologia, aviso, cargando, recargar, setCultivoActivo } = useSeguimiento()
  const [focos, setFocos] = useState<DiaConFocos[]>([])

  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    setFocos([])
    verParcela(idParcela)
      .then((p) => vigente && setFocos(p.incendios_cercanos.dias_con_focos))
      .catch(() => vigente && setFocos([]))
    return () => {
      vigente = false
    }
  }, [idParcela])

  const { datos: ganado } = useGanado(idParcela)

  const { reportes: reportesCultivo, pendientes: reportesPendientes } = useReportes(activo?.id ?? null)
  const ultimoReporte = reportesPendientes[reportesPendientes.length - 1] ?? reportesCultivo?.[0] ?? null
  const [hoy] = useState(() => aIso(new Date()))
  const [diaClima, setDiaClima] = useState<DiaClima | null>(null)

  // El tiempo de hoy en el predio, de la misma serie diaria que la pantalla de Clima.
  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    setDiaClima(null)
    climaParcela(idParcela, 2)
      .then((c) => vigente && setDiaClima(c.dias.find((d) => d.fecha === c.hoy) ?? null))
      .catch(() => vigente && setDiaClima(null))
    return () => {
      vigente = false
    }
  }, [idParcela])

  // Los cambios fuertes de clima que muestra Alertas; null mientras no se sabe.
  const [alertasClima, setAlertasClima] = useState<AlertaClima[] | null>(null)
  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    setAlertasClima(null)
    alertasClimaParcela(idParcela)
      .then((a) => vigente && a.hay_datos && setAlertasClima(a.alertas))
      .catch(() => undefined)
    return () => {
      vigente = false
    }
  }, [idParcela])
  const focoReciente = [...focos].reverse().find((d) => diasEntre(d.fecha, hoy) <= DIAS_FOCO_RECIENTE)
  // Avisos vigentes, cada uno con su ícono: un foco de calor reciente, los daños en curso o por venir y los cambios
  // fuertes de clima.
  const ICONO_PELIGRO: Record<string, typeof IconoCampana> = {
    helada: IconoHelada, calor: IconoCalor, sequia: IconoSequia, anegamiento: IconoInundacion, tizon: IconoLluvia,
    lluvia_fuerte: IconoLluvia, calentamiento_brusco: IconoCalor, enfriamiento_brusco: IconoHelada,
  }
  const alertas: { clave: string; nombre: string; Icono: typeof IconoCampana }[] = []
  if (focoReciente) alertas.push({ clave: 'incendio', nombre: t('inicio_foco_cerca'), Icono: IconoIncendio })
  for (const peligro of peligrosVigentes((fenologia?.fases ?? []).flatMap((f) => f.eventos), alertasClima ?? [], hoy)) {
    const nombre = CLIMA_SIN_DANO.has(peligro) ? t(`alerta_clima_${peligro}`) : nombreClave(peligro)
    alertas.push({ clave: peligro, nombre, Icono: ICONO_PELIGRO[peligro] ?? IconoCampana })
  }
  // "Ninguna" solo si de verdad se revisó: sin datos de clima no se afirma que no hay alertas.
  const alertasRevisadas = alertasClima !== null && !cargando
  const cielo = diaClima ? cieloDelDia(diaClima.codigo_tiempo, diaClima.lluvia_mm) : null
  const etapas = fenologia?.etapas ?? []
  const proxima = fenologia?.etapas.find((e) => e.fecha !== null && e.fecha > hoy)

  return (
    <Screen>
      <div style={{ padding: '48px 20px 0 20px', display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          <span className="ps-contexto">
            {new Date().toLocaleDateString(localeVigente(), { weekday: 'long', day: 'numeric', month: 'short' })}
          </span>
          <h1 style={{ margin: 0, fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: 'var(--fs-2xl)', lineHeight: 1.05 }}>{t('inicio_titulo')}</h1>
        </div>
      </div>

      <SelectorParcelas />

      {focoReciente ? (
        <section role="alert" aria-labelledby="emerg" className="ps-banner-emergencia" style={{ margin: '12px 16px 0 16px' }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
            <IconoIncendio stroke="#fff" tamano={28} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 700, opacity: 0.9 }}>{t('emergencia_aviso')}</span>
              <h2 id="emerg" style={{ margin: 0, fontSize: 'var(--fs-xl)', fontWeight: 700, lineHeight: 1.1 }}>{t('inicio_foco_titulo')}</h2>
              <span style={{ fontSize: 'var(--fs-md)', fontWeight: 700 }}>
                {focoReciente.distancia_min_km !== null ? t('inicio_foco_distancia', { km: numero(focoReciente.distancia_min_km, 1) }) : ''}
                {t('inicio_foco_visto', { fecha: fechaCorta(focoReciente.fecha) })}
              </span>
            </div>
          </div>
          <div className="ps-grid-2">
            <Link to="/alertas" style={{ minHeight: 52, borderRadius: 16, background: 'var(--blanco)', color: 'var(--riesgo-texto)', textDecoration: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--fs-lg)', fontWeight: 700 }}>
              {t('inicio_ver_detalle')}
            </Link>
            <a href="tel:132" style={{ minHeight: 52, borderRadius: 16, border: '2px solid var(--blanco)', color: 'var(--blanco)', textDecoration: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, fontSize: 'var(--fs-lg)', fontWeight: 700 }}>
              <IconoTelefono stroke="#fff" />
              {t('inicio_bomberos')}
            </a>
          </div>
          <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 700, opacity: 0.95 }}>{t('inicio_foco_aviso')}</span>
        </section>
      ) : null}

      <SelectorCultivos cultivos={cultivos} activo={activo} onElegir={setCultivoActivo} />

      <TareasDelDia
        hoy={hoy}
        idParcela={idParcela}
        idCultivo={activo?.id ?? null}
        especie={activo?.especie ?? null}
        riego={fenologia?.riego ?? null}
        eventos={(fenologia?.fases ?? []).flatMap((f) => f.eventos)}
        lotes={ganado && !ganado.sin_evaluar ? ganado.lotes : []}
        onCambio={recargar}
      />

      {idParcela ? (
        <section aria-labelledby="anotar-titulo" className="ps-pad-16" style={{ marginTop: 14 }}>
          <h2 id="anotar-titulo" className="ps-h2" style={{ margin: '0 4px 8px' }}>{t('hoy_anotar_titulo')}</h2>
          <div className="ps-grid-3">
            {activo ? <Cuadro variante="boton" destino="/reportar" icono={<IconoReportar tamano={26} />} titulo={t('hoy_anotar_etapa')} /> : null}
            {activo ? <Cuadro variante="boton" destino="/cultivo" icono={<IconoLapiz tamano={26} />} titulo={t('hoy_anotar_labor')} /> : null}
            <Cuadro variante="boton" destino="/reportar/observacion" icono={<IconoOjo tamano={26} />} titulo={t('hoy_anotar_senal')} />
          </div>
        </section>
      ) : null}

      <div style={{ position: 'relative', margin: '14px 16px 0 16px' }}>
        <EscenaTerreno conCultivo={activo !== null} etiqueta={t('inicio_escena_aria')} />
        {diaClima && (diaClima.tmax !== null || cielo) ? (
          <Link
            to="/clima"
            aria-label={`${t('inicio_hoy')}${cielo ? `: ${cielo.texto.toLowerCase()}` : ''}${diaClima.tmax !== null ? t('inicio_aria_maxima', { n: numero(diaClima.tmax) }) : ''}${diaClima.tmin !== null ? t('inicio_aria_minima', { n: numero(diaClima.tmin) }) : ''}${t('inicio_aria_ver_clima')}`}
            style={{ position: 'absolute', top: '3%', left: '4%', minHeight: 48, padding: '4px 14px 4px 10px', borderRadius: 24, background: 'var(--blanco)', boxShadow: 'var(--sombra-1)', color: 'var(--carbon)', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 8 }}
          >
            {cielo ? <span style={{ color: 'var(--agua)', display: 'flex' }}><cielo.Icono tamano={28} /></span> : null}
            <span style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.05 }}>
              <span style={{ fontSize: 'var(--fs-lg)', fontWeight: 700 }}>
                {diaClima.tmax !== null ? `${numero(diaClima.tmax)}°` : ''}
                {diaClima.tmin !== null ? <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 700, color: 'var(--texto-tenue)' }}> / {numero(diaClima.tmin)}°</span> : null}
              </span>
              {cielo ? <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 700, color: 'var(--texto-tenue)' }}>{cielo.texto}</span> : null}
            </span>
          </Link>
        ) : null}
        {alertas.length ? (
          <Link
            to="/alertas"
            aria-label={t('inicio_aria_avisos', { lista: alertas.map((a) => a.nombre).join(', ') })}
            style={{ position: 'absolute', top: '9%', right: '4%', minHeight: 48, padding: '4px 12px', borderRadius: 24, background: 'var(--blanco)', boxShadow: 'var(--sombra-1)', color: 'var(--riesgo-texto)', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 8 }}
          >
            {alertas.slice(0, 3).map(({ clave, Icono }) => (
              <Icono key={clave} tamano={26} />
            ))}
            {alertas.length > 3 ? <span style={{ fontSize: 'var(--fs-md)', fontWeight: 700 }}>+{alertas.length - 3}</span> : null}
          </Link>
        ) : null}
        <span style={{ position: 'absolute', left: '4%', bottom: '10%', minHeight: 30, padding: '0 12px', borderRadius: 15, background: 'var(--blanco)', boxShadow: 'var(--sombra-1)', fontSize: 'var(--fs-md)', fontWeight: 700, display: 'flex', alignItems: 'center' }}>
          {t(`inicio_luna_${fasesLunares().fases[fasesLunares().actual].tipo}`)}
        </span>
        {activo ? (
          <span style={{ position: 'absolute', left: '24%', top: '52%', minHeight: 30, padding: '0 12px', borderRadius: 15, background: 'var(--blanco)', boxShadow: 'var(--sombra-1)', fontSize: 'var(--fs-md)', fontWeight: 700, display: 'flex', alignItems: 'center' }}>
            {nombreEspecie(activo.especie)}
          </span>
        ) : null}
      </div>

      <div className="ps-pad-16" style={{ marginTop: 14, textAlign: 'center' }}>
        {!idParcela ? (
          <>
            <h2 style={{ margin: 0, fontSize: 'var(--fs-xl)', fontWeight: 700, lineHeight: 1.1 }}>{t('inicio_sin_parcela_titulo')}</h2>
            <p style={{ margin: '4px 0 0', fontSize: 'var(--fs-md)', fontWeight: 700, color: 'var(--texto-tenue)' }}>
              <Link to="/terreno/perimetro">{t('inicio_sin_parcela_link')}</Link> {t('inicio_sin_parcela_resto')}
            </p>
          </>
        ) : activo ? (
          <>
            <h2 style={{ margin: 0, fontSize: 'var(--fs-2xl)', fontWeight: 700, lineHeight: 1.1 }}>
              {nombreEspecie(activo.especie)}
              {fenologia?.fase_actual ? `: ${nombreFase(fenologia.fase_actual).toLowerCase()}` : ''}
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: 'var(--fs-lg)', fontWeight: 700, color: 'var(--texto-tenue)' }}>
              {t(activo.fecha_siembra > hoy ? 'inicio_siembra_planeada' : 'inicio_sembrado', { fecha: fechaCorta(activo.fecha_siembra) })}
              {proxima?.fecha ? t('inicio_etapa_hacia', { etapa: nombreClave(proxima.etapa).toLowerCase(), fecha: fechaCorta(proxima.fecha) }) : ''}
            </p>
            {aviso ? <p className="ps-lectura" style={{ margin: '6px 0 0' }}>{aviso}</p> : null}
            {fenologia?.calendario_aproximado ? <p className="ps-lectura" role="note" style={{ margin: '6px 0 0' }}>{t('main_calendario_aproximado')}</p> : null}
            {ultimoReporte ? (
              <p className="ps-lectura" style={{ margin: '6px 0 0' }}>
                {t('inicio_ultimo_reporte', { fase: t(`reportar_fase_${ultimoReporte.fase}`).toLowerCase(), fecha: fechaCorta(ultimoReporte.fecha) })}
                {reportesPendientes.length ? ` · ${t('reportes_por_enviar').toLowerCase()}` : ''}
              </p>
            ) : null}
            {etapas.length ? (
              <ol aria-label={t('inicio_etapas_aria')} style={{ margin: '14px 0 0', padding: 0, listStyle: 'none', display: 'grid', gridTemplateColumns: `repeat(${etapas.length}, minmax(0, 1fr))`, gap: 6 }}>
                {etapas.map((e, i) => {
                  const pasada = e.fecha !== null && e.fecha <= hoy
                  const actual = !pasada && (i === 0 || etapas[i - 1].fecha !== null && etapas[i - 1].fecha! <= hoy)
                  return (
                    <li key={e.etapa} aria-current={actual ? 'step' : undefined} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <span aria-hidden="true" style={{ height: 8, borderRadius: 4, background: pasada ? 'var(--verde)' : actual ? 'var(--menta)' : 'var(--hundido)' }} />
                      <span style={{ fontSize: 'var(--fs-sm)', fontWeight: actual || pasada ? 700 : 500, color: actual ? 'var(--verde)' : 'var(--texto-tenue)', lineHeight: 1.1 }}>
                        {nombreClave(e.etapa)}
                        <span className="visually-hidden">{pasada ? t('inicio_etapa_paso') : actual ? t('inicio_etapa_ahora') : ''}</span>
                      </span>
                    </li>
                  )
                })}
              </ol>
            ) : null}
          </>
        ) : cultivos ? (
          <>
            <h2 style={{ margin: 0, fontSize: 'var(--fs-xl)', fontWeight: 700, lineHeight: 1.1 }}>{t('inicio_sin_cultivos_titulo')}</h2>
            <p style={{ margin: '4px 0 0', fontSize: 'var(--fs-md)', fontWeight: 700, color: 'var(--texto-tenue)' }}>
              <Link to="/cultivo">{t('inicio_agrega_sembraste')}</Link> {t('inicio_sin_cultivos_o')} <Link to="/especies">{t('inicio_sin_cultivos_mira')}</Link>.
            </p>
          </>
        ) : errorCultivos ? (
          <>
            <Aviso tono="error" style={{ margin: 0 }}>{t('cultivos_error')}</Aviso>
            <button type="button" className="ps-btn-secundario" onClick={recargar} style={{ marginTop: 10 }}>{t('reintentar')}</button>
          </>
        ) : null}
        {cargando ? <p className="ps-nota">{t('cargando')}</p> : null}
      </div>

      {idParcela === null || cultivos !== null ? <PasosSiguientes tieneParcela={idParcela !== null} tieneCultivos={(cultivos?.length ?? 0) > 0} /> : null}


      {activo && fenologia ? (
        <TarjetaRiego riego={fenologia.riego} idCultivo={activo.id} hoy={fenologia.hoy} onCambio={recargar} />
      ) : null}
      {activo && fenologia ? <TarjetaAguaTemporada idCultivo={activo.id} resumen /> : null}

      {idParcela ? <SenalesLocales idParcela={idParcela} /> : null}

      {idParcela ? <TarjetaGanado datos={ganado} /> : null}

      {idParcela ? (
        <div className="ps-grid-2" style={{ margin: '14px 16px 0 16px' }}>
          <Cuadro
            variante="boton"
            tono="clima"
            destino="/clima"
            icono={cielo ? <cielo.Icono tamano={26} /> : <IconoSol tamano={26} />}
            esquina={diaClima?.tmax != null ? `${numero(diaClima.tmax)}°${diaClima.tmin != null ? ` / ${numero(diaClima.tmin)}°` : ''}` : undefined}
            titulo={t('clima_titulo')}
            detalle={t('hoy_clima_det')}
          />
          <Cuadro
            variante="boton"
            tono={alertas.length ? 'riesgo' : 'neutro'}
            destino="/alertas"
            icono={<IconoAlerta tamano={26} />}
            esquina={alertas.length ? String(alertas.length) : alertasRevisadas ? t('hoy_alertas_ninguna') : undefined}
            titulo={t('alertas_titulo')}
            detalle={t('hoy_alertas_det')}
          />
        </div>
      ) : null}

      <VerdorParcelas />

      <ComoFunciona />

      <MoonStrip />
    </Screen>
  )
}
