import { useEffect, useMemo, useRef, useState } from 'react'
import { Escena3D, type Capa } from './Escena3D'
import {
  abrigo, diaDelAnio, fechaDelDia, horaTexto, mascaraPredio, offsetUtc, porcentaje, posicionSolar, rumboEnPalabras,
  salidaYPuesta, sombra, type AguaLocal, type Escena,
} from '../lib/escena3d'
import { nombreMes, numero } from '../lib/formato'
import { useI18n } from '../i18n'

// Vista para quien no es técnico: el terreno en 3D con dos barras (fecha y hora), botones de un toque y frases cortas.
const VERANO = diaDelAnio(12, 21)
const INVIERNO = diaDelAnio(6, 21)
const HORA_MIN = 4
const HORA_MAX = 22.5

function hoyEnChile(): { dia: number; hora: number; anio: number } {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Santiago', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric' })
    .formatToParts(new Date())
  const v = (t: string) => Number(p.find((x) => x.type === t)?.value)
  return { anio: v('year'), dia: diaDelAnio(v('month'), v('day')), hora: Math.min(18, Math.max(9, v('hour'))) }
}

export function VistaSolViento({ escena, inicial, agua }: { escena: Escena; inicial?: { dia?: number; hora?: number; capa?: Capa }; agua?: AguaLocal | null }) {
  const { t } = useI18n()
  const inicio = useMemo(hoyEnChile, [])
  const [dia, setDia] = useState(inicial?.dia ?? inicio.dia)
  const [hora, setHora] = useState(inicial?.hora ?? inicio.hora)
  const [capa, setCapa] = useState<Capa>(inicial?.capa ?? 'ninguna')
  const [andando, setAndando] = useState(false)
  const rosa = useRef<SVGGElement>(null)

  const { lat, lon } = escena.origen
  const { mes, dia: diaMes } = fechaDelDia(dia)
  const offset = useMemo(() => offsetUtc(inicio.anio, mes, diaMes), [inicio.anio, mes, diaMes])
  const sol = posicionSolar(lat, lon, mes, diaMes, hora, offset)
  const luz = useMemo(() => salidaYPuesta(lat, lon, mes, diaMes, offset), [lat, lon, mes, diaMes, offset])
  const arco = useMemo(() => {
    const puntos = []
    for (let h = 0; h <= 24; h += 1 / 6) puntos.push({ ...posicionSolar(lat, lon, mes, diaMes, h, offset), hora: Math.round(h * 6) / 6 })
    return puntos
  }, [lat, lon, mes, diaMes, offset])
  const viento = escena.viento_mensual?.[mes - 1] ?? null
  const predio = useMemo(() => (escena.arboles ? mascaraPredio(escena.arboles, escena.perimetro) : null), [escena])
  const abrigoMes = useMemo(() => (escena.arboles && viento ? abrigo(escena.arboles, viento.desde_grados) : null), [escena, viento])
  const sombraAhora = useMemo(
    () => (capa === 'sombra' && escena.arboles ? sombra(escena.relieve, escena.arboles, sol.azimut, sol.elevacion) : null),
    // La sombra cambia con el sol, no con cada décima de grado: se redondea para no recalcular en cada cuadro.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [capa, escena, Math.round(sol.azimut * 2), Math.round(sol.elevacion * 2)])
  const mascara = capa === 'sombra' ? sombraAhora : capa === 'abrigo' ? abrigoMes : null

  // "Ver pasar el día": la hora avanza de la salida a la puesta del sol y vuelve a empezar.
  useEffect(() => {
    if (!andando) return
    const desde = Math.max(HORA_MIN, (luz.salida ?? 6) - 0.25)
    const hasta = Math.min(HORA_MAX, (luz.puesta ?? 20) + 0.25)
    const id = window.setInterval(() => setHora((h) => (h + 0.05 > hasta || h < desde ? desde : h + 0.05)), 60)
    return () => window.clearInterval(id)
  }, [andando, luz])

  const rumbo = (g: number) => t(`rumbo_${rumboEnPalabras(g)}`)
  const nombreDelMes = nombreMes(mes - 1)
  const textoSol = sol.elevacion <= 0
    ? t('sol_noche')
    : t(sol.elevacion >= 35 ? 'sol_alto' : 'sol_bajo', { grados: Math.round(sol.elevacion), rumbo: rumbo(sol.azimut) })
  const horasLuz = luz.salida !== null && luz.puesta !== null ? luz.puesta - luz.salida : null

  const boton = (activo: boolean): React.CSSProperties => ({
    minHeight: 48, padding: '8px 14px', borderRadius: 999, border: `2px solid ${activo ? 'var(--verde)' : 'var(--linea)'}`,
    background: activo ? 'var(--menta)' : 'var(--blanco)', color: 'var(--carbon)', fontFamily: 'var(--font-texto)',
    fontSize: 'var(--fs-md)', fontWeight: 'var(--fw-medio)', cursor: 'pointer',
  })

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ position: 'relative', height: 'min(62vh, 560px)', minHeight: 340, borderRadius: 18, overflow: 'hidden', background: 'var(--cielo)' }}>
        <Escena3D
          escena={escena} azimut={sol.azimut} elevacion={sol.elevacion} arco={arco} viento={viento} abrigoViento={abrigoMes}
          capa={capa} mascara={mascara} predio={predio} agua={agua}
          onRumbo={(g) => rosa.current?.setAttribute('transform', `rotate(${-g} 48 48)`)}
        />
        <svg width="96" height="96" viewBox="0 0 96 96" role="img" aria-label={t('sol_rosa')}
          style={{ position: 'absolute', top: 10, right: 10, filter: 'drop-shadow(0 1px 3px rgba(0,0,0,.25))' }}>
          <circle cx="48" cy="48" r="44" fill="rgba(255,255,255,.92)" />
          <g ref={rosa}>
            {[['N', 0], ['E', 90], ['S', 180], ['O', 270]].map(([l, g]) => (
              <text key={l} x="48" y="20" textAnchor="middle" transform={`rotate(${g} 48 48)`}
                style={{ font: "600 15px 'Atkinson Hyperlegible Next', system-ui", fill: l === 'N' ? 'var(--semaforo-rojo)' : 'var(--carbon)' }}>{l}</text>
            ))}
            <path d="M48 26 L53 48 L48 44 L43 48 Z" fill="var(--semaforo-rojo)" />
            <path d="M48 70 L53 48 L48 52 L43 48 Z" fill="var(--borde-control)" />
            {viento ? (
              <g transform={`rotate(${viento.desde_grados} 48 48)`}>
                <path d="M48 6 L48 34" stroke="var(--agua)" strokeWidth="4" strokeLinecap="round" />
                <path d="M41 28 L48 38 L55 28" fill="none" stroke="var(--agua)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
              </g>
            ) : null}
            {sol.elevacion > 0 ? <circle cx={48 + 38 * Math.sin((sol.azimut * Math.PI) / 180)} cy={48 - 38 * Math.cos((sol.azimut * Math.PI) / 180)} r="6" fill="var(--mapa-sol)" stroke="var(--ilus-sol)" /> : null}
          </g>
        </svg>
        <p className="ps-detalle" style={{ position: 'absolute', left: 12, bottom: 8, margin: 0, color: 'var(--carbon)', background: 'rgba(255,255,255,.8)', borderRadius: 8, padding: '2px 8px' }}>
          {t('sol_gira')}
        </p>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button type="button" style={boton(dia === VERANO)} onClick={() => { setDia(VERANO); setHora(13) }}>☀️ {t('sol_verano')}</button>
        <button type="button" style={boton(dia === INVIERNO)} onClick={() => { setDia(INVIERNO); setHora(13) }}>❄️ {t('sol_invierno')}</button>
        <button type="button" style={boton(capa === 'sombra' && hora === 14)} onClick={() => { setAndando(false); setHora(14); setCapa('sombra') }}>🌳 {t('sol_sombra_14')}</button>
        <button type="button" style={boton(capa === 'abrigo')} onClick={() => setCapa('abrigo')}>🌬️ {t('sol_donde_abriga')}</button>
        {agua ? <button type="button" style={boton(capa === 'agua')} onClick={() => setCapa('agua')}>💧 {t('sol_agua')}</button> : null}
        {escena.energia?.disponible ? <button type="button" style={boton(capa === 'energia')} onClick={() => setCapa('energia')}>⚡ {t('sol_energia')}</button> : null}
        <button type="button" style={boton(andando)} onClick={() => setAndando((x) => !x)}>{andando ? `⏸ ${t('sol_pausa')}` : `▶ ${t('sol_ver_dia')}`}</button>
        {capa !== 'ninguna' ? <button type="button" style={boton(false)} onClick={() => setCapa('ninguna')}>{t('sol_quitar_color')}</button> : null}
      </div>

      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--fs-md)', fontWeight: 'var(--fw-medio)' }}>
          <span>{t('sol_fecha')}</span><span>{diaMes} {nombreDelMes}</span>
        </span>
        <input type="range" min={1} max={365} value={dia} onChange={(e) => setDia(Number(e.target.value))} style={{ width: '100%', accentColor: 'var(--verde)' }} />
      </label>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--fs-md)', fontWeight: 'var(--fw-medio)' }}>
          <span>{t('sol_hora')}</span><span>{horaTexto(hora)}</span>
        </span>
        <input type="range" min={HORA_MIN} max={HORA_MAX} step={0.25} value={hora}
          onChange={(e) => { setAndando(false); setHora(Number(e.target.value)) }} style={{ width: '100%', accentColor: 'var(--ilus-sol)' }} />
      </label>

      <div className="ps-card" style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 'var(--fs-md)' }}>
        {luz.salida !== null && luz.puesta !== null && horasLuz !== null ? (
          <p style={{ margin: 0 }}>☀️ {t('sol_salida_puesta', { salida: horaTexto(luz.salida), puesta: horaTexto(luz.puesta), horas: `${Math.floor(horasLuz)} h ${Math.round((horasLuz % 1) * 60)} min` })}</p>
        ) : null}
        <p style={{ margin: 0 }}>{textoSol}</p>
        <p style={{ margin: 0 }}>
          🌬️ {viento
            ? t('sol_viento', { mes: nombreDelMes, rumbo: rumbo(viento.desde_grados), pct: viento.frecuencia_pct, kmh: numero(viento.velocidad_media_ms * 3.6) })
            : t('sol_sin_viento')}
        </p>
        {capa === 'sombra' && sombraAhora && predio ? <p style={{ margin: 0, fontWeight: 'var(--fw-fuerte)' }}>{t('sol_pct_sombra', { hora: horaTexto(hora), pct: porcentaje(sombraAhora, predio) })}</p> : null}
        {capa === 'abrigo' && abrigoMes && predio ? <p style={{ margin: 0, fontWeight: 'var(--fw-fuerte)' }}>{t('sol_pct_abrigo', { mes: nombreDelMes, pct: porcentaje(abrigoMes, predio) })}</p> : null}
        {capa === 'energia' && escena.energia?.disponible ? <TextoEnergia escena={escena} /> : null}
        {capa === 'agua' && agua ? (
          <>
            <p style={{ margin: 0 }}>💧 {t('sol_agua_texto', { alto: numero(agua.alto?.altitud_m ?? 0), bajo: numero(agua.bajo?.altitud_m ?? 0), d: numero(agua.desnivel_m ?? 0) })}</p>
            {!agua.confiable && agua.motivo ? <p className="ps-nota" style={{ margin: 0 }}>{t(`hidrico_motivo_${agua.motivo}`)}</p> : null}
          </>
        ) : null}
        {!escena.arboles || !escena.arboles.alturas.some((h) => h > 0) ? <p className="ps-nota" style={{ margin: 0 }}>{t('sol_sin_arboles')}</p> : null}
      </div>

      <ul className="ps-detalle" style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <li>⬜ {t('sol_leyenda_borde')}</li>
        <li>〰️ {t('sol_leyenda_viento')}</li>
        <li>🟡 {t('sol_leyenda_arco')}</li>
      </ul>

      <details className="ps-detalle">
        <summary style={{ cursor: 'pointer', fontWeight: 'var(--fw-fuerte)' }}>{t('sol_limites_titulo')}</summary>
        <ul style={{ margin: 'var(--space-2) 0 0', paddingLeft: 18 }}>
          <li>{t('sol_limite_relieve')}</li>
          <li>{t('sol_limite_arboles')}</li>
          <li>{t('sol_limite_viento')}</li>
          <li>{t('sol_limite_nubes')}</li>
          {escena.energia ? <li>{t('sol_limite_energia')}</li> : null}
          {agua ? <li>{t('sol_limite_agua')}</li> : null}
        </ul>
      </details>
      <p className="ps-nota" style={{ margin: 0 }}>{t('sol_fuentes')}</p>
    </div>
  )
}

function TextoEnergia({ escena }: { escena: Escena }) {
  const { t } = useI18n()
  const e = escena.energia!
  const p = e.paneles
  const m = e.molinos
  return (
    <>
      {e.sol.pct_medio_predio !== null ? <p style={{ margin: 0 }}>☀️ {t('sol_energia_mapa', { pct: e.sol.pct_medio_predio })}</p> : null}
      {p.disponible ? (
        <p style={{ margin: 0 }}>
          🔆 {t('sol_paneles', { kwp: numero(p.kwp ?? 0, 1), m2: numero(p.area_paneles_m2 ?? 0), rumbo: t(`rumbo_${p.mirando_a ?? 'norte'}`), inc: p.inclinacion_grados ?? 0 })}
          {p.kwh_ano ? ` ${t('sol_paneles_kwh', { kwh: numero(p.kwh_ano) })}` : ''}
          {p.kwp_origen === 'por_defecto' ? ` ${t('sol_paneles_defecto')}` : ''}
          {p.cabe_entero === false ? ` ${t('sol_paneles_no_cabe')}` : ''}
        </p>
      ) : <p style={{ margin: 0 }}>🔆 {t('sol_paneles_sin_lugar')}</p>}
      {m.disponible && m.sitios ? (
        <>
          {m.sitios.map((s, n) => (
            <p key={n} style={{ margin: 0 }}>🌀 {t('sol_molino', { n: n + 1, torre: s.torre_m, v: numero(s.viento_rotor_ms, 1), kmh: numero(s.viento_rotor_ms * 3.6) })}</p>
          ))}
          <p style={{ margin: 0, fontWeight: 'var(--fw-fuerte)' }}>{t(`sol_molino_${m.veredicto}`)}</p>
        </>
      ) : <p style={{ margin: 0 }}>🌀 {t(m.motivo === 'sin_viento' ? 'sol_molino_sin_viento' : 'sol_molino_sin_sitio')}</p>}
    </>
  )
}
