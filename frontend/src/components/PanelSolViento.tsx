import { useEffect, useMemo, useState } from 'react'
import { MapaSolViento, type CapasMapaSol } from './Mapa'
import { TablaDatos, Desplegable } from './TablaDatos'
import { VistaSolViento } from './VistaSolViento'
import {
  abrigo, aLatLon, cajaGrilla, colorSol, diaDelAnio, fechaDelDia, flechasViento, horaTexto, imagenGrilla, mascaraPredio,
  offsetUtc, porcentaje, posicionSolar, rayo, rumboEnPalabras, salidaYPuesta, sombra, ALTURA_ARBOL_MIN_M, type AguaLocal,
  type Escena,
} from '../lib/escena3d'
import type { Poligono } from '../lib/api'
import { nombreMes, numero } from '../lib/formato'
import { colorDeToken } from '../lib/escalas'
import { useI18n } from '../i18n'

// Sol, viento, agua y energía sobre el mapa plano del predio, con la misma forma que el Sistema hídrico de Zonas: pestañas
// arriba, el mapa, la leyenda y una tabla de datos. El terreno en 3D queda abajo, detrás de un botón.
type Pestana = 'sol' | 'viento' | 'agua' | 'energia'
const VERANO = diaDelAnio(12, 21)
const INVIERNO = diaDelAnio(6, 21)
const LEYENDA = { display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)' } as const
const PUNTO = { width: 14, height: 14, borderRadius: 7, border: '2px solid var(--blanco)', boxShadow: '0 0 0 1px rgba(0,0,0,.25)' } as const
const BARRA = { width: 22, height: 12, borderRadius: 3 } as const
// Tokens de tokens.css. Leaflet y los rasters necesitan el hex (hex()); la leyenda usa var().
const COLOR = {
  sombra: '--mapa-sombra', abrigoFuerte: '--agua', abrigoLeve: '--celeste', agua: '--mapa-canal', alto: '--mapa-punto-alto', sol: '--mapa-sol',
  salida: '--ilus-sol', panel: '--mapa-panel', molino: '--mapa-molino', viento: '--blanco', borde: '--blanco',
  solAnio1: '--mapa-sol-anio-1', solAnio2: '--mapa-sol-anio-2', solAnio3: '--mapa-sol-anio-3',
} as const
const hex = (k: keyof typeof COLOR) => colorDeToken(COLOR[k])
const css = (k: keyof typeof COLOR) => `var(${COLOR[k]})`

function hoyEnChile(): { dia: number; hora: number; anio: number } {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Santiago', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric' })
    .formatToParts(new Date())
  const v = (t: string) => Number(p.find((x) => x.type === t)?.value)
  return { anio: v('year'), dia: diaDelAnio(v('month'), v('day')), hora: Math.min(18, Math.max(9, v('hour'))) }
}

const rgb = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]

export function PanelSolViento({ escena, agua, inicial, fondo }: {
  escena: Escena
  agua?: AguaLocal | null
  inicial?: { pestana?: Pestana; dia?: number; hora?: number }
  fondo?: { url: string; sur: number; oeste: number; norte: number; este: number; atribucion: string }
}) {
  const { t } = useI18n()
  const inicio = useMemo(hoyEnChile, [])
  const [pestana, setPestana] = useState<Pestana>(inicial?.pestana ?? 'sol')
  const [dia, setDia] = useState(inicial?.dia ?? inicio.dia)
  const [hora, setHora] = useState(inicial?.hora ?? inicio.hora)
  const [andando, setAndando] = useState(false)
  const [ver3d, setVer3d] = useState(false)

  const o = escena.origen
  const { mes, dia: diaMes } = fechaDelDia(dia)
  const offset = useMemo(() => offsetUtc(inicio.anio, mes, diaMes), [inicio.anio, mes, diaMes])
  const sol = posicionSolar(o.lat, o.lon, mes, diaMes, hora, offset)
  const luz = useMemo(() => salidaYPuesta(o.lat, o.lon, mes, diaMes, offset), [o.lat, o.lon, mes, diaMes, offset])
  const viento = escena.viento_mensual?.[mes - 1] ?? null
  const a = escena.arboles
  const predio = useMemo(() => (a ? mascaraPredio(a, escena.perimetro) : null), [a, escena.perimetro])
  const perimetro: Poligono = useMemo(
    () => ({ type: 'Polygon', coordinates: [escena.perimetro.map(([x, y]) => { const [lat, lon] = aLatLon(x, y, o); return [lon, lat] })] }),
    [escena.perimetro, o])
  const centro = useMemo((): [number, number] => {
    const p = escena.perimetro
    return [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length]
  }, [escena.perimetro])
  const alcance = useMemo(() => {
    const r = escena.relieve
    return Math.min((r.nx - 1) * r.paso_m, (r.ny - 1) * r.paso_m) * 0.42
  }, [escena.relieve])
  const ll = (p: [number, number]) => aLatLon(p[0], p[1], o)

  const sombraAhora = useMemo(
    () => (pestana === 'sol' && a ? sombra(escena.relieve, a, sol.azimut, sol.elevacion) : null),
    // Se redondea el sol para no recalcular en cada décima de grado mientras pasa el día.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pestana, escena, Math.round(sol.azimut * 2), Math.round(sol.elevacion * 2)])
  const abrigoMes = useMemo(() => (a && viento ? abrigo(a, viento.desde_grados) : null), [a, viento])

  useEffect(() => {
    if (!andando) return
    const desde = Math.max(4, (luz.salida ?? 6) - 0.25)
    const hasta = Math.min(22.5, (luz.puesta ?? 20) + 0.25)
    const id = window.setInterval(() => setHora((h) => (h + 0.1 > hasta || h < desde ? desde : h + 0.1)), 120)
    return () => window.clearInterval(id)
  }, [andando, luz])

  const capas: CapasMapaSol = useMemo(() => {
    if (pestana === 'sol') {
      const lineas: CapasMapaSol['lineas'] = []
      const puntos: CapasMapaSol['puntos'] = []
      if (luz.salida !== null && luz.puesta !== null) {
        const s = posicionSolar(o.lat, o.lon, mes, diaMes, luz.salida, offset)
        const p = posicionSolar(o.lat, o.lon, mes, diaMes, luz.puesta, offset)
        lineas.push({ puntos: rayo(centro, s.azimut, alcance).map(ll), color: hex('salida'), peso: 3, punteada: true })
        lineas.push({ puntos: rayo(centro, p.azimut, alcance).map(ll), color: hex('salida'), peso: 3, punteada: true })
        const [ls, lo] = ll(rayo(centro, s.azimut, alcance)[1])
        const [ps, po] = ll(rayo(centro, p.azimut, alcance)[1])
        puntos.push({ lat: ls, lon: lo, color: hex('salida'), radio: 6, texto: t('mapa_sol_sale', { h: horaTexto(luz.salida) }) })
        puntos.push({ lat: ps, lon: po, color: hex('salida'), radio: 6, texto: t('mapa_sol_pone', { h: horaTexto(luz.puesta) }) })
      }
      if (sol.elevacion > 0) {
        lineas.push({ puntos: rayo(centro, sol.azimut, alcance * 0.85).map(ll), color: hex('sol'), peso: 5 })
        const [la, lo] = ll(rayo(centro, sol.azimut, alcance * 0.85)[1])
        puntos.push({ lat: la, lon: lo, color: hex('sol'), radio: 12, texto: `☀ ${horaTexto(hora)}` })
      }
      const sombraRgb = rgb(hex('sombra'))
      const imagen = a && sombraAhora && sol.elevacion > 0
        ? { url: imagenGrilla(a, (k) => (sombraAhora[k] && (!predio || predio[k]) && a.alturas[k] < ALTURA_ARBOL_MIN_M ? [...sombraRgb, 200] : null)), ...cajaGrilla(a, o), opacidad: 0.8 }
        : null
      return { imagen, lineas, puntos }
    }
    if (pestana === 'viento') {
      const lineas: CapasMapaSol['lineas'] = viento
        ? flechasViento(escena.perimetro, viento.desde_grados, viento.velocidad_media_ms).map((f) => ({ puntos: f.map(ll), color: hex('viento'), peso: 2 + Math.min(4, viento.velocidad_media_ms * 0.8) }))
        : []
      const fuerte = rgb(hex('abrigoFuerte'))
      const leve = rgb(hex('abrigoLeve'))
      const imagen = a && abrigoMes
        ? { url: imagenGrilla(a, (k) => (predio && !predio[k] ? null : abrigoMes[k] === 2 ? [...fuerte, 210] : abrigoMes[k] === 1 ? [...leve, 190] : null)), ...cajaGrilla(a, o), opacidad: 0.75 }
        : null
      return { imagen, lineas }
    }
    if (pestana === 'agua') {
      if (!agua) return {}
      const tope = Math.max(1, ...agua.lineas.map((l) => l.celdas))
      const puntos: CapasMapaSol['puntos'] = []
      if (agua.alto) { const [la, lo] = ll([agua.alto.x, agua.alto.y]); puntos.push({ lat: la, lon: lo, color: hex('alto'), texto: t('hidrico_alto_corto') }) }
      if (agua.bajo) { const [la, lo] = ll([agua.bajo.x, agua.bajo.y]); puntos.push({ lat: la, lon: lo, color: hex('agua'), texto: t('hidrico_bajo_corto') }) }
      return { lineas: agua.lineas.map((l) => ({ puntos: [ll(l.desde), ll(l.hasta)], color: hex('agua'), peso: 3 + 6 * Math.sqrt(l.celdas / tope) })), puntos }
    }
    const e = escena.energia
    if (!e?.disponible) return {}
    const paradasSol = [rgb(hex('solAnio1')), rgb(hex('solAnio2')), rgb(hex('solAnio3'))] as const
    const imagen = { url: imagenGrilla(e.sol, (k) => [...colorSol(e.sol.pct[k], paradasSol), 200]), ...cajaGrilla(e.sol, o), opacidad: 0.7 }
    const poligonos: CapasMapaSol['poligonos'] = []
    const pv = e.paneles
    if (pv.disponible && pv.centro && pv.lado_m) {
      const [cx, cy] = pv.centro
      const m = Math.max(pv.lado_m, 16) / 2 // se dibuja de al menos 16 m para que se vea
      poligonos.push({ puntos: [[cx - m, cy - m], [cx + m, cy - m], [cx + m, cy + m], [cx - m, cy + m]].map((q) => ll(q as [number, number])), color: hex('borde'), relleno: hex('panel'), texto: t('mapa_paneles', { kwp: numero(pv.kwp ?? 0, 1) }) })
    }
    const puntos: CapasMapaSol['puntos'] = (e.molinos.sitios ?? []).map((s, n) => {
      const [la, lo] = ll(s.punto)
      return { lat: la, lon: lo, color: hex('molino'), texto: t('mapa_molino', { n: n + 1, torre: s.torre_m }) }
    })
    return { imagen, poligonos, puntos }
    // ll y t dependen de o y del idioma, que ya están en la lista.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pestana, escena, agua, sombraAhora, predio, abrigoMes, viento, sol.azimut, sol.elevacion, luz, hora, centro, alcance, mes, diaMes, offset, t])

  const pctSombra = sombraAhora && predio && sol.elevacion > 0 ? porcentaje(sombraAhora, predio) : null
  const rumbo = (g: number) => t(`rumbo_${rumboEnPalabras(g)}`)
  const pestanas: Pestana[] = ['sol', 'viento', ...(agua ? ['agua' as const] : []), ...(escena.energia?.disponible ? ['energia' as const] : [])]
  const e = escena.energia

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      <div role="group" aria-label={t('sol_titulo')} style={{ display: 'grid', gridTemplateColumns: `repeat(${pestanas.length}, minmax(0, 1fr))`, gap: 4, padding: 4, borderRadius: 30, background: 'var(--hundido)' }}>
        {pestanas.map((p) => (
          <button key={p} type="button" aria-pressed={pestana === p} onClick={() => setPestana(p)} className={`ps-pill ${pestana === p ? 'activo' : ''}`} style={{ borderRadius: 26, minHeight: 48 }}>
            {t(`mapa_pestana_${p}`)}
          </button>
        ))}
      </div>

      <MapaSolViento perimetro={perimetro} capas={capas} fondo={fondo} etiqueta={t('sol_titulo')} />

      {pestana === 'sol' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className={dia === VERANO ? 'ps-pill activo' : 'ps-pill'} onClick={() => { setDia(VERANO); setHora(14) }}>{t('sol_verano')}</button>
            <button type="button" className={dia === INVIERNO ? 'ps-pill activo' : 'ps-pill'} onClick={() => { setDia(INVIERNO); setHora(14) }}>{t('sol_invierno')}</button>
            <button type="button" className={hora === 14 ? 'ps-pill activo' : 'ps-pill'} onClick={() => { setAndando(false); setHora(14) }}>14:00</button>
            <button type="button" className={andando ? 'ps-pill activo' : 'ps-pill'} onClick={() => setAndando((x) => !x)}>{andando ? `⏸ ${t('sol_pausa')}` : `▶ ${t('sol_ver_dia')}`}</button>
          </div>
          <Deslizador etiqueta={t('sol_fecha')} valor={`${diaMes} ${nombreMes(mes - 1)}`} min={1} max={365} paso={1} actual={dia} onCambio={setDia} />
          <Deslizador etiqueta={t('sol_hora')} valor={horaTexto(hora)} min={4} max={22.5} paso={0.25} actual={hora} onCambio={(h) => { setAndando(false); setHora(h) }} />
        </div>
      ) : null}
      {pestana === 'viento' ? (
        <div role="group" aria-label={t('mapa_mes')} style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', gap: 4 }}>
          {Array.from({ length: 12 }, (_, m) => (
            <button key={m} type="button" aria-pressed={mes === m + 1} className={`ps-pill ${mes === m + 1 ? 'activo' : ''}`} style={{ minHeight: 44, padding: 0 }}
              onClick={() => setDia(diaDelAnio(m + 1, 15))}>{nombreMes(m).slice(0, 3)}</button>
          ))}
        </div>
      ) : null}

      <div className="ps-card" style={{ padding: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2) var(--space-5)', fontSize: 'var(--fs-md)', fontWeight: 800 }}>
          {pestana === 'sol' ? (
            <>
              <span style={LEYENDA}><span aria-hidden="true" style={{ ...PUNTO, background: css('sol') }} />{t('mapa_ley_sol')}</span>
              <span style={LEYENDA}><span aria-hidden="true" style={{ width: 22, height: 0, borderTop: `3px dashed ${css('salida')}` }} />{t('mapa_ley_salida')}</span>
              <span style={LEYENDA}><span aria-hidden="true" style={{ ...BARRA, background: css('sombra') }} />{t('mapa_ley_sombra')}</span>
            </>
          ) : pestana === 'viento' ? (
            <>
              <span style={LEYENDA}><span aria-hidden="true" style={{ fontSize: 20, lineHeight: 1, color: 'var(--carbon)' }}>➜</span>{t('mapa_ley_viento')}</span>
              <span style={LEYENDA}><span aria-hidden="true" style={{ ...BARRA, background: css('abrigoFuerte') }} />{t('mapa_ley_abrigo_fuerte')}</span>
              <span style={LEYENDA}><span aria-hidden="true" style={{ ...BARRA, background: css('abrigoLeve') }} />{t('mapa_ley_abrigo_leve')}</span>
            </>
          ) : pestana === 'agua' ? (
            <>
              <span style={LEYENDA}><span aria-hidden="true" style={{ width: 22, height: 5, borderRadius: 3, background: css('agua') }} />{t('hidrico_ley_desague')}</span>
              <span style={LEYENDA}><span aria-hidden="true" style={{ ...PUNTO, background: css('alto') }} />{t('hidrico_alto_corto')}</span>
              <span style={LEYENDA}><span aria-hidden="true" style={{ ...PUNTO, background: css('agua') }} />{t('hidrico_bajo_corto')}</span>
            </>
          ) : (
            <>
              <span style={LEYENDA}><span aria-hidden="true" style={{ ...BARRA, background: `linear-gradient(90deg, ${css('solAnio1')}, ${css('solAnio2')}, ${css('solAnio3')})` }} />{t('mapa_ley_sol_ano')}</span>
              <span style={LEYENDA}><span aria-hidden="true" style={{ ...BARRA, background: css('panel'), border: `2px solid ${css('borde')}` }} />{t('mapa_ley_paneles')}</span>
              <span style={LEYENDA}><span aria-hidden="true" style={{ ...PUNTO, background: css('molino') }} />{t('mapa_ley_molino')}</span>
            </>
          )}
        </div>

        {pestana === 'sol' ? (
          <TablaDatos filas={[
            [t('mapa_fila_sale'), luz.salida !== null ? horaTexto(luz.salida) : '—'],
            [t('mapa_fila_pone'), luz.puesta !== null ? horaTexto(luz.puesta) : '—'],
            [t('mapa_fila_horas_luz'), luz.salida !== null && luz.puesta !== null ? `${Math.floor(luz.puesta - luz.salida)} h ${Math.round(((luz.puesta - luz.salida) % 1) * 60)} min` : '—'],
            [t('mapa_fila_sol_ahora'), sol.elevacion > 0 ? `${Math.round(sol.elevacion)}° · ${rumbo(sol.azimut)}` : t('mapa_noche')],
            [t('mapa_fila_sombra', { h: horaTexto(hora) }), pctSombra !== null ? `${pctSombra} %` : '—'],
          ]} />
        ) : pestana === 'viento' ? (
          viento ? (
            <TablaDatos filas={[
              [t('mapa_fila_viene', { mes: nombreMes(mes - 1) }), rumbo(viento.desde_grados)],
              [t('mapa_fila_dias'), `${viento.frecuencia_pct} %`],
              [t('mapa_fila_velocidad'), `${numero(viento.velocidad_media_ms * 3.6)} km/h`],
              [t('mapa_fila_abrigo'), abrigoMes && predio ? `${porcentaje(abrigoMes, predio)} %` : '—'],
            ]} />
          ) : <span className="ps-nota">{t('sol_sin_viento')}</span>
        ) : pestana === 'agua' && agua ? (
          <>
            <TablaDatos filas={[
              [t('hidrico_fila_alto'), `${numero(agua.alto?.altitud_m)} m`],
              [t('hidrico_fila_bajo'), `${numero(agua.bajo?.altitud_m)} m`],
              [t('hidrico_fila_desnivel'), `${numero(agua.desnivel_m, 1)} m`],
              [t('hidrico_fila_lineas'), `${agua.lineas.length}`],
            ]} />
            {!agua.confiable && agua.motivo ? <span className="ps-nota">{t(`hidrico_motivo_${agua.motivo}`)}</span> : null}
          </>
        ) : e?.disponible ? (
          <>
            <TablaDatos filas={[
              [t('mapa_fila_sol_ano'), e.sol.pct_medio_predio !== null ? `${e.sol.pct_medio_predio} %` : '—'],
              ...(e.paneles.disponible ? [
                [t('mapa_fila_paneles'), `${numero(e.paneles.kwp ?? 0, 1)} kWp · ${numero(e.paneles.area_paneles_m2 ?? 0)} m²`],
                [t('mapa_fila_orientacion'), `${t(`rumbo_${e.paneles.mirando_a ?? 'norte'}`)} · ${e.paneles.inclinacion_grados}°`],
                ...(e.paneles.kwh_ano ? [[t('mapa_fila_kwh'), `${numero(e.paneles.kwh_ano)} kWh`]] : []),
              ] as [string, string][] : [[t('mapa_fila_paneles'), t('mapa_sin_lugar')]] as [string, string][]),
              ...((e.molinos.sitios ?? []).map((s, n) => [t('mapa_fila_molino', { n: n + 1 }), `${s.torre_m} m · ${numero(s.viento_rotor_ms, 1)} m/s`]) as [string, string][]),
            ]} />
            {e.paneles.kwp_origen === 'por_defecto' ? <span className="ps-nota">{t('sol_paneles_defecto')}</span> : null}
            {e.molinos.disponible ? <span style={{ fontWeight: 700 }}>{t(`sol_molino_${e.molinos.veredicto}`)}</span>
              : <span className="ps-nota">{t(e.molinos.motivo === 'sin_viento' ? 'sol_molino_sin_viento' : 'sol_molino_sin_sitio')}</span>}
          </>
        ) : null}

        <div>
          <Desplegable titulo={t('hidrico_como_leer')}>
            <span className="ps-nota">{t(`mapa_como_leer_${pestana}`)}</span>
          </Desplegable>
          <Desplegable titulo={t('sol_limites_titulo')}>
            <ul className="ps-nota" style={{ margin: 0, paddingLeft: 18 }}>
              <li>{t('sol_limite_relieve')}</li>
              <li>{t('sol_limite_arboles')}</li>
              <li>{t('sol_limite_viento')}</li>
              <li>{t('sol_limite_nubes')}</li>
              {e ? <li>{t('sol_limite_energia')}</li> : null}
            </ul>
          </Desplegable>
        </div>
      </div>

      <button type="button" aria-pressed={ver3d} className={ver3d ? 'ps-btn' : 'ps-btn-secundario'} onClick={() => setVer3d((v) => !v)} style={{ minHeight: 48 }}>
        {ver3d ? t('mapa_ver_plano') : t('mapa_ver_3d')}
      </button>
      {ver3d ? <VistaSolViento escena={escena} agua={agua} inicial={{ dia, hora }} /> : null}
      <p className="ps-nota" style={{ margin: 0, fontSize: 'var(--fs-xs)' }}>{t('sol_fuentes')}</p>
    </div>
  )
}

function Deslizador({ etiqueta, valor, min, max, paso, actual, onCambio }: {
  etiqueta: string; valor: string; min: number; max: number; paso: number; actual: number; onCambio: (v: number) => void
}) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--fs-md)', fontWeight: 700 }}>
        <span>{etiqueta}</span><span>{valor}</span>
      </span>
      <input type="range" min={min} max={max} step={paso} value={actual} onChange={(ev) => onCambio(Number(ev.target.value))} style={{ width: '100%', accentColor: 'var(--verde)' }} />
    </label>
  )
}
