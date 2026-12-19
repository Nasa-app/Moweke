import { IndiceSeccion } from '../components/IndiceSeccion'
import { IconoAyuda, IconoLibro } from '../components/icons'
import { Opciones } from '../components/Infra'
import { guardarPerfilUso, usePerfilUso, type PerfilUso } from '../lib/perfilUso'
import { useI18n } from '../i18n'

// Ayuda: la cuenta y de dónde sale cada dato.
export default function Ayuda() {
  const { t } = useI18n()
  const perfil = usePerfilUso()
  return (
    <IndiceSeccion
      titulo={t('nav_ayuda')}
      sub={t('ayuda_sub')}
      arriba={
        <div className="ps-pad-16" style={{ marginTop: 'var(--space-4)' }}>
          <Opciones<PerfilUso>
            etiqueta={t('perfil_uso_titulo')}
            opciones={[
              { valor: 'produce', texto: t('perfil_uso_produce') },
              { valor: 'empieza', texto: t('perfil_uso_empieza') },
            ]}
            valor={perfil}
            onCambio={guardarPerfilUso}
          />
          <p className="ps-contexto" style={{ margin: 'var(--space-1) 0 0 0' }}>{t(perfil === 'empieza' ? 'perfil_uso_empieza_det' : 'perfil_uso_produce_det')}</p>
        </div>
      }
      entradas={[
        { a: '/perfil', clave: 'ayuda_perfil', Icono: IconoAyuda, detalle: 'ayuda_perfil_det' },
        { a: '/fuentes', clave: 'ayuda_fuentes', Icono: IconoLibro, detalle: 'ayuda_fuentes_det' },
      ]}
    />
  )
}
