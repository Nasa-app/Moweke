import { useState, type FormEvent } from 'react'
import { ALIMENTACIONES_GANADO, CATEGORIAS_GANADO, crearLote, mensajeDeError, type AlimentacionGanado, type CategoriaGanado, type EspecieGanado } from '../lib/api'
import { aIso } from '../lib/formato'
import { useI18n } from '../i18n'
import { Aviso } from './Aviso'

const CAMPO = { minHeight: 52, padding: '0 14px', borderRadius: 16, border: '2px solid var(--borde-control)', background: 'var(--blanco)', color: 'var(--carbon)', font: "700 var(--fs-lg) 'Alegreya Sans', sans-serif" } as const
const ETIQUETA = { display: 'flex', flexDirection: 'column', gap: 6, fontSize: 'var(--fs-lg)', fontWeight: 700 } as const

// Alta de un lote: lo mínimo para estimar consumo, agua y alertas del clima.
export function FormularioLote({ idParcela, onGuardado, onCancelar }: {
  idParcela: number
  onGuardado: () => void
  onCancelar: () => void
}) {
  const { t } = useI18n()
  const [hoy] = useState(() => aIso(new Date()))
  const [especie, setEspecie] = useState<EspecieGanado>('bovino')
  const [categoria, setCategoria] = useState<CategoriaGanado>('seca_o_toro')
  const [n, setN] = useState('')
  const [peso, setPeso] = useState('')
  const [nombre, setNombre] = useState('')
  const [esquila, setEsquila] = useState('')
  const [alimentacion, setAlimentacion] = useState<AlimentacionGanado>('pradera')
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  function elegirEspecie(e: EspecieGanado) {
    setEspecie(e)
    setCategoria(CATEGORIAS_GANADO[e][0])
    if (e === 'bovino') setEsquila('')
  }

  async function enviar(ev: FormEvent) {
    ev.preventDefault()
    setEnviando(true)
    setError(null)
    try {
      await crearLote(idParcela, {
        nombre: nombre.trim() || null, especie, categoria, n_animales: Number(n), peso_prom_kg: Number(peso),
        fecha_esquila: especie === 'ovino' && esquila ? esquila : null, alimentacion,
      })
      onGuardado()
    } catch (err) {
      setError(mensajeDeError(err, t('ganado_error_guardar')))
      setEnviando(false)
    }
  }

  return (
    <form onSubmit={enviar} className="ps-card" style={{ margin: '14px 16px 0 16px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h2 style={{ margin: 0, fontSize: 'var(--fs-xl)' }}>{t('ganado_form_titulo')}</h2>

      <fieldset style={{ border: 'none', padding: 0, margin: 0, display: 'flex', gap: 8 }}>
        <legend style={{ fontSize: 'var(--fs-lg)', fontWeight: 700, marginBottom: 6 }}>{t('ganado_especie')}</legend>
        {(['bovino', 'ovino'] as const).map((e) => (
          <label key={e} style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, minHeight: 52, padding: '0 14px', borderRadius: 16, background: 'var(--blanco)', boxShadow: especie === e ? '0 0 0 3px var(--verde)' : 'var(--sombra-1)', cursor: 'pointer', fontWeight: 700, fontSize: 'var(--fs-lg)' }}>
            <input type="radio" name="especie" checked={especie === e} onChange={() => elegirEspecie(e)} className="visually-hidden" />
            {t(`ganado_especie_${e}`)}
          </label>
        ))}
      </fieldset>

      <label style={ETIQUETA}>
        {t('ganado_categoria')}
        <select value={categoria} onChange={(ev) => setCategoria(ev.target.value as CategoriaGanado)} style={CAMPO}>
          {CATEGORIAS_GANADO[especie].map((c) => <option key={c} value={c}>{t(`ganado_cat_${c}`)}</option>)}
        </select>
      </label>

      <fieldset style={{ border: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <legend style={{ fontSize: 'var(--fs-lg)', fontWeight: 700, marginBottom: 6 }}>{t('ganado_alim')}</legend>
        {ALIMENTACIONES_GANADO.map((a) => (
          <label key={a} style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 52, padding: '0 14px', borderRadius: 16, background: 'var(--blanco)', boxShadow: alimentacion === a ? '0 0 0 3px var(--verde)' : '0 0 0 2px var(--borde-control)', fontWeight: 700, fontSize: 'var(--fs-lg)', cursor: 'pointer' }}>
            <input type="radio" name="alimentacion" checked={alimentacion === a} onChange={() => setAlimentacion(a)} className="visually-hidden" />
            {t(`ganado_alim_${a}`)}
          </label>
        ))}
      </fieldset>

      <label style={ETIQUETA}>
        {t('ganado_n')}
        <input type="number" inputMode="numeric" min={1} max={5000} step={1} required value={n} onChange={(ev) => setN(ev.target.value)} style={CAMPO} />
      </label>

      <label style={ETIQUETA}>
        {t('ganado_peso')}
        <input type="number" inputMode="decimal" min={5} max={1200} step="any" required value={peso} onChange={(ev) => setPeso(ev.target.value)} style={CAMPO} />
      </label>

      <label style={ETIQUETA}>
        {t('ganado_nombre')}
        <input type="text" maxLength={60} value={nombre} onChange={(ev) => setNombre(ev.target.value)} style={CAMPO} />
      </label>

      {especie === 'ovino' ? (
        <label style={ETIQUETA}>
          {t('ganado_esquila')}
          <input type="date" max={hoy} value={esquila} onChange={(ev) => setEsquila(ev.target.value)} style={CAMPO} />
        </label>
      ) : null}

      {error ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : null}
      <button type="submit" className="ps-btn" disabled={enviando}>{t('ganado_guardar')}</button>
      <button type="button" className="ps-btn ps-btn-secundario" onClick={onCancelar}>{t('ganado_cancelar')}</button>
    </form>
  )
}
