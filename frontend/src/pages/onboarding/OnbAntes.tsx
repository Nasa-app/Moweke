import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Screen, BarraSuperior, Titulo } from '../../components/Screen'
import { guardarBorrador, leerBorrador } from '../../lib/comunas'
import { leer, guardar } from '../../state/storage'
import { useI18n } from '../../i18n'

// El valor ('Papa', 'Nada'...) es lo que se guarda en el dispositivo; la etiqueta es lo que se muestra.
const OPCIONES = [
  { valor: 'Papa', etiqueta: 'onb_antes_papa' },
  { valor: 'Ajo', etiqueta: 'onb_antes_ajo' },
  { valor: 'Haba', etiqueta: 'onb_antes_haba' },
  { valor: 'Avena', etiqueta: 'onb_antes_avena' },
  { valor: 'Nada', etiqueta: 'onb_antes_nada' },
  { valor: 'Otro', etiqueta: 'onb_antes_otro' },
]
// Nada viene elegido de antemano: lo que no se responde queda sin responder, no como "Papa".
const TEMPORADAS = [
  { clave: 'esta', etiqueta: 'onb_antes_esta' },
  { clave: 'pasado', etiqueta: 'onb_antes_pasado' },
  { clave: 'hace2', etiqueta: 'onb_antes_hace2' },
] as const

export default function OnbAntes() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const [elegido, setElegido] = useState(() => leer<Record<string, string>>('onboarding_antes', {}))

  // Sobre el predio ya marcado: opcional, y queda en este dispositivo. El sector se muestra en Tu terreno cuando el
  // predio no tiene región.
  const [sector, setSector] = useState(() => leerBorrador().sector)

  function elegir(temporada: string, valor: string) {
    const nuevo = { ...elegido, [temporada]: valor }
    setElegido(nuevo)
    guardar('onboarding_antes', nuevo)
  }

  return (
    <Screen>
      <BarraSuperior volverA="/onboarding/meta" />
      <Titulo sub={t('onb_antes_sub')}>{t('onb_antes_titulo')}</Titulo>

      {TEMPORADAS.map(({ clave, etiqueta }) => (
        <fieldset key={clave} className="ps-pad-16" style={{ marginTop: 'var(--space-3)', border: 'none', padding: 0 }}>
          <legend style={{ padding: '0 4px', marginBottom: 8, fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-fuerte)' }}>{t(etiqueta)}</legend>
          <div className="ps-grid-3">
            {OPCIONES.map(({ valor, etiqueta: etiquetaOpcion }) => (
              <label key={valor} className={`ps-pill ${elegido[clave] === valor ? 'activo' : ''}`}>
                <input type="radio" name={`t-${clave}`} checked={elegido[clave] === valor} onChange={() => elegir(clave, valor)} className="visually-hidden" />
                {t(etiquetaOpcion)}
              </label>
            ))}
          </div>
        </fieldset>
      ))}

      <fieldset className="ps-pad-16" style={{ marginTop: 'var(--space-5)', border: 'none', padding: 0 }}>
        <legend style={{ padding: '0 4px', marginBottom: 2, fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-fuerte)' }}>{t('onb_antes_parcela')}</legend>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', marginTop: 'var(--space-2)' }}>
          <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', padding: '0 4px' }}>{t('onb_antes_sector')}</span>
          <input
            type="text"
            value={sector}
            maxLength={60}
            placeholder={t('onb_antes_sector_ejemplo')}
            onChange={(e) => {
              setSector(e.target.value)
              guardarBorrador({ sector: e.target.value })
            }}
            style={{ minHeight: 52, padding: '0 14px', borderRadius: 16, border: '2px solid var(--borde-control)', background: 'var(--blanco)', color: 'var(--carbon)', font: "var(--fw-fuerte) var(--fs-lg) var(--font-texto)" }}
          />
        </label>
      </fieldset>

      <div style={{ marginTop: 'auto', padding: '16px 16px 32px 16px', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
        <button type="button" onClick={() => navigate('/onboarding/meta')} className="ps-btn">
          {t('seguir')}
        </button>
        <button type="button" onClick={() => navigate('/onboarding/meta')} className="ps-btn-texto">
          {t('onb_no_me_acuerdo')}
        </button>
      </div>
    </Screen>
  )
}
