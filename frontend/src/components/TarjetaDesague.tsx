import { useEffect, useState } from 'react'
import { canalDesague, mensajeDeError, type AvisoDesague, type CanalDesague, type OpcionesDesague } from '../lib/api'
import { diaSemana, fechaCorta, numero } from '../lib/formato'
import { guardar, leer } from '../state/storage'
import { useI18n } from '../i18n'
import { Aviso } from './Aviso'
import { MapaCanal } from './Mapa'

const CAMPO = { minHeight: 44, padding: '0 10px', borderRadius: 12, border: '2px solid var(--borde-control)', background: '#fff', color: 'var(--carbon)', font: "800 16px 'Alegreya Sans', sans-serif", width: '100%' } as const
const ETIQUETA = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 15, fontWeight: 800 } as const

// Corte del canal: trapecio a escala con la lámina de agua de diseño.
function Corte({ s }: { s: NonNullable<CanalDesague['seccion']> }) {
  const esc = 120 / Math.max(s.ancho_superior_m, 0.5)
  const w = s.ancho_superior_m * esc, h = s.profundidad_m * esc, b = s.fondo_m * esc, ya = s.altura_agua_m * esc
  const x0 = (w - b) / 2, anchoAgua = b + 2 * s.talud * ya
  const pad = 8
  return (
    <svg viewBox={`${-pad} ${-pad} ${w + 2 * pad} ${h + 2 * pad}`} width={w + 2 * pad} height={h + 2 * pad} aria-hidden="true" style={{ flexShrink: 0 }}>
      <polygon points={`0,0 ${w},0 ${x0 + b},${h} ${x0},${h}`} fill="#d9c7a7" stroke="#8a6d45" strokeWidth={2} />
      <polygon points={`${(w - anchoAgua) / 2},${h - ya} ${(w + anchoAgua) / 2},${h - ya} ${x0 + b},${h} ${x0},${h}`} fill="#4a90d9" opacity={0.85} />
    </svg>
  )
}

function textoAviso(a: AvisoDesague, t: ReturnType<typeof useI18n>['t']) {
  if (a.tipo === 'dividir_sectores') return t('desague_dividir_sectores', { ha: a.ha_max ?? 50 })
  return t(`desague_${a.tipo}`, { v: numero(a.velocidad_m_s, 2) })
}

export function TarjetaDesague({ idParcela }: { idParcela: number }) {
  const { t } = useI18n()
  const clave = `desague_${idParcela}`
  const [op, setOp] = useState<OpcionesDesague>(() => leer<OpcionesDesague>(clave, {}))
  const [pedidas, setPedidas] = useState<OpcionesDesague>(op)
  const [datos, setDatos] = useState<CanalDesague | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [marcando, setMarcando] = useState(false)

  useEffect(() => {
    let vigente = true
    canalDesague(idParcela, pedidas)
      .then((d) => { if (vigente) { setDatos(d); setError(null) } })
      .catch((err) => { if (vigente) setError(mensajeDeError(err, t('desague_error'))) })
    return () => { vigente = false }
  }, [idParcela, pedidas, t])

  function campo(k: keyof OpcionesDesague, v: string) {
    const n = Number(v.replace(',', '.'))
    setOp((o) => { const x = { ...o }; if (v === '' || !(n > 0)) delete x[k]; else x[k] = n; return x })
  }
  function calcular() { guardar(clave, op); setPedidas(op) }
  function marcar(lon: number, lat: number) {
    const nuevas = { ...op, punto_bajo_lon: +lon.toFixed(6), punto_bajo_lat: +lat.toFixed(6) }
    setOp(nuevas); guardar(clave, nuevas); setPedidas(nuevas); setMarcando(false)
  }

  const ll = datos?.lluvia_diseno
  const s = datos?.seccion
  return (
    <section className="ps-card" aria-labelledby="desague-titulo" style={{ margin: '14px 16px 0 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h2 id="desague-titulo" style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>{t('desague_titulo')}</h2>
      <p className="ps-nota" style={{ margin: 0 }}>{t('desague_sub')}</p>
      {error ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : null}
      {ll && !ll.disponible ? <Aviso tono="advertencia" style={{ margin: 0 }}>{t('desague_pocos_anios', { n: ll.anios, min: ll.minimo ?? 10 })}</Aviso> : null}
      {datos ? (() => {
        const r = datos.relieve
        const pide = r.fuente === 'falta' || marcando
        return (
          <>
            <MapaCanal perimetro={datos.perimetro} trazado={pide ? undefined : r.trazado?.trazado} salida={pide ? undefined : r.trazado?.salida}
              puntoBajo={r.punto_bajo ?? null} onMarcar={pide ? marcar : undefined} />
            {pide ? (
              <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>
                {r.motivo && !marcando ? `${t(`desague_motivo_${r.motivo}`)} ` : ''}{t('desague_marca')}
              </Aviso>
            ) : (
              <p style={{ margin: 0, fontSize: 15 }}>
                {r.fuente === 'dem'
                  ? t('desague_cae_dem', { rumbo: r.rumbo ?? '', p: numero(r.pendiente_pct, 1), d: numero(r.desnivel_m, 1) })
                  : t('desague_cae_productor', { rumbo: r.rumbo ?? '' })}
                {' '}<button type="button" className="ps-enlace" onClick={() => setMarcando(true)} style={{ background: 'none', border: 0, padding: 0, color: 'var(--verde)', fontWeight: 800, textDecoration: 'underline', cursor: 'pointer', font: 'inherit' }}>{t('desague_cambiar_marca')}</button>
              </p>
            )}
          </>
        )
      })() : null}
      {s && ll?.disponible ? (
        <>
          <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
            <Corte s={s} />
            <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'auto auto', gap: '2px 10px', fontSize: 16 }}>
              <dt style={{ color: 'var(--texto-tenue)', fontWeight: 700 }}>{t('desague_fondo')}</dt><dd style={{ margin: 0, fontWeight: 800 }}>{numero(s.fondo_m * 100)} cm</dd>
              <dt style={{ color: 'var(--texto-tenue)', fontWeight: 700 }}>{t('desague_profundidad')}</dt><dd style={{ margin: 0, fontWeight: 800 }}>{numero(s.profundidad_m * 100)} cm</dd>
              <dt style={{ color: 'var(--texto-tenue)', fontWeight: 700 }}>{t('desague_boca')}</dt><dd style={{ margin: 0, fontWeight: 800 }}>{numero(s.ancho_superior_m * 100)} cm</dd>
            </dl>
          </div>
          <p style={{ margin: 0, fontSize: 15 }}>{t('desague_caudal', { q: numero(datos!.caudal_l_s), v: numero(datos!.volumen_m3), p: numero(s.pendiente_pct, 1) })}</p>
          <p className="ps-nota" style={{ margin: 0 }}>{t('desague_lluvia', { mm: numero(ll.mm), max: numero(ll.maximo_registrado_mm), ano: ll.ano_maximo ?? '' })}</p>
          {datos!.excavacion_m3 ? <p style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>{t('desague_excavar', { m3: numero(datos!.excavacion_m3), largo: numero(datos!.largo_m) })}</p> : null}
        </>
      ) : null}
      {datos?.avisos.map((a, i) => <Aviso key={i} tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{textoAviso(a, t)}</Aviso>)}
      {s ? (
        <div>
          <h3 style={{ margin: '4px 0', fontSize: 17, fontWeight: 800 }}>{t('desague_proximos')}</h3>
          {datos!.proximos_excesos.length === 0 ? <p className="ps-nota" style={{ margin: 0 }}>{t('desague_sin_exceso')}</p> : (
            <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 4 }}>
              {datos!.proximos_excesos.map((e) => (
                <li key={e.fecha} style={{ display: 'flex', gap: 8, fontSize: 15 }}>
                  <strong style={{ minWidth: 92 }}>{diaSemana(e.fecha)} {fechaCorta(e.fecha)}</strong>
                  <span>{t('desague_dia', { mm: numero(e.exceso_mm, 1), m3: numero(e.m3), h: numero(e.horas, 1) })}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
      <details>
        <summary style={{ cursor: 'pointer', fontWeight: 800, fontSize: 16, padding: '6px 0' }}>{t('desague_medidas')}</summary>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <label style={ETIQUETA}>{t('desague_pendiente_auto')}<input inputMode="decimal" style={CAMPO} defaultValue={op.pendiente_pct ?? ''} onChange={(e) => campo('pendiente_pct', e.target.value)} /></label>
          <label style={ETIQUETA}>{t('desague_largo_auto')}<input inputMode="decimal" style={CAMPO} defaultValue={op.largo_m ?? ''} onChange={(e) => campo('largo_m', e.target.value)} /></label>
        </div>
        <button type="button" className="ps-btn-secundario" onClick={calcular} style={{ marginTop: 8, width: '100%' }}>{t('pastoreo_calcular')}</button>
      </details>
    </section>
  )
}
