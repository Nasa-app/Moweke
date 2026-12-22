import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ALIMENTACIONES_GANADO, CATEGORIAS_GANADO, crearLote, editarLote, mensajeDeError, quitarLote, type AlimentacionGanado, type CategoriaGanado, type EspecieGanado, type Lote } from '../lib/api'
import { aIso } from '../lib/formato'
import { useI18n } from '../i18n'
import { Aviso } from './Aviso'

const CAMPO = { minHeight: 48, padding: '0 12px', width: '100%', boxSizing: 'border-box', borderRadius: 14, border: '2px solid var(--borde-control)', background: 'var(--blanco)', color: 'var(--carbon)', font: "var(--fw-fuerte) var(--fs-lg) var(--font-texto)" } as const
const ETIQUETA = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', minWidth: 0 } as const
const LEYENDA = { fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', padding: 0, marginBottom: 4 } as const

// Un grupo de opciones en una fila que se pliega: un toque elige, sin abrir una lista. Son radios de verdad
// (con flechas y lector de pantalla), dibujados como las pastillas del resto de la app.
function Opciones<T extends string>({ nombre, leyenda, valor, opciones, onCambio }: {
  nombre: string
  leyenda: string
  valor: T | null
  opciones: readonly { valor: T; etiqueta: string }[]
  onCambio: (v: T) => void
}) {
  return (
    <fieldset style={{ border: 'none', padding: 0, margin: 0, minWidth: 0 }}>
      <legend style={LEYENDA}>{leyenda}</legend>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
        {opciones.map((o) => (
          <label key={o.valor} className={`ps-pill ${valor === o.valor ? 'activo' : ''}`} style={{ flex: '1 1 auto', padding: '4px 14px', textAlign: 'center', minHeight: 44 }}>
            <input type="radio" name={nombre} checked={valor === o.valor} onChange={() => onCambio(o.valor)} className="visually-hidden" />
            {o.etiqueta}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

// Alta o edición de un lote (`lote`): lo mínimo para estimar consumo, agua y alertas del clima. Con "Guardar y agregar otro" el formulario
// sigue abierto con la especie, la categoría y la alimentación puestas, para cargar varios lotes seguidos.
export function FormularioLote({ idParcela, lote, onGuardado, onQuitado, onCancelar }: {
  idParcela: number
  lote: Lote | null
  onGuardado: (seguir: boolean) => void
  onQuitado: () => void
  onCancelar: () => void
}) {
  const { t } = useI18n()
  const [hoy] = useState(() => aIso(new Date()))
  const [especie, setEspecie] = useState<EspecieGanado>(lote?.especie ?? 'bovino')
  const [categoria, setCategoria] = useState<CategoriaGanado>(lote?.categoria ?? 'seca_o_toro')
  const [n, setN] = useState(lote ? String(lote.n_animales) : '')
  const [peso, setPeso] = useState(lote ? String(lote.peso_prom_kg) : '')
  const [nombre, setNombre] = useState(lote?.nombre ?? '')
  const [esquila, setEsquila] = useState(lote?.fecha_esquila ?? '')
  const [alimentacion, setAlimentacion] = useState<AlimentacionGanado | null>(lote ? lote.alimentacion : 'pradera')
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [seguro, setSeguro] = useState(false)
  const raiz = useRef<HTMLFormElement>(null)
  const campoN = useRef<HTMLInputElement>(null)
  const seguir = useRef(false)

  // Al abrirlo, el formulario queda a la vista y listo para escribir, aunque lo abra un botón de más abajo.
  useEffect(() => {
    raiz.current?.scrollIntoView({ block: 'nearest' })
    if (!lote) campoN.current?.focus({ preventScroll: true })
  }, [lote])

  function elegirEspecie(e: EspecieGanado) {
    setEspecie(e)
    setCategoria(CATEGORIAS_GANADO[e][0])
    if (e === 'bovino') setEsquila('')
  }

  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    const otro = seguir.current
    setEnviando(true)
    setError(null)
    try {
      const datos = {
        nombre: nombre.trim() || null, especie, categoria, n_animales: Number(n), peso_prom_kg: Number(peso),
        fecha_esquila: especie === 'ovino' && esquila ? esquila : null, alimentacion,
      }
      await (lote ? editarLote(lote.id, datos) : crearLote(idParcela, datos))
      onGuardado(otro)
      if (otro) {
        setN('')
        setPeso('')
        setNombre('')
        setEsquila('')
        setEnviando(false)
        campoN.current?.focus()
      }
    } catch (err) {
      setError(mensajeDeError(err, t('ganado_error_guardar')))
      setEnviando(false)
    }
  }

  async function quitar() {
    if (!lote) return
    if (!seguro) {
      setSeguro(true)
      return
    }
    setEnviando(true)
    setError(null)
    try {
      await quitarLote(lote.id)
      onQuitado()
    } catch (err) {
      setError(mensajeDeError(err, t('ganado_error_quitar')))
      setSeguro(false)
      setEnviando(false)
    }
  }

  return (
    <form ref={raiz} onSubmit={enviar} className="ps-card" style={{ margin: 'var(--sep-seccion) var(--space-4) 0', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: 'var(--fs-lg)' }}>{t(lote ? 'ganado_editar_titulo' : 'ganado_form_titulo')}</h2>
        <button type="button" className="ps-btn-texto" onClick={onCancelar}>{t('ganado_cancelar')}</button>
      </div>

      <Opciones nombre="especie" leyenda={t('ganado_especie')} valor={especie} onCambio={elegirEspecie}
        opciones={(['bovino', 'ovino'] as const).map((e) => ({ valor: e, etiqueta: t(`ganado_especie_${e}`) }))} />

      <Opciones nombre="categoria" leyenda={t('ganado_categoria')} valor={categoria} onCambio={setCategoria}
        opciones={CATEGORIAS_GANADO[especie].map((c) => ({ valor: c, etiqueta: t(`ganado_cat_${c}`) }))} />

      <Opciones nombre="alimentacion" leyenda={t('ganado_alim')} valor={alimentacion} onCambio={setAlimentacion}
        opciones={ALIMENTACIONES_GANADO.map((a) => ({ valor: a, etiqueta: t(`ganado_alim_${a}`) }))} />

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 'var(--space-3)' }}>
        <label style={ETIQUETA}>
          {t('ganado_n')}
          <input ref={campoN} type="number" inputMode="numeric" min={1} max={5000} step={1} required value={n} onChange={(ev) => setN(ev.target.value)} style={CAMPO} />
        </label>
        <label style={ETIQUETA}>
          {t('ganado_peso')}
          <input type="number" inputMode="decimal" min={5} max={1200} step="any" required value={peso} onChange={(ev) => setPeso(ev.target.value)} style={CAMPO} />
        </label>
      </div>

      {especie === 'ovino' ? (
        <label style={ETIQUETA}>
          {t('ganado_esquila')}
          <input type="date" max={hoy} value={esquila} onChange={(ev) => setEsquila(ev.target.value)} style={CAMPO} />
        </label>
      ) : null}

      <details open={nombre !== ''}>
        <summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', fontWeight: 'var(--fw-fuerte)', fontSize: 'var(--fs-sm)', cursor: 'pointer' }}>{t('ganado_poner_nombre')}</summary>
        <label style={ETIQUETA}>
          <span className="visually-hidden">{t('ganado_nombre')}</span>
          <input type="text" maxLength={60} value={nombre} onChange={(ev) => setNombre(ev.target.value)} style={CAMPO} />
        </label>
      </details>

      {error ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : null}
      <div style={{ display: 'flex', gap: 8 }}>
        {lote ? (
          <button type="button" className="ps-btn-secundario" disabled={enviando} onClick={quitar} style={{ flex: 1 }}>{t(seguro ? 'ganado_quitar_seguro' : 'ganado_quitar')}</button>
        ) : (
          <button type="submit" className="ps-btn-secundario" disabled={enviando} onClick={() => { seguir.current = true }} style={{ flex: 1 }}>{t('ganado_guardar_otro')}</button>
        )}
        <button type="submit" className="ps-btn" disabled={enviando} onClick={() => { seguir.current = false }} style={{ flex: 1 }}>{t('ganado_guardar')}</button>
      </div>
    </form>
  )
}
