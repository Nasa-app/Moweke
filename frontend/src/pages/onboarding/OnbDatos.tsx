import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Screen, BarraSuperior, Titulo } from '../../components/Screen'
import { StepDots } from '../../components/StepDots'
import { IconoUbicacion } from '../../components/icons'
import { CasillaAcepto, ID_CASILLA_ACEPTO } from '../../components/CasillaAcepto'
import { leerBorrador } from '../../lib/comunas'
import { usePredio } from '../../state/PredioContext'
import { useI18n } from '../../i18n'

const IR_AL_MAPA = '/terreno/perimetro?desde=onboarding'

// Primer paso: privacidad. El mapa abre en la ubicación del dispositivo; el sector y el tipo de terreno se
// preguntan después (paso 2), cuando el predio ya está marcado.
export default function OnbDatos() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const { idParcela } = usePredio()
  const [acepto, setAcepto] = useState(() => leerBorrador().acepto)
  const [falta, setFalta] = useState(false)

  function seguir() {
    if (acepto) {
      navigate(IR_AL_MAPA)
      return
    }
    setFalta(true)
    document.getElementById(ID_CASILLA_ACEPTO)?.focus()
  }

  return (
    <Screen>
      <BarraSuperior volverA="/explorar" derecha={<StepDots paso={1} total={3} />} />
      <Titulo sub={t('onb_datos_sub')}>{t('onb_datos_titulo')}</Titulo>

      <section className="ps-card-plana" style={{ margin: 'var(--sep-seccion) var(--space-4) 0', display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        <span aria-hidden="true" style={{ flex: 'none', width: 44, height: 44, borderRadius: 22, background: 'var(--verde)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <IconoUbicacion stroke="#fff" />
        </span>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-fuerte)', lineHeight: 1.2 }}>{t('onb_datos_sigue_titulo')}</span>
          <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', lineHeight: 1.35, color: 'var(--texto-tenue)' }}>
            {t('onb_datos_sigue_texto')}
          </span>
        </div>
      </section>

      <section aria-label={t('onb_privacidad_titulo')} className="ps-pad-16" style={{ margin: 'var(--sep-seccion) var(--space-4) 0', background: 'var(--cielo)', color: 'var(--carbon)', borderRadius: 20, padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 className="ps-h2">{t('onb_priv_titulo')}</h2>
        <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', lineHeight: 1.3 }}>
          <li>{t('onb_priv_nombre')}</li>
          <li>{t('onb_priv_uso')}</li>
          <li>{t('onb_priv_borrar')}</li>
        </ul>
        <CasillaAcepto acepto={acepto} falta={falta} onCambio={(valor) => { setAcepto(valor); setFalta(false) }} />
      </section>

      <div style={{ marginTop: 'auto', padding: '14px 16px 28px 16px', background: 'var(--arena)', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <button type="button" onClick={seguir} className="ps-btn" style={{ gap: 8 }}>
          <IconoUbicacion stroke="#fff" />
          {t('onb_seguir_marcar')}
        </button>
        {idParcela ? (
          <button type="button" onClick={() => navigate('/onboarding/meta')} className="ps-btn-secundario">
            {t('onb_quedarme')}
          </button>
        ) : null}
      </div>
    </Screen>
  )
}
