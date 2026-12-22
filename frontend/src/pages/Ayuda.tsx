import { IndiceSeccion } from '../components/IndiceSeccion'
import { ComoFunciona } from '../components/ComoFunciona'
import { LangSwitch } from '../components/LangSwitch'
import { Opciones } from '../components/Infra'
import { guardarPerfilUso, usePerfilUso, type PerfilUso } from '../lib/perfilUso'
import { useI18n } from '../i18n'

// Cuenta y ayuda: el idioma, cómo se usa la app, los datos de la cuenta y de dónde sale cada dato.
export default function Ayuda() {
  const { t } = useI18n()
  const perfil = usePerfilUso()
  return (
    <IndiceSeccion
      volverA="/hoy"
      titulo={t('nav_cuenta')}
      sub={t('ayuda_sub')}
      arriba={
        <div className="ps-pad-16" style={{ marginTop: 'var(--space-4)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)', marginBottom: 'var(--space-4)' }}>
            <span className="ps-cuerpo">{t('ayuda_idioma')}</span>
            <LangSwitch />
          </div>
          <Opciones<PerfilUso>
            etiqueta={t('perfil_uso_titulo')}
            opciones={[
              { valor: 'produce', texto: t('perfil_uso_produce') },
              { valor: 'empieza', texto: t('perfil_uso_empieza') },
            ]}
            valor={perfil}
            onCambio={guardarPerfilUso}
          />
          <p className="ps-contexto" style={{ margin: 'var(--space-1) 0 0' }}>{t(perfil === 'empieza' ? 'perfil_uso_empieza_det' : 'perfil_uso_produce_det')}</p>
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
