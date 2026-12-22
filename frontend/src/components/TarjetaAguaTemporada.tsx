import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { aguaTemporada, guardarConfigAgua, leerConfigAgua, mensajeDeError, type AguaTemporada, type CifrasTemporada, type DiaAgua, type OpcionesAgua, type Surcos } from '../lib/api'
import { diaSemana, fechaCorta, numero } from '../lib/formato'
import { cieloDelDia } from '../lib/tiempo'
import { guardar, leer } from '../state/storage'
import { usePredio } from '../state/PredioContext'
import { useI18n } from '../i18n'
import { Aviso } from './Aviso'

const CAMPO = { minHeight: 44, padding: '0 10px', borderRadius: 12, border: '2px solid var(--borde-control)', background: 'var(--blanco)', color: 'var(--carbon)', font: "var(--fw-fuerte) var(--fs-sm) var(--font-texto)", width: '100%' } as const
const ETIQUETA = { display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' } as const
const RESUMEN = { cursor: 'pointer', fontWeight: 'var(--fw-medio)', fontSize: 'var(--fs-sm)', padding: 'var(--space-3) 0' } as const
type Formulario = OpcionesAgua & { forma?: 'rect' | 'circ'; con_pozo?: boolean }
const DEFECTO: Formulario = { acumula: true, horas_dia: 8, dias_semana: 6, forma: 'rect', pozo_horas_dia: 8 }

// Lo que se manda al servidor: sin los campos que no aplican a la forma, al modo ni al pozo.
function aConsulta(f: Formulario): OpcionesAgua {
  const { forma, con_pozo, ...o } = f
  if (forma === 'circ') { delete o.estanque_largo_m; delete o.estanque_ancho_m } else delete o.estanque_diametro_m
  if (o.acumula === false) { delete o.estanque_largo_m; delete o.estanque_ancho_m; delete o.estanque_diametro_m; delete o.estanque_profundidad_m }
  else { delete o.caudal_canal_l_s; delete o.largo_surco_m; delete o.pendiente_pct }
  if (!con_pozo || !o.pozo_l_s) { delete o.pozo_l_s; delete o.pozo_horas_dia }
  return o
}

// Mismas opciones aunque cambie el orden de las claves: con lo mismo del servidor no se vuelve a pedir el cálculo.
function mismasOpciones(a: Formulario, b: Formulario): boolean {
  const huella = (f: Formulario) => JSON.stringify(Object.entries(f).filter(([, v]) => v !== undefined).sort(([x], [y]) => (x < y ? -1 : 1)))
  return huella(a) === huella(b)
}

function completo(f: Formulario): boolean {
  if (f.acumula === false) return !!f.caudal_canal_l_s
  const medidas = f.forma === 'circ' ? !!f.estanque_diametro_m : !!(f.estanque_largo_m && f.estanque_ancho_m)
  return medidas && !!f.estanque_profundidad_m
}

const m3aLs = (m3Dia: number, horas: number) => m3Dia / (3.6 * horas)

// Si el estanque alcanza en año normal y seco; si no, cuánto falta y qué pozo lo compensaría.
function EstadoEstanque({ datos }: { datos: AguaTemporada }) {
  const { t } = useI18n()
  const h = datos.historico
  if (!datos.estanque || !h.disponible) return null
  const horas = datos.pozo?.horas_dia ?? 8
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', background: 'var(--cielo)', borderRadius: 18, padding: '12px 14px' }}>
      <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' }}>{t('agua_estanque_capacidad', { m3: numero(datos.estanque.capacidad_m3) })}</span>
      {([['normal', h.normal], ['seco', h.seco]] as const).map(([k, c]) => {
        const falta = c.falta_m3 ?? 0
        const pozo = m3aLs(c.aporte_necesario_m3_dia ?? 0, horas)
        return (
          <div key={k} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontWeight: 'var(--fw-fuerte)' }}>{t(k === 'normal' ? 'agua_normal' : 'agua_seco')}</span>
            {falta <= 0 ? (
              <span className="ps-detalle" style={{ color: 'var(--verde)', fontWeight: 'var(--fw-fuerte)' }}>{t(datos.pozo ? 'agua_alcanza_con_pozo' : 'agua_alcanza')}</span>
            ) : (
              <>
                <span className="ps-detalle" style={{ fontWeight: 'var(--fw-fuerte)', color: 'var(--precaucion-texto)' }}>{t('agua_falta', { m3: numero(falta), d: c.dias_con_falta ?? 0 })}</span>
                <span className="ps-detalle">{t('agua_pozo_necesario', { ls: numero(pozo, 2), h: numero(horas) })}</span>
              </>
            )}
          </div>
        )
      })}
      {datos.pozo ? <span className="ps-nota">{t('agua_pozo_tuyo', { ls: numero(datos.pozo.l_s, 1), h: numero(datos.pozo.horas_dia), m3: numero(datos.pozo.m3_dia) })}</span> : null}
    </div>
  )
}

function Cifras({ c, acumula }: { c: CifrasTemporada; acumula: boolean }) {
  const { t } = useI18n()
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <span className="ps-detalle">{t('agua_balance', { etc: numero(c.etc_mm), lluvia: numero(c.lluvia_efectiva_mm), riego: numero(c.bruta_mm) })}</span>
      {acumula ? (
        <>
          <span style={{ fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-fuerte)' }}>{t('agua_acumular_l_m2', { l: numero(c.acumular_l_m2) })}</span>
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

const AZUL = 'var(--agua)'
const AZUL_BARRA = 'var(--agua)'

type RiegoDia = { valor: number; detalle: string | null; lluvia?: boolean; desague_h?: number }

// Riego de cada dia: horas y grupos con canal, mm con estanque.
function riegoPorDia(datos: AguaTemporada): Map<string, RiegoDia> {
  const m = new Map<string, RiegoDia>()
  if (datos.surcos) {
    for (const sem of datos.surcos.semanas)
      for (const d of sem.dias)
        if (d.horas > 0 || d.saltados.length || d.horas_desague > 0)
          m.set(d.fecha, { valor: d.horas, detalle: d.texto_grupos || null, lluvia: !d.grupos.length && d.saltados.length > 0 && d.lluvia_mm >= 1, desague_h: d.horas_desague })
  } else if (datos.calendario.disponible) {
    for (const sem of datos.calendario.semanas) for (const r of sem.riegos) m.set(r.fecha, { valor: r.bruta_mm, detalle: null })
  }
  return m
}

// Arriba, como el "ahora" de una app del clima: el proximo riego en grande y el cielo de ese dia.
function ProximoRiego({ datos, riegos, unidad }: { datos: AguaTemporada; riegos: Map<string, RiegoDia>; unidad: string }) {
  const { t } = useI18n()
  const fecha = [...riegos.entries()].filter(([, r]) => r.valor > 0).map(([f]) => f).sort()[0]
  if (!fecha) {
    return (
      <div style={{ background: AZUL, color: 'var(--blanco)', borderRadius: 22, padding: 'var(--space-5)' }}>
        <span style={{ fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-titulo)' }}>{t('agua_sin_riegos')}</span>
      </div>
    )
  }
  const r = riegos.get(fecha)!
  const total = r.valor
  const dia = datos.dias?.find((d) => d.fecha === fecha)
  const cielo = dia ? cieloDelDia(dia.codigo_tiempo, dia.lluvia_mm) : null
  return (
    <div style={{ background: AZUL, color: 'var(--blanco)', borderRadius: 22, padding: 'var(--space-5)', display: 'flex', alignItems: 'center', gap: 12 }}>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', opacity: 0.9 }}>{t('agua_proximo_riego', { dia: diaSemana(fecha), fecha: fechaCorta(fecha) })}</span>
        <span style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--space-2)' }}>
          <span style={{ fontSize: 'var(--fs-3xl)', fontWeight: 300, lineHeight: 1 }}>{numero(total, unidad === 'h' ? 1 : 0)}</span>
          <span style={{ fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-fuerte)' }}>{unidad}</span>
        </span>
        {datos.surcos && r.detalle ? <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', opacity: 0.9 }}>{t('agua_proximo_grupos', { g: r.detalle, total: datos.surcos.grupos })}</span> : null}
      </div>
      {cielo ? (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, minWidth: 90 }}>
          <cielo.Icono tamano={56} stroke="var(--blanco)" />
          <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', textAlign: 'center' }}>{cielo.texto}</span>
          {dia?.tmax != null ? <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', opacity: 0.9 }}>{numero(dia.tmin)}° / {numero(dia.tmax)}°</span> : null}
        </div>
      ) : null}
    </div>
  )
}

// La semana elegida: arriba el tiempo de cada dia (temperatura, cielo, lluvia), abajo el riego en barras, alineados.
function SemanaTiempoRiego({ semana, dias, riegos, unidad }: { semana: string; dias: DiaAgua[]; riegos: Map<string, RiegoDia>; unidad: string }) {
  const { t } = useI18n()
  const fechas = Array.from({ length: 7 }, (_, i) => sumarDias(semana, i))
  const maximo = Math.max(1, ...fechas.map((f) => riegos.get(f)?.valor ?? 0))
  const columnas = { display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))' } as const
  return (
    <div style={{ borderRadius: 22, overflow: 'hidden', boxShadow: 'var(--sombra-1)' }}>
      <div style={{ ...columnas, background: AZUL, color: 'var(--blanco)', padding: '12px 4px 10px 4px' }}>
        {fechas.map((f) => {
          const d = dias.find((x) => x.fecha === f)
          const cielo = d ? cieloDelDia(d.codigo_tiempo, d.lluvia_mm) : null
          const llueve = (d?.lluvia_mm ?? 0) >= 1
          return (
            <div key={f} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, opacity: d ? 1 : 0.45 }}>
              <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' }}>{d?.tmax != null ? `${numero(d.tmax)}°` : '—'}</span>
              {cielo ? <cielo.Icono tamano={26} stroke="var(--blanco)" /> : <span style={{ height: 26 }} />}
              <span style={{ fontSize: 'var(--fs-xs)', fontWeight: 'var(--fw-fuerte)', color: 'var(--blanco)', opacity: 0.9, minHeight: 15 }}>{llueve ? `${numero(d!.lluvia_mm)} mm` : ''}</span>
              <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' }}>{diaSemana(f)}</span>
              <span style={{ fontSize: 'var(--fs-xs)', fontWeight: 'var(--fw-medio)', opacity: 0.85 }}>{fechaCorta(f)}</span>
            </div>
          )
        })}
      </div>
      <div style={{ background: 'var(--blanco)', padding: '10px 4px 12px 4px' }}>
        <span style={{ display: 'block', fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', padding: '0 8px 6px 8px' }}>{t('agua_riego_titulo', { u: unidad })}</span>
        <div style={{ ...columnas, alignItems: 'end' }}>
          {fechas.map((f) => {
            const r = riegos.get(f)
            return (
              <div key={f} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}>
                <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', color: r?.valor ? 'var(--carbon)' : 'var(--texto-tenue)' }}>{r?.valor ? numero(r.valor, unidad === 'h' ? 1 : 0) : '0'}</span>
                <span aria-hidden style={{ width: '70%', height: r?.valor ? 8 + 28 * (r.valor / maximo) : 6, borderRadius: 4, background: r?.valor ? AZUL_BARRA : 'var(--linea)' }} />
                <span style={{ fontSize: 'var(--fs-xs)', fontWeight: 'var(--fw-fuerte)', color: r?.lluvia ? 'var(--agua)' : 'var(--texto-tenue)', minHeight: 14, textAlign: 'center' }}>{r?.lluvia ? t('agua_dia_lluvia') : r?.detalle ?? ''}</span>
                {r?.desague_h ? <span style={{ fontSize: 'var(--fs-xs)', fontWeight: 'var(--fw-medio)', color: 'var(--precaucion-texto)' }}>{t('agua_dia_desague', { h: numero(r.desague_h, 1) })}</span> : null}
              </div>
            )
          })}
        </div>
        {unidad === 'h' ? <span className="ps-nota" style={{ display: 'block', padding: '4px 8px 0 8px' }}>{t('agua_grupos_nota')}</span> : null}
      </div>
    </div>
  )
}

function ChipsSemanas({ semanas, elegida, onElegir, total }: { semanas: Semana[]; elegida: string | null; onElegir: (s: string) => void; total: (s: string) => string }) {
  return (
    <div role="tablist" style={{ display: 'flex', gap: 'var(--space-2)', overflowX: 'auto' }}>
      {semanas.map((s) => {
        const activa = s.semana === elegida
        return (
          <button key={s.semana} type="button" role="tab" aria-selected={activa} disabled={!s.conPronostico} onClick={() => onElegir(s.semana)}
            style={{ flex: '1 0 auto', minHeight: 44, borderRadius: 14, border: 'none', padding: '4px 10px', background: activa ? 'var(--agua)' : 'var(--cielo)', color: activa ? 'var(--blanco)' : s.conPronostico ? 'var(--carbon)' : 'var(--texto-tenue)', font: `${activa ? 800 : 700} 14px 'Atkinson Hyperlegible Next', sans-serif`, cursor: s.conPronostico ? 'pointer' : 'default', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <span>{fechaCorta(s.semana)}</span>
            <span style={{ fontSize: 'var(--fs-xs)', opacity: 0.85 }}>{s.conPronostico ? total(s.semana) : '—'}</span>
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
      <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' }}>{t('agua_surcos_resumen', { n: s.n_surcos, largo: numero(s.largo_m), vez: s.surcos_a_la_vez, g: s.grupos })}</span>
      <span className="ps-detalle">{t('agua_surcos_caudal', { q: numero(s.caudal_surco_l_s, 2), canal: numero(s.caudal_canal_l_s, 1) })}</span>
      {s.avisos.map((a) => (
        <Aviso key={a.tipo} tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t(`agua_aviso_${a.tipo}`, { q: numero(a.caudal_surco_l_s, 2) })}</Aviso>
      ))}
    </div>
  )
}

function AvisosSemana({ semana, datos }: { semana: string; datos: AguaTemporada }) {
  const { t } = useI18n()
  if (!datos.surcos) return null
  const fin = sumarDias(semana, 6)
  const dias = datos.surcos.semanas.find((x) => x.semana === semana)?.dias ?? []
  const sufren = datos.surcos.avisos_rotacion.filter((a) => a.fecha >= semana && a.fecha <= fin)
  return (
    <>
      {dias.filter((d) => d.exceso_m3 > 0).map((d) => (
        <Aviso key={`e-${d.fecha}`} tono="advertencia" rol="ninguno" style={{ margin: 0 }}>
          {t('agua_aviso_exceso', { dia: diaSemana(d.fecha), fecha: fechaCorta(d.fecha), mm: numero(d.exceso_mm), m3: numero(d.exceso_m3), h: numero(d.horas_desague, 1) })}
        </Aviso>
      ))}
      {dias.filter((d) => !d.grupos.length && d.saltados.length && d.lluvia_mm >= 1).map((d) => (
        <span key={`s-${d.fecha}`} className="ps-detalle">{t('agua_dia_saltado', { dia: diaSemana(d.fecha), fecha: fechaCorta(d.fecha), n: d.saltados.length })}</span>
      ))}
      {sufren.length ? (
        <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('agua_aviso_sufre', { g: sufren.map((a) => a.grupo).join(', ') })}</Aviso>
      ) : null}
    </>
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
export function TarjetaAguaTemporada({ idCultivo, resumen = false, incrustada = false }: { idCultivo: number; resumen?: boolean; incrustada?: boolean }) {
  const { t } = useI18n()
  const clave = `agua_${idCultivo}`
  const [op, setOp] = useState<Formulario>(() => ({ ...DEFECTO, ...leer<Formulario>(clave, DEFECTO) }))
  const [pedidas, setPedidas] = useState<Formulario>(op)
  const [datos, setDatos] = useState<AguaTemporada | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [elegida, setElegida] = useState<string | null>(null)
  const listo = completo(pedidas)
  const { idParcela } = usePredio()

  // La configuración guardada en el servidor para este cultivo manda sobre la del teléfono.
  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    leerConfigAgua(idParcela).then((c) => {
      const guardada = c.riego?.[String(idCultivo)] as Formulario | undefined
      if (!vigente || !guardada || !Object.keys(guardada).length) return
      const n = { ...DEFECTO, ...guardada }
      setOp(n); guardar(clave, n)
      setPedidas((antes) => (mismasOpciones(antes, n) ? antes : n))
    }).catch(() => {})
    return () => { vigente = false }
  }, [idParcela, idCultivo, clave])

  useEffect(() => {
    if (!listo) return
    let vigente = true
    aguaTemporada(idCultivo, aConsulta(pedidas))
      .then((d) => { if (vigente) { setDatos(d); setError(null) } })
      .catch((err) => { if (vigente) setError(mensajeDeError(err, t('agua_error'))) })
    return () => { vigente = false }
  }, [idCultivo, pedidas, listo, t])

  function pedir(nuevas: Formulario) {
    guardar(clave, nuevas)
    setPedidas(nuevas)
    if (idParcela) guardarConfigAgua(idParcela, { riego: { [String(idCultivo)]: nuevas as Record<string, number | boolean | string> } }).catch(() => {})
  }
  const cambiar = (k: keyof OpcionesAgua, v: string) => setOp((o) => ({ ...o, [k]: v === '' ? undefined : Number(v) }))
  const acumula = op.acumula !== false
  const h = datos?.historico
  const cal = datos?.calendario
  const mes = datos ? semanasDelMes(datos) : []
  // Por defecto, la primera semana que trae riego.
  const semanaActiva = elegida || (mes.find((x) => x.conPronostico && x.valor > 0) ?? mes[0])?.semana || null
  const riegos = datos ? riegoPorDia(datos) : new Map<string, RiegoDia>()
  const unidad = datos?.surcos ? 'h' : 'mm'

  if (resumen) {
    if (!datos || !listo) return null
    return (
      <Link to="/terreno/agua" aria-label={t('agua_ver_detalle')} style={{ margin: 'var(--space-4) var(--space-4) 0', display: 'block', textDecoration: 'none' }}>
        <ProximoRiego datos={datos} riegos={riegos} unidad={unidad} />
      </Link>
    )
  }

  return (
    <section className={incrustada ? undefined : 'ps-card'} aria-labelledby={incrustada ? undefined : 'agua-titulo'} style={{ margin: incrustada ? 0 : 'var(--space-4) var(--space-4) 0', padding: incrustada ? 0 : 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      {incrustada ? null : <h2 id="agua-titulo" style={{ margin: 0, fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-fuerte)' }}>{t('agua_titulo')}</h2>}

      <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' }}>{t('agua_puede_acumular')}</span>
      <div role="radiogroup" style={{ display: 'flex', gap: 8 }}>
        {[true, false].map((v) => (
          <button key={String(v)} type="button" role="radio" aria-checked={acumula === v} className={acumula === v ? 'ps-btn' : 'ps-btn-secundario'} style={{ flex: 1, minHeight: 44 }}
            onClick={() => { const n = { ...op, acumula: v }; setOp(n); if (completo(n)) pedir(n) }}>
            {t(v ? 'agua_si' : 'agua_no_canal')}
          </button>
        ))}
      </div>

      <details key={datos && listo ? 'calculado' : 'por_calcular'} open={!(datos && listo)}>
        <summary style={RESUMEN}>
          {datos && listo
            ? datos.surcos
              ? t('agua_surcos_resumen', { n: datos.surcos.n_surcos, largo: numero(datos.surcos.largo_m), vez: datos.surcos.surcos_a_la_vez, g: datos.surcos.grupos })
              : datos.estanque ? t('agua_estanque_capacidad', { m3: numero(datos.estanque.capacidad_m3) }) : t('agua_datos_estanque')
            : t(acumula ? 'agua_datos_estanque' : 'agua_datos_canal')}
          {datos?.pozo && listo ? ` · ${t('agua_con_pozo_corto', { ls: numero(datos.pozo.l_s, 1) })}` : ''}
        </summary>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {!acumula && datos?.surcos ? <ResumenSurcos s={datos.surcos} /> : null}
          {acumula ? (
            <div role="radiogroup" style={{ display: 'flex', gap: 'var(--space-2)' }}>
              {(['rect', 'circ'] as const).map((f) => (
                <button key={f} type="button" role="radio" aria-checked={op.forma === f} className={op.forma === f ? 'ps-btn' : 'ps-btn-secundario'} style={{ flex: 1, minHeight: 40 }}
                  onClick={() => setOp((o) => ({ ...o, forma: f }))}>{t(`agua_forma_${f}`)}</button>
              ))}
            </div>
          ) : null}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
            {(acumula
              ? (op.forma === 'circ' ? ['estanque_diametro_m', 'estanque_profundidad_m'] as const : ['estanque_largo_m', 'estanque_ancho_m', 'estanque_profundidad_m'] as const)
              : ['caudal_canal_l_s', 'largo_surco_m', 'pendiente_pct', 'horas_dia', 'dias_semana'] as const
            ).map((k) => (
              <label key={k} style={ETIQUETA}>
                {t(`agua_campo_${k}`)}
                <input type="number" inputMode="decimal" min={k === 'dias_semana' ? 1 : 0} max={k === 'dias_semana' ? 7 : k === 'horas_dia' ? 24 : undefined} step="any"
                  value={op[k] ?? ''} onChange={(ev) => cambiar(k, ev.target.value)} style={CAMPO} />
              </label>
            ))}
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-fuerte)', minHeight: 44 }}>
            <input type="checkbox" checked={!!op.con_pozo} onChange={(ev) => setOp((o) => ({ ...o, con_pozo: ev.target.checked }))} style={{ width: 22, height: 22 }} />
            {t('agua_compensar_pozo')}
          </label>
          {op.con_pozo ? (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
              {(['pozo_l_s', 'pozo_horas_dia'] as const).map((k) => (
                <label key={k} style={ETIQUETA}>
                  {t(`agua_campo_${k}`)}
                  <input type="number" inputMode="decimal" min={0} max={k === 'pozo_horas_dia' ? 24 : undefined} step="any"
                    value={op[k] ?? ''} onChange={(ev) => cambiar(k, ev.target.value)} style={CAMPO} />
                </label>
              ))}
            </div>
          ) : null}
          {acumula && !completo(op) ? <span className="ps-nota">{t('agua_faltan_medidas')}</span> : null}
          <button type="button" className="ps-btn" disabled={!completo(op)} onClick={() => pedir(op)}>{t(acumula ? 'agua_calcular_estanque' : 'agua_calcular')}</button>
        </div>
      </details>

      {error ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : null}

      {datos && mes.length ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <ProximoRiego datos={datos} riegos={riegos} unidad={unidad} />
          <ChipsSemanas semanas={mes} elegida={semanaActiva} onElegir={setElegida}
            total={(x) => { const v = mes.find((m) => m.semana === x)?.valor ?? 0; return v ? `${numero(v, unidad === 'h' ? 1 : 0)} ${unidad}` : t('agua_semana_sin') }} />
          {semanaActiva ? <SemanaTiempoRiego semana={semanaActiva} dias={datos.dias ?? []} riegos={riegos} unidad={unidad} /> : null}
          {semanaActiva ? <AvisosSemana semana={semanaActiva} datos={datos} /> : null}
          {mes.some((x) => !x.conPronostico) ? <span className="ps-nota">{t('agua_sin_pronostico')}</span> : null}
        </div>
      ) : cal?.disponible ? <span className="ps-detalle">{t('agua_sin_riegos')}</span> : null}

      {h ? (
        h.disponible ? (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 'var(--space-3)' }}>
              {[
                { cifra: `${numero(h.normal.bruta_mm)}`, nota: t('agua_tile_normal') },
                { cifra: `${numero(h.seco.bruta_mm)}`, nota: t('agua_tile_seco') },
                datos!.acumula
                  ? datos!.estanque
                    ? { cifra: `${numero(datos!.estanque.capacidad_m3)}`, nota: t('agua_tile_estanque') }
                    : { cifra: `${numero(h.seco.acumular_l_m2)}`, nota: t('agua_tile_acumular') }
                  : { cifra: `${datos!.surcos?.grupos ?? '—'}`, nota: t('agua_tile_grupos') },
              ].map((x) => (
                <div key={x.nota} className="ps-card" style={{ textAlign: 'center', padding: 'var(--space-4) var(--space-2)' }}>
                  <span style={{ display: 'block', fontSize: 'var(--fs-2xl)', fontWeight: 'var(--fw-titulo)' }}>{x.cifra}</span>
                  <span className="ps-nota">{x.nota}</span>
                </div>
              ))}
            </div>
            {datos!.acumula ? <EstadoEstanque datos={datos!} /> : null}
            <details>
              <summary style={RESUMEN}>{t('agua_normal')}</summary>
              <Cifras c={h.normal} acumula={datos!.acumula} />
            </details>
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
