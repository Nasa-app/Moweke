import { useEffect, useState } from 'react'
import { aguaTemporada, mensajeDeError, type AguaTemporada, type CifrasTemporada, type OpcionesAgua, type Surcos } from '../lib/api'
import { fechaCorta, numero } from '../lib/formato'
import { guardar, leer } from '../state/storage'
import { useI18n } from '../i18n'
import { Aviso } from './Aviso'

const CAMPO = { minHeight: 44, padding: '0 10px', borderRadius: 12, border: '2px solid var(--borde-control)', background: '#fff', color: 'var(--carbon)', font: "800 16px 'Alegreya Sans', sans-serif", width: '100%' } as const
const ETIQUETA = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 15, fontWeight: 800 } as const
const RESUMEN = { cursor: 'pointer', fontWeight: 800, fontSize: 16, padding: '6px 0' } as const
const DEFECTO: OpcionesAgua = { acumula: true, horas_dia: 8, dias_semana: 6 }

function Cifras({ c, acumula }: { c: CifrasTemporada; acumula: boolean }) {
  const { t } = useI18n()
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <span className="ps-detalle">{t('agua_balance', { etc: numero(c.etc_mm), lluvia: numero(c.lluvia_efectiva_mm), riego: numero(c.bruta_mm) })}</span>
      {acumula ? (
        <>
          <span style={{ fontSize: 18, fontWeight: 800 }}>{t('agua_acumular_l_m2', { l: numero(c.acumular_l_m2) })}</span>
          <span className="ps-detalle">{t('agua_acumular', { m3: numero(c.volumen_acumular_m3) })}</span>
        </>
      ) : null}
    </div>
  )
}

const SEMANAS_BARRA = 5

function lunesDe(iso: string): string {
  const d = new Date(`${iso}T12:00:00`)
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}

function sumarDias(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00`)
  d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}

type Semana = { semana: string; valor: number; conPronostico: boolean }

// El mes que viene en una barra de semanas: el alto dice cuánto riego hay (horas con canal, mm con estanque).
function BarraMes({ semanas, unidad, elegida, onElegir }: { semanas: Semana[]; unidad: string; elegida: string | null; onElegir: (s: string) => void }) {
  const { t } = useI18n()
  const maximo = Math.max(1, ...semanas.map((s) => s.valor))
  return (
    <div role="tablist" aria-label={t('agua_semanas')} style={{ display: 'flex', gap: 6, alignItems: 'flex-end' }}>
      {semanas.map((s) => {
        const activa = s.semana === elegida
        const alto = s.conPronostico ? 18 + 54 * (s.valor / maximo) : 18
        return (
          <button key={s.semana} type="button" role="tab" aria-selected={activa} disabled={!s.conPronostico} onClick={() => onElegir(s.semana)}
            style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, background: 'none', border: 0, padding: 0, cursor: s.conPronostico ? 'pointer' : 'default', font: 'inherit', color: 'var(--carbon)' }}>
            <span style={{ fontSize: 13, fontWeight: 800 }}>{s.conPronostico ? (s.valor ? `${numero(s.valor, unidad === 'h' ? 1 : 0)} ${unidad}` : '0') : '—'}</span>
            <span aria-hidden style={{ width: '100%', height: alto, borderRadius: 8,
              background: !s.conPronostico ? 'repeating-linear-gradient(45deg, var(--linea), var(--linea) 4px, transparent 4px, transparent 8px)' : s.valor ? 'var(--verde)' : 'var(--linea)',
              boxShadow: activa ? '0 0 0 3px var(--semaforo-amarillo)' : undefined }} />
            <span style={{ fontSize: 12, fontWeight: activa ? 800 : 600 }}>{fechaCorta(s.semana)}</span>
          </button>
        )
      })}
    </div>
  )
}

function ResumenSurcos({ s }: { s: Surcos }) {
  const { t } = useI18n()
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span style={{ fontSize: 16, fontWeight: 800 }}>{t('agua_surcos_resumen', { n: s.n_surcos, largo: numero(s.largo_m), vez: s.surcos_a_la_vez, g: s.grupos })}</span>
      <span className="ps-detalle">{t('agua_surcos_caudal', { q: numero(s.caudal_surco_l_s, 2), canal: numero(s.caudal_canal_l_s, 1) })}</span>
      {s.avisos.map((a) => (
        <Aviso key={a.tipo} tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t(`agua_aviso_${a.tipo}`, { q: numero(a.caudal_surco_l_s, 2) })}</Aviso>
      ))}
    </div>
  )
}

function DetalleSemana({ semana, datos }: { semana: string; datos: AguaTemporada }) {
  const { t } = useI18n()
  const cal = datos.calendario
  if (datos.surcos) {
    const sem = datos.surcos.semanas.find((x) => x.semana === semana)
    if (!sem) return <span className="ps-detalle">{t('agua_semana_sin')}</span>
    const riegos = [...new Set(sem.dias.map((d) => d.riego))]
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {riegos.map((r) => {
          const p = datos.surcos!.programas.find((x) => x.riego === r)
          return p ? (
            <div key={r} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span className="ps-contexto">{t('agua_riego_de', { fecha: fechaCorta(p.riego), mm: numero(p.bruta_mm), h: numero(p.horas_grupo, 1) })}</span>
              {p.no_alcanza ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('agua_aviso_no_alcanza')}</Aviso> : null}
              {p.grupo_excede_jornada ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('agua_aviso_excede')}</Aviso> : null}
            </div>
          ) : null
        })}
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {sem.dias.map((d) => (
            <li key={`${d.riego}-${d.fecha}`} className="ps-detalle">
              {t('agua_dia_grupos', { fecha: fechaCorta(d.fecha), a: d.grupos[0], b: d.grupos[1], h: numero(d.horas, 1) })}
            </li>
          ))}
        </ul>
      </div>
    )
  }
  if (!cal.disponible) return null
  const s = cal.semanas.find((x) => x.semana === semana)
  return (
    <span className="ps-detalle">
      {s?.riegos.length ? t('agua_semana_riegos', { mm: numero(s.bruta_mm), fechas: s.riegos.map((r) => fechaCorta(r.fecha)).join(', ') }) : t('agua_semana_sin')}
    </span>
  )
}

function semanasDelMes(datos: AguaTemporada): Semana[] {
  const cal = datos.calendario
  if (!cal.disponible || !cal.semanas.length) return []
  const inicio = lunesDe(cal.semanas[0].semana)
  return Array.from({ length: SEMANAS_BARRA }, (_, i) => {
    const semana = sumarDias(inicio, 7 * i)
    const conPronostico = semana <= cal.fin
    const valor = datos.surcos
      ? datos.surcos.semanas.find((x) => x.semana === semana)?.horas ?? 0
      : cal.semanas.find((x) => x.semana === semana)?.bruta_mm ?? 0
    return { semana, valor, conPronostico }
  })
}

// Agua de riego de la siembra a la cosecha: con estanque (litros a acumular) o solo canal (surcos por grupos y horas).
export function TarjetaAguaTemporada({ idCultivo }: { idCultivo: number }) {
  const { t } = useI18n()
  const clave = `agua_${idCultivo}`
  const [op, setOp] = useState<OpcionesAgua>(() => leer(clave, DEFECTO))
  const [pedidas, setPedidas] = useState<OpcionesAgua>(op)
  const [datos, setDatos] = useState<AguaTemporada | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [elegida, setElegida] = useState<string | null>(null)
  const listo = pedidas.acumula !== false || !!pedidas.caudal_canal_l_s

  useEffect(() => {
    if (!listo) return
    let vigente = true
    aguaTemporada(idCultivo, pedidas)
      .then((d) => { if (vigente) { setDatos(d); setError(null) } })
      .catch((err) => { if (vigente) setError(mensajeDeError(err, t('agua_error'))) })
    return () => { vigente = false }
  }, [idCultivo, pedidas, listo, t])

  function pedir(nuevas: OpcionesAgua) {
    guardar(clave, nuevas)
    setPedidas(nuevas)
  }
  const cambiar = (k: keyof OpcionesAgua, v: string) => setOp((o) => ({ ...o, [k]: v === '' ? undefined : Number(v) }))
  const acumula = op.acumula !== false
  const h = datos?.historico
  const cal = datos?.calendario
  const mes = datos ? semanasDelMes(datos) : []
  // Por defecto, la primera semana que trae riego.
  const semanaActiva = elegida ?? mes.find((x) => x.conPronostico && x.valor > 0)?.semana ?? null

  return (
    <section className="ps-card" aria-labelledby="agua-titulo" style={{ margin: '14px 16px 0 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h2 id="agua-titulo" style={{ margin: 0, fontSize: 21, fontWeight: 800 }}>{t('agua_titulo')}</h2>

      <span style={{ fontSize: 15, fontWeight: 800 }}>{t('agua_puede_acumular')}</span>
      <div role="radiogroup" style={{ display: 'flex', gap: 8 }}>
        {[true, false].map((v) => (
          <button key={String(v)} type="button" role="radio" aria-checked={acumula === v} className={acumula === v ? 'ps-btn' : 'ps-btn-secundario'} style={{ flex: 1, minHeight: 44 }}
            onClick={() => { const n = { ...op, acumula: v }; setOp(n); if (v) pedir(n) }}>
            {t(v ? 'agua_si' : 'agua_no_canal')}
          </button>
        ))}
      </div>

      {!acumula ? (
        <details key={datos?.surcos ? 'calculado' : 'por_calcular'} open={!datos?.surcos}>
          <summary style={RESUMEN}>{datos?.surcos ? t('agua_surcos_resumen', { n: datos.surcos.n_surcos, largo: numero(datos.surcos.largo_m), vez: datos.surcos.surcos_a_la_vez, g: datos.surcos.grupos }) : t('agua_datos_canal')}</summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {datos?.surcos ? <ResumenSurcos s={datos.surcos} /> : null}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {(['caudal_canal_l_s', 'largo_surco_m', 'pendiente_pct', 'horas_dia', 'dias_semana'] as const).map((k) => (
              <label key={k} style={ETIQUETA}>
                {t(`agua_${k === 'caudal_canal_l_s' ? 'caudal_canal' : k === 'largo_surco_m' ? 'largo_surco' : k === 'pendiente_pct' ? 'pendiente' : k}`)}
                <input type="number" inputMode="decimal" min={k === 'dias_semana' ? 1 : 0} max={k === 'dias_semana' ? 7 : k === 'horas_dia' ? 24 : undefined} step="any"
                  value={op[k] ?? ''} onChange={(ev) => cambiar(k, ev.target.value)} style={CAMPO} />
              </label>
            ))}
          </div>
          <button type="button" className="ps-btn" disabled={!op.caudal_canal_l_s} onClick={() => pedir(op)}>{t('agua_calcular')}</button>
          </div>
        </details>
      ) : null}

      {error ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : null}

      {datos && mes.length ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="ps-contexto">{t('agua_semanas')}</span>
          <BarraMes semanas={mes} unidad={datos.surcos ? 'h' : 'mm'} elegida={semanaActiva} onElegir={(x) => setElegida(x === semanaActiva ? '' : x)} />
          {semanaActiva ? (
            <div style={{ borderTop: '1px solid var(--linea)', paddingTop: 8 }}>
              <span style={{ fontWeight: 800 }}>{t('agua_semana', { fecha: fechaCorta(semanaActiva) })}</span>
              <DetalleSemana semana={semanaActiva} datos={datos} />
            </div>
          ) : null}
          {mes.some((x) => !x.conPronostico) ? <span className="ps-nota">{t('agua_sin_pronostico')}</span> : null}
        </div>
      ) : cal?.disponible ? <span className="ps-detalle">{t('agua_sin_riegos')}</span> : null}

      {h ? (
        h.disponible ? (
          <>
            <span className="ps-contexto">{t('agua_normal')}</span>
            <Cifras c={h.normal} acumula={datos!.acumula} />
            <details>
              <summary style={RESUMEN}>{t('agua_seco')}</summary>
              <Cifras c={h.seco} acumula={datos!.acumula} />
            </details>
          </>
        ) : (
          <span className="ps-detalle">{t('agua_pocos_anios', { n: h.anios, min: h.minimo })}</span>
        )
      ) : null}

      {h?.disponible ? <span className="ps-nota">{t(datos!.acumula ? 'agua_nota' : 'agua_nota_canal', { n: h.anios, ef: Math.round(datos!.eficiencia * 100) })}</span> : null}
    </section>
  )
}
