import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { canalDesague, guardarConfigAgua, leerConfigAgua, mensajeDeError, type AvisoDesague, type CanalDesague, type OpcionesDesague } from '../lib/api'
import { diaSemana, fechaCorta, numero } from '../lib/formato'
import { guardar, leer } from '../state/storage'
import { useI18n } from '../i18n'
import { Aviso } from './Aviso'
import { MapaCanal } from './Mapa'
import { Desplegable, TablaColumnas, TablaDatos } from './TablaDatos'

const CAMPO = { minHeight: 44, padding: '0 10px', borderRadius: 12, border: '2px solid var(--borde-control)', background: 'var(--blanco)', color: 'var(--carbon)', font: "var(--fw-fuerte) var(--fs-sm) var(--font-texto)", width: '100%' } as const
const ETIQUETA = { display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' } as const
const RESUMEN = { cursor: 'pointer', fontWeight: 'var(--fw-medio)', fontSize: 'var(--fs-sm)', padding: 'var(--space-3) 0' } as const
const AZUL = 'var(--agua)'

// Corte del canal: trapecio a escala con la lámina de agua de diseño.
function Corte({ s }: { s: NonNullable<CanalDesague['seccion']> }) {
  const esc = 120 / Math.max(s.ancho_superior_m, 0.5)
  const w = s.ancho_superior_m * esc, h = s.profundidad_m * esc, b = s.fondo_m * esc, ya = s.altura_agua_m * esc
  const x0 = (w - b) / 2, anchoAgua = b + 2 * s.talud * ya
  const pad = 8
  return (
    <svg viewBox={`${-pad} ${-pad} ${w + 2 * pad} ${h + 2 * pad}`} width={w + 2 * pad} height={h + 2 * pad} aria-hidden="true" style={{ flexShrink: 0 }}>
      <polygon points={`0,0 ${w},0 ${x0 + b},${h} ${x0},${h}`} fill="var(--ilus-tierra)" stroke="var(--ilus-tierra-borde)" strokeWidth={2} />
      <polygon points={`${(w - anchoAgua) / 2},${h - ya} ${(w + anchoAgua) / 2},${h - ya} ${x0 + b},${h} ${x0},${h}`} fill="var(--agua)" opacity={0.85} />
    </svg>
  )
}

// El alta deja un cuadrado aproximado: sobre un predio que el productor no dibujó no hay canal ni bajada que mostrar.
function AvisoPerimetroAproximado() {
  const { t } = useI18n()
  return (
    <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>
      {t('desague_motivo_perimetro_aproximado')}{' '}
      <Link to="/terreno/perimetro" style={{ color: 'var(--verde)', fontWeight: 'var(--fw-fuerte)' }}>{t('desague_dibujar')}</Link>
    </Aviso>
  )
}

function textoAviso(a: AvisoDesague, t: ReturnType<typeof useI18n>['t']) {
  if (a.tipo === 'dividir_sectores') return t('desague_dividir_sectores', { ha: a.ha_max ?? 50 })
  return t(`desague_${a.tipo}`, { v: numero(a.velocidad_m_s, 2) })
}

export function TarjetaDesague({ idParcela, resumen = false, incrustada = false }: { idParcela: number; resumen?: boolean; incrustada?: boolean }) {
  const { t } = useI18n()
  const clave = `desague_${idParcela}`
  const [op, setOp] = useState<OpcionesDesague>(() => leer<OpcionesDesague>(clave, {}))
  const [pedidas, setPedidas] = useState<OpcionesDesague>(op)
  const [datos, setDatos] = useState<CanalDesague | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [marcando, setMarcando] = useState(false)
  const [configLista, setConfigLista] = useState(false)
  const [version, setVersion] = useState(0)

  // Lo guardado en el servidor manda sobre lo del teléfono; si no responde, queda lo del teléfono.
  useEffect(() => {
    let vigente = true
    leerConfigAgua(idParcela)
      .then((c) => {
        if (!vigente || !c.desague || !Object.keys(c.desague).length) return
        setOp(c.desague); setPedidas(c.desague); guardar(clave, c.desague); setVersion((v) => v + 1)
      })
      .catch(() => {})
      .finally(() => { if (vigente) setConfigLista(true) })
    return () => { vigente = false }
  }, [idParcela, clave])

  useEffect(() => {
    if (!configLista) return
    let vigente = true
    canalDesague(idParcela, pedidas)
      .then((d) => { if (vigente) { setDatos(d); setError(null) } })
      .catch((err) => { if (vigente) setError(mensajeDeError(err, t('desague_error'))) })
    return () => { vigente = false }
  }, [idParcela, pedidas, t, configLista])

  function campo(k: keyof OpcionesDesague, v: string) {
    const n = Number(v.replace(',', '.'))
    setOp((o) => { const x = { ...o }; if (v === '' || !(n > 0)) delete x[k]; else x[k] = n; return x })
  }
  function persistir(nuevas: OpcionesDesague) {
    guardar(clave, nuevas)
    setPedidas(nuevas)
    guardarConfigAgua(idParcela, { desague: nuevas }).catch(() => {})
  }
  function calcular() { persistir(op) }
  function marcar(lon: number, lat: number) {
    const nuevas = { ...op, punto_bajo_lon: +lon.toFixed(6), punto_bajo_lat: +lat.toFixed(6) }
    setOp(nuevas); persistir(nuevas); setMarcando(false)
  }

  const ll = datos?.lluvia_diseno
  const avisoClima = !ll ? null : !ll.disponible
    ? <Aviso tono="advertencia" style={{ margin: 0 }}>{t('desague_pocos_anios', { n: ll.anios, min: ll.minimo ?? 2 })}</Aviso>
    : ll.confianza === 'baja'
      ? <Aviso tono="advertencia" style={{ margin: 0 }}>{t('desague_pocos_anios_aprox', { n: ll.anios, rec: ll.anios_recomendados ?? 10 })}</Aviso>
      : null
  const s = datos?.seccion
  const r = datos?.relieve
  const aproximado = r?.motivo === 'perimetro_aproximado'
  const pide = !!r && !aproximado && (r.fuente === 'falta' || marcando)
  const proximo = datos?.proximos_excesos[0]
  const largo = datos?.largo_m ?? r?.trazado?.largo_m
  const banda = s ? (
        <div style={{ background: AZUL, color: 'var(--blanco)', borderRadius: 22, padding: 'var(--space-5)', display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
          {proximo ? (
            <>
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', opacity: 0.9 }}>{t('desague_proxima', { dia: diaSemana(proximo.fecha), fecha: fechaCorta(proximo.fecha) })}</span>
                <span style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--space-2)' }}>
                  <span style={{ fontSize: 'var(--fs-3xl)', fontWeight: 300, lineHeight: 1 }}>{numero(proximo.exceso_mm)}</span>
                  <span style={{ fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-fuerte)' }}>mm</span>
                </span>
                <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', opacity: 0.9 }}>
                  {t('desague_proxima_horas', { h: numero(proximo.horas, 1) })}
                  {datos!.proximos_excesos.length > 1 ? ` · ${t('desague_mas_dias', { n: datos!.proximos_excesos.length - 1 })}` : ''}
                </span>
              </div>
            </>
          ) : <span style={{ fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-titulo)' }}>{t('desague_sin_exceso')}</span>}
        </div>
  ) : null
  const bloqueMapa = datos && r ? (
        <details open={pide || incrustada || undefined}>
          <summary style={incrustada ? { display: 'none' } : RESUMEN}>{t('desague_ver_mapa')}</summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            <MapaCanal perimetro={datos.perimetro} trazado={pide ? undefined : r.trazado?.trazado} salida={pide ? undefined : r.trazado?.salida}
              puntoBajo={r.punto_bajo ?? null} bajada={pide ? undefined : r.bajada} onMarcar={pide ? marcar : undefined} />
            {aproximado ? <AvisoPerimetroAproximado /> : !pide ? (
              <p style={{ margin: 0, fontSize: 'var(--fs-sm)', lineHeight: 1.4 }}>
                {r.fuente === 'dem'
                  ? t('desague_cae_dem', { rumbo: r.rumbo ?? '', p: numero(r.pendiente_pct, 1), d: numero(r.desnivel_m, 1) })
                  : t('desague_cae_productor', { rumbo: r.rumbo ?? '' })}
                {' '}{t('desague_flechas')}{' '}<button type="button" onClick={() => setMarcando(true)} style={{ background: 'none', border: 0, padding: 0, color: 'var(--verde)', fontWeight: 'var(--fw-fuerte)', textDecoration: 'underline', cursor: 'pointer', font: 'inherit' }}>{t('desague_cambiar_marca')}</button>
              </p>
            ) : null}
          </div>
        </details>
      ) : null
  if (incrustada) {
    const formulario = (
      <>
        <p className="ps-nota" style={{ margin: 0 }}>{t('desague_auto_nota')}</p>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)', alignItems: 'end' }}>
          <label style={ETIQUETA}>{t('desague_pendiente')}<input key={`p${version}`} inputMode="decimal" style={CAMPO} placeholder={r?.trazado ? numero(r.trazado.pendiente_canal_pct, 1) : '0,3'} defaultValue={op.pendiente_pct ?? ''} onChange={(e) => campo('pendiente_pct', e.target.value)} /></label>
          <label style={ETIQUETA}>{t('desague_largo')}<input key={`l${version}`} inputMode="decimal" style={CAMPO} placeholder={r?.trazado ? numero(r.trazado.largo_m) : ''} defaultValue={op.largo_m ?? ''} onChange={(e) => campo('largo_m', e.target.value)} /></label>
        </div>
        <button type="button" className="ps-btn-secundario" onClick={calcular} style={{ width: '100%' }}>{t('pastoreo_calcular')}</button>
      </>
    )
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        {error ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : null}
        {avisoClima}
        {datos && r ? (
          <>
            <MapaCanal perimetro={datos.perimetro} trazado={pide ? undefined : r.trazado?.trazado} salida={pide ? undefined : r.trazado?.salida}
              puntoBajo={r.punto_bajo ?? null} bajada={pide ? undefined : r.bajada} onMarcar={pide ? marcar : undefined} />
            {aproximado ? <AvisoPerimetroAproximado /> : pide ? (
              <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{r.motivo && !marcando ? `${t(`desague_motivo_${r.motivo}`)} ` : ''}{t('desague_marca')}</Aviso>
            ) : (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 'var(--space-3)', fontSize: 'var(--fs-sm)' }}>
                <span>{t('desague_cae_corto', { rumbo: r.rumbo ?? '', p: r.pendiente_pct != null ? `${numero(r.pendiente_pct, 1)} %` : '' })}</span>
                <button type="button" onClick={() => setMarcando(true)} style={{ background: 'none', border: 0, padding: 0, color: 'var(--verde)', fontWeight: 'var(--fw-fuerte)', textDecoration: 'underline', cursor: 'pointer', font: 'inherit', whiteSpace: 'nowrap' }}>{t('desague_cambiar_marca_corto')}</button>
              </div>
            )}
          </>
        ) : null}
        {s && ll?.disponible ? (
          <TablaDatos filas={[
            [t('desague_fila_largo'), largo ? `${numero(largo)} m` : '—'],
            [t('desague_fila_profundidad'), `${numero(s.profundidad_m * 100)} cm`],
            [t('desague_fila_boca'), `${numero(s.ancho_superior_m * 100)} cm`],
            [t('desague_fila_fondo'), `${numero(s.fondo_m * 100)} cm`],
            [t('desague_fila_pendiente'), `${numero(s.pendiente_pct, 1)} %`],
            [t('desague_fila_caudal'), `${numero(datos!.caudal_l_s)} L/s`],
            ...(datos!.excavacion_m3 ? [[t('desague_fila_excavar'), `${numero(datos!.excavacion_m3)} m³`] as [string, string]] : []),
          ]} />
        ) : null}
        {datos?.avisos.map((a, i) => <Aviso key={i} tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{textoAviso(a, t)}</Aviso>)}
        <div>
          {s ? (
            <Desplegable titulo={t('desague_proximos_corto')} resumen={datos!.proximos_excesos.length ? t('desague_n_dias', { n: datos!.proximos_excesos.length }) : t('desague_ninguno')}>
              {datos!.proximos_excesos.length ? (
                <TablaColumnas columnas={[t('desague_col_dia'), 'mm', 'm³', t('desague_col_horas')]}
                  filas={datos!.proximos_excesos.map((e) => [`${diaSemana(e.fecha)} ${fechaCorta(e.fecha)}`, numero(e.exceso_mm, 1), numero(e.m3), `${numero(e.horas, 1)} h`])} />
              ) : <span className="ps-nota">{t('desague_sin_exceso')}</span>}
            </Desplegable>
          ) : null}
          {s && ll?.disponible ? (
            <Desplegable titulo={t('desague_como')}>
              <div style={{ display: 'flex', gap: 'var(--space-4)', alignItems: 'center' }}>
                <Corte s={s} />
                <span className="ps-nota">{t('desague_corte_nota')}</span>
              </div>
              <TablaDatos filas={[
                [t('desague_fila_lluvia'), `${numero(ll.mm)} mm`],
                [t('desague_fila_record'), `${numero(ll.maximo_registrado_mm)} mm (${ll.ano_maximo ?? ''})`],
                [t('desague_fila_volumen'), `${numero(datos!.volumen_m3)} m³`],
                [t('desague_fila_talud'), '1:1'],
                [t('desague_fila_escorrentia'), t('desague_supuesto', { v: `${numero((datos!.coef_escorrentia ?? 0) * 100)} %` })],
                [t('desague_fila_manning'), t('desague_supuesto', { v: numero(datos!.manning_n, 2) })],
              ]} />
              <span className="ps-nota">{t('desague_supuestos_nota')}</span>
            </Desplegable>
          ) : null}
          <Desplegable titulo={t('desague_medidas')} resumen={op.pendiente_pct || op.largo_m ? t('desague_a_mano') : t('desague_del_trazado')}>{formulario}</Desplegable>
        </div>
      </div>
    )
  }

  if (resumen) {
    if (!proximo) return null
    return <Link to="/terreno/agua" aria-label={t('agua_ver_detalle')} style={{ margin: 'var(--space-4) var(--space-4) 0', display: 'block', textDecoration: 'none' }}>{banda}</Link>
  }

  return (
    <section className={incrustada ? undefined : 'ps-card'} aria-labelledby={incrustada ? undefined : 'desague-titulo'} style={{ margin: incrustada ? 0 : 'var(--space-4) var(--space-4) 0', padding: incrustada ? 0 : 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      {incrustada ? null : <h2 id="desague-titulo" style={{ margin: 0, fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-fuerte)' }}>{t('desague_titulo')}</h2>}
      {error ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : null}
      {avisoClima}

      {incrustada ? bloqueMapa : null}
      {banda}

      {s && ll?.disponible ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 'var(--space-2)' }}>
          {[
            { cifra: largo ? `${numero(largo)} m` : '—', nota: t('desague_tile_largo') },
            { cifra: `${numero(s.profundidad_m * 100)} cm`, nota: t('desague_profundidad') },
            { cifra: `${numero(s.ancho_superior_m * 100)} cm`, nota: t('desague_boca') },
          ].map((x) => (
            <div key={x.nota} className="ps-card" style={{ textAlign: 'center', padding: 'var(--space-3) var(--space-1)' }}>
              <span style={{ display: 'block', fontSize: 'var(--fs-2xl)', fontWeight: 'var(--fw-titulo)' }}>{x.cifra}</span>
              <span className="ps-nota">{x.nota}</span>
            </div>
          ))}
        </div>
      ) : null}
      {datos?.avisos.map((a, i) => <Aviso key={i} tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{textoAviso(a, t)}</Aviso>)}
      {aproximado ? <AvisoPerimetroAproximado /> : pide ? (
        <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>
          {r!.motivo && !marcando ? `${t(`desague_motivo_${r!.motivo}`)} ` : ''}{t('desague_marca')}
        </Aviso>
      ) : null}

      {incrustada ? null : bloqueMapa}

      {s && ll?.disponible ? (
        <details>
          <summary style={RESUMEN}>{t('desague_como')}</summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', paddingBottom: 'var(--space-2)' }}>
            <div style={{ display: 'flex', gap: 'var(--space-4)', alignItems: 'center' }}>
              <Corte s={s} />
              <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'auto auto', gap: '2px 6px', fontSize: 'var(--fs-sm)' }}>
                <dt style={{ color: 'var(--texto-tenue)' }}>{t('desague_fondo')}</dt><dd style={{ margin: 0, fontWeight: 'var(--fw-fuerte)' }}>{numero(s.fondo_m * 100)} cm</dd>
                <dt style={{ color: 'var(--texto-tenue)' }}>{t('desague_profundidad')}</dt><dd style={{ margin: 0, fontWeight: 'var(--fw-fuerte)' }}>{numero(s.profundidad_m * 100)} cm</dd>
              </dl>
            </div>
            <p style={{ margin: 0, fontSize: 'var(--fs-sm)' }}>{t('desague_caudal', { q: numero(datos!.caudal_l_s), v: numero(datos!.volumen_m3), p: numero(s.pendiente_pct, 1) })}</p>
            <p className="ps-nota" style={{ margin: 0 }}>{t('desague_lluvia', { mm: numero(ll.mm), max: numero(ll.maximo_registrado_mm), ano: ll.ano_maximo ?? '' })}</p>
            <p className="ps-nota" style={{ margin: 0 }}>{t('desague_supuesto', { v: `${numero((datos!.coef_escorrentia ?? 0) * 100)} % ${t('desague_fila_escorrentia').toLowerCase()} · Manning ${numero(datos!.manning_n, 2)}` })} {t('desague_supuestos_nota')}</p>
            {datos!.excavacion_m3 ? <p style={{ margin: 0, fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' }}>{t('desague_excavar', { m3: numero(datos!.excavacion_m3), largo: numero(datos!.largo_m) })}</p> : null}
            {datos!.proximos_excesos.length > 1 ? (
              <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                {datos!.proximos_excesos.map((e) => (
                  <li key={e.fecha} style={{ display: 'flex', gap: 8, fontSize: 'var(--fs-sm)' }}>
                    <strong style={{ minWidth: 92 }}>{diaSemana(e.fecha)} {fechaCorta(e.fecha)}</strong>
                    <span>{t('desague_dia', { mm: numero(e.exceso_mm, 1), m3: numero(e.m3), h: numero(e.horas, 1) })}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </details>
      ) : null}

      <details>
        <summary style={RESUMEN}>{t('desague_medidas')}</summary>
        <p className="ps-nota" style={{ margin: '0 0 var(--space-3)' }}>{t('desague_auto_nota')}</p>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)', alignItems: 'end' }}>
          <label style={ETIQUETA}>{t('desague_pendiente')}<input key={`p${version}`} inputMode="decimal" style={CAMPO} placeholder={r?.trazado ? numero(r.trazado.pendiente_canal_pct, 1) : '0,3'} defaultValue={op.pendiente_pct ?? ''} onChange={(e) => campo('pendiente_pct', e.target.value)} /></label>
          <label style={ETIQUETA}>{t('desague_largo')}<input key={`l${version}`} inputMode="decimal" style={CAMPO} placeholder={r?.trazado ? numero(r.trazado.largo_m) : ''} defaultValue={op.largo_m ?? ''} onChange={(e) => campo('largo_m', e.target.value)} /></label>
        </div>
        <button type="button" className="ps-btn-secundario" onClick={calcular} style={{ marginTop: 'var(--space-4)', width: '100%' }}>{t('pastoreo_calcular')}</button>
      </details>
    </section>
  )
}
