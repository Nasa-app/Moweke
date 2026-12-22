import { useMemo, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Screen, BarraSuperior, Titulo } from '../components/Screen'
import { Aviso } from '../components/Aviso'
import { MapaDibujo } from '../components/Mapa'
import { UsoPotrero } from '../components/UsoPotrero'
import { aPoligono, hectareasDe, type Punto } from '../lib/geometria'
import { crearPotrero, mensajeDeError, type UsoPotrero as Uso } from '../lib/api'
import { numero } from '../lib/formato'
import { useAvisos } from '../state/useAvisos'
import { usePotreros } from '../state/usePotreros'
import { usePredio } from '../state/PredioContext'
import { useI18n } from '../i18n'

const NADA: Uso = { id_cultivo: null, id_lote: null }
const VISTA = '/campo?vista=potreros'
const ZOOM_INICIAL = 15

// Dibujar un potrero: sus esquinas sobre el mapa del predio y qué hay en él. "Guardar y otro" deja el mapa listo para el
// siguiente, porque casi siempre se dibujan varios seguidos.
export default function PotreroNuevo() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const avisar = useAvisos()
  const { idParcela } = usePredio()
  const { potreros, perimetro, error: errorCarga, recargar } = usePotreros(idParcela)
  const [esquinas, setEsquinas] = useState<Punto[]>([])
  const [uso, setUso] = useState<Uso>(NADA)
  const [nombre, setNombre] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fondo = useMemo(() => (perimetro ? { perimetro, potreros: (potreros ?? []).map((p) => p.perimetro) } : undefined), [perimetro, potreros])

  if (!idParcela) return <Navigate to="/campo" replace />
  const listo = esquinas.length >= 3

  async function guardar(otro: boolean) {
    if (!idParcela) return
    setEnviando(true)
    setError(null)
    try {
      await crearPotrero(idParcela, { perimetro: aPoligono(esquinas), nombre: nombre.trim() || null, ...uso })
      avisar(t('potrero_guardado'))
      if (!otro) {
        navigate(VISTA, { replace: true })
        return
      }
      setEsquinas([])
      setUso(NADA)
      setNombre('')
      recargar()
      window.scrollTo({ top: 0 })
    } catch (err) {
      setError(mensajeDeError(err, t('potrero_error_guardar')))
    }
    setEnviando(false)
  }

  return (
    <Screen>
      <BarraSuperior volverA={VISTA} />
      <Titulo sub={t('potrero_nuevo_sub')}>{t('potrero_nuevo')}</Titulo>

      <div className="ps-pad-16" style={{ marginTop: 'var(--space-3)' }}>
        {fondo ? (
          <MapaDibujo centro={[fondo.perimetro.coordinates[0][0][1], fondo.perimetro.coordinates[0][0][0]]} zoom={ZOOM_INICIAL} esquinas={esquinas} onCambio={setEsquinas} fondo={fondo} />
        ) : errorCarga ? <Aviso tono="error" style={{ margin: 0 }}>{errorCarga}</Aviso> : <div className="ps-mapa" aria-hidden="true" />}
      </div>

      <div className="ps-pad-16" style={{ marginTop: 'var(--space-3)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-2)' }}>
        <span style={{ fontSize: listo ? 'var(--fs-2xl)' : 'var(--fs-sm)', fontWeight: 'var(--fw-titulo)' }}>
          {listo ? `≈ ${numero(hectareasDe(esquinas), 1)} ha` : esquinas.length === 1 ? t('perimetro_esquina_una') : t('perimetro_esquinas', { n: esquinas.length })}
        </span>
        <span style={{ display: 'flex', gap: 'var(--space-2)' }}>
          <button type="button" onClick={() => setEsquinas(esquinas.slice(0, -1))} disabled={!esquinas.length} className="ps-btn-secundario" style={{ padding: '0 var(--space-3)', minHeight: 48 }}>{t('deshacer')}</button>
          <button type="button" onClick={() => setEsquinas([])} disabled={!esquinas.length} className="ps-btn-secundario" style={{ padding: '0 var(--space-3)', minHeight: 48 }}>{t('perimetro_borrar')}</button>
        </span>
      </div>

      <div className="ps-pad-16" style={{ marginTop: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <UsoPotrero key={potreros?.length} idParcela={idParcela} valor={uso} onCambio={setUso} />
        <label style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
          <span className="ps-contexto">{t('potrero_nombre_opcional')}</span>
          <input type="text" className="ps-campo" value={nombre} maxLength={60} placeholder={t('potrero_nombre_ejemplo')} onChange={(e) => setNombre(e.target.value)} />
        </label>
        {error ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : null}
        <div className="ps-acciones">
          <button type="button" className="ps-btn" disabled={!listo || enviando} onClick={() => guardar(false)}>{enviando ? t('cargando') : t('potrero_guardar')}</button>
          <button type="button" className="ps-btn-secundario" style={{ flexGrow: 3 }} disabled={!listo || enviando} onClick={() => guardar(true)}>{t('potrero_guardar_otro')}</button>
        </div>
      </div>
    </Screen>
  )
}
