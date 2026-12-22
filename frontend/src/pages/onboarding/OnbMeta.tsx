import { Link } from 'react-router-dom'
import { Screen, BarraSuperior, Titulo } from '../../components/Screen'
import { StepDots } from '../../components/StepDots'
import { IconoSiguiente } from '../../components/icons'
import { useI18n } from '../../i18n'
import { guardarPerfilUso, type PerfilUso } from '../../lib/perfilUso'

function Opcion({ a, perfil, titulo, sub }: { a: string; perfil: PerfilUso; titulo: string; sub: string }) {
  return (
    <Link to={a} onClick={() => guardarPerfilUso(perfil)} className="ps-card" style={{ textDecoration: 'none', color: 'var(--carbon)', display: 'flex', alignItems: 'center', gap: 'var(--space-3)', padding: 16 }}>
      <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-titulo)', lineHeight: 1.1 }}>{titulo}</span>
        <span className="ps-contexto">{sub}</span>
      </span>
      <span aria-hidden="true" style={{ width: 44, height: 44, borderRadius: 22, background: 'var(--verde)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        <IconoSiguiente tamano={22} stroke="#fff" />
      </span>
    </Link>
  )
}

export default function OnbMeta() {
  const { t } = useI18n()
  return (
    <Screen>
      <BarraSuperior volverA="/onboarding/predio" derecha={<StepDots paso={2} total={3} />} />
      <Titulo>{t('onb_meta_titulo')}</Titulo>

      <div className="ps-pad-16" style={{ marginTop: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        <Opcion a="/onboarding/cultivos" perfil="produce" titulo={t('onb_ya_produzco')} sub={t('onb_ya_produzco_sub')} />
        <Opcion a="/onboarding/listo" perfil="empieza" titulo={t('onb_estoy_empezando')} sub={t('onb_estoy_empezando_sub')} />
      </div>

      <Link to="/onboarding/antes" className="ps-btn-texto" style={{ margin: 'var(--space-3) var(--space-4) 0' }}>
        {t('onb_antes_opcional')}
      </Link>

      <p style={{ margin: 'auto var(--space-4) 36px', paddingTop: 16, textAlign: 'center', fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', color: 'var(--texto-tenue)' }}>
        {t('onb_cambiar_despues')}
      </p>
    </Screen>
  )
}
