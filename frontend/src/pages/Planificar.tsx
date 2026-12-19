import { IndiceSeccion } from '../components/IndiceSeccion'
import { IconoArbol, IconoCamino, IconoCubo, IconoEstanque, IconoOjo, IconoOlas, IconoPanel, IconoRotar } from '../components/icons'
import { useI18n } from '../i18n'

// Planificar: lo que se decide una vez y se hace después. La rotación y cada obra, a un toque.
export default function Planificar() {
  const { t } = useI18n()
  return (
    <IndiceSeccion
      titulo={t('nav_planificar')}
      sub={t('planificar_sub')}
      entradas={[
        { a: '/planificar/rotacion', clave: 'planificar_rotacion', Icono: IconoRotar, detalle: 'planificar_rotacion_det' },
        { a: '/terreno/infra/agua', clave: 'infra_ir_agua', Icono: IconoEstanque, detalle: 'planificar_agua_det' },
        { a: '/terreno/infra/energia', clave: 'infra_ir_energia', Icono: IconoPanel, detalle: 'planificar_energia_det' },
        { a: '/terreno/infra/caminos', clave: 'infra_ir_caminos', Icono: IconoCamino, detalle: 'planificar_caminos_det' },
        { a: '/terreno/infra/arboles', clave: 'infra_ir_arboles', Icono: IconoArbol, detalle: 'planificar_arboles_det' },
        { a: '/terreno/infra/subterranea', clave: 'infra_ir_subterranea', Icono: IconoOlas, detalle: 'planificar_subterranea_det' },
        { a: '/terreno/infra/vigilancia', clave: 'infra_ir_vigilancia', Icono: IconoOjo, detalle: 'planificar_vigilancia_det' },
        { a: '/terreno/infra/materiales', clave: 'infra_ir_materiales', Icono: IconoCubo, detalle: 'planificar_materiales_det' },
      ]}
    />
  )
}
