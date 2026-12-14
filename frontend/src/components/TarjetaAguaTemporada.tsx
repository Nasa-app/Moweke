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

function ProgramaSurcos({ s }: { s: Surcos }) {
  const { t } = useI18n()
  const porRiego = new Map(s.programas.map((p) => [p.riego, p]))
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={{ fontSize: 16, fontWeight: 800 }}>{t('agua_surcos_resumen', { n: s.n_surcos, largo: numero(s.largo_m), vez: s.surcos_a_la_vez, g: s.grupos })}</span>
      <span className="ps-detalle">{t('agua_surcos_caudal', { q: numero(s.caudal_surco_l_s, 2), canal: numero(s.caudal_canal_l_s, 1) })}</span>
      {s.avisos.map((a) => (
        <Aviso key={a.tipo} tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t(`agua_aviso_${a.tipo}`, { q: numero(a.caudal_surco_l_s, 2) })}</Aviso>
      ))}
      {s.programas.map((p) => (
        <div key={p.riego} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span className="ps-contexto">{t('agua_riego_de', { fecha: fechaCorta(p.riego), mm: numero(p.bruta_mm), h: numero(p.horas_grupo, 1) })}</span>
          {p.no_alcanza ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('agua_aviso_no_alcanza')}</Aviso> : null}
          {p.grupo_excede_jornada ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('agua_aviso_excede')}</Aviso> : null}
        </div>
      ))}
      {s.semanas.map((sem) => (
        <div key={sem.semana}>
          <span style={{ fontWeight: 800 }}>{t('agua_semana_horas', { fecha: fechaCorta(sem.semana), h: numero(sem.horas, 1) })}</span>
          <ul style={{ margin: '2px 0 0 0', paddingLeft: 18 }}>
            {sem.dias.map((d) => (
              <li key={`${d.riego}-${d.fecha}`} className="ps-detalle">
                {t('agua_dia_grupos', { fecha: fechaCorta(d.fecha), a: d.grupos[0], b: d.grupos[1], h: numero(d.horas, 1) })}
                {porRiego.size > 1 ? ` (${fechaCorta(d.riego)})` : ''}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

// Agua de riego de la siembra a la cosecha: con estanque (litros a acumular) o solo canal (surcos por grupos y horas).
export function TarjetaAguaTemporada({ idCultivo }: { idCultivo: number }) {
  const { t } = useI18n()
  const clave = `agua_${idCultivo}`
  const [op, setOp] = useState<OpcionesAgua>(() => leer(clave, DEFECTO))
  const [pedidas, setPedidas] = useState<OpcionesAgua>(op)
  const [datos, setDatos] = useState<AguaTemporada | null>(null)
  const [error, setError] = useState<string | null>(null)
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
        <>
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
        </>
      ) : null}

      {error ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : null}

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

      {cal?.disponible ? (
        <details open>
          <summary style={RESUMEN}>{t('agua_semanas')}</summary>
          {datos?.surcos ? (
            <ProgramaSurcos s={datos.surcos} />
          ) : cal.semanas.some((s) => s.riegos.length) ? (
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {cal.semanas.map((s) => (
                <li key={s.semana} className="ps-detalle">
                  {t('agua_semana', { fecha: fechaCorta(s.semana) })}:{' '}
                  {s.riegos.length ? t('agua_semana_riegos', { mm: numero(s.bruta_mm), fechas: s.riegos.map((r) => fechaCorta(r.fecha)).join(', ') }) : t('agua_semana_sin')}
                </li>
              ))}
            </ul>
          ) : (
            <span className="ps-detalle">{t('agua_sin_riegos')}</span>
          )}
        </details>
      ) : null}

      {h?.disponible ? <span className="ps-nota">{t(datos!.acumula ? 'agua_nota' : 'agua_nota_canal', { n: h.anios, ef: Math.round(datos!.eficiencia * 100) })}</span> : null}
    </section>
  )
}
