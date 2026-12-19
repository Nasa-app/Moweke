import { IndiceSeccion } from '../components/IndiceSeccion'
import { IconoAyuda, IconoLibro } from '../components/icons'
import { useI18n } from '../i18n'

// Ayuda: la cuenta y de dónde sale cada dato.
export default function Ayuda() {
  const { t } = useI18n()
  return (
    <IndiceSeccion
      titulo={t('nav_ayuda')}
      sub={t('ayuda_sub')}
      entradas={[
        { a: '/perfil', clave: 'ayuda_perfil', Icono: IconoAyuda, detalle: 'ayuda_perfil_det' },
        { a: '/fuentes', clave: 'ayuda_fuentes', Icono: IconoLibro, detalle: 'ayuda_fuentes_det' },
      ]}
    />
  )
}
