import { IndiceSeccion } from '../components/IndiceSeccion'
import { ComoFunciona } from '../components/ComoFunciona'
import { LangSwitch } from '../components/LangSwitch'
import { useI18n } from '../i18n'

// Cuenta y ayuda: el idioma, los datos de la cuenta y de dónde sale cada dato.
export default function Ayuda() {
  const { t } = useI18n()
  return (
    <IndiceSeccion
      volverA="/hoy"
      titulo={t('nav_cuenta')}
      sub={t('ayuda_sub')}
      arriba={
        <div className="ps-pad-16" style={{ marginTop: 'var(--space-4)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)' }}>
            <span className="ps-cuerpo">{t('ayuda_idioma')}</span>
            <LangSwitch />
          </div>
        </div>
      }
      abajo={<ComoFunciona />}
      entradas={[
        { a: '/perfil', clave: 'ayuda_perfil', detalle: 'ayuda_perfil_det' },
        { a: '/fuentes', clave: 'ayuda_fuentes', detalle: 'ayuda_fuentes_det' },
      ]}
    />
  )
}
