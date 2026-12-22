import { IndiceSeccion } from '../components/IndiceSeccion'
import { IconoArbol, IconoLapiz, IconoCamino, IconoCubo, IconoEstanque, IconoGota, IconoOjo, IconoOlas, IconoPanel, IconoRotar, IconoSol } from '../components/icons'
import { useI18n } from '../i18n'
import { usePredio } from '../state/PredioContext'
import { useEstadoObras, type EstadoObra, type Obra } from '../state/useEstadoObras'
import type { TonoCuadro } from '../components/Cuadro'

const TONO: Record<EstadoObra, TonoCuadro> = { hecho: 'favorable', pendiente: 'neutro', requiere: 'precaucion' }

// Planificar: lo que se decide una vez y se hace después. La rotación y cada obra, a un toque.
export default function Planificar() {
  const { t } = useI18n()
  const { idParcela } = usePredio()
  const estado = useEstadoObras(idParcela)
  // El estado de cada obra arriba a la derecha: Calculado, Por calcular o Primero el estanque.
  const con = (o: Obra) => {
    const e = estado(o)
    return e ? { esquina: t(`infra_paso_${e}`), tono: TONO[e] } : {}
  }
  return (
    <IndiceSeccion
      titulo={t('nav_planificar')}
      sub={t('planificar_sub')}
      entradas={[
        { a: '/planificar/etapas', clave: 'planificar_etapas', Icono: IconoLapiz, detalle: 'planificar_etapas_det', tono: 'precaucion' },
        { a: '/planificar/rotacion', clave: 'planificar_rotacion', Icono: IconoRotar, detalle: 'planificar_rotacion_det' },
        { a: '/terreno/agua', clave: 'campo_agua', Icono: IconoGota, detalle: 'campo_agua_det' },
        { a: '/terreno/sol-viento', clave: 'campo_sol', Icono: IconoSol, detalle: 'campo_sol_det' },
        { a: '/terreno/infra/agua', clave: 'infra_ir_agua', Icono: IconoEstanque, detalle: 'planificar_agua_det', ...con('hidrica') },
        { a: '/terreno/infra/energia', clave: 'infra_ir_energia', Icono: IconoPanel, detalle: 'planificar_energia_det', ...con('energia') },
        { a: '/terreno/infra/caminos', clave: 'infra_ir_caminos', Icono: IconoCamino, detalle: 'planificar_caminos_det', ...con('caminos') },
        { a: '/terreno/infra/arboles', clave: 'infra_ir_arboles', Icono: IconoArbol, detalle: 'planificar_arboles_det', ...con('arboles') },
        { a: '/terreno/infra/subterranea', clave: 'infra_ir_subterranea', Icono: IconoOlas, detalle: 'planificar_subterranea_det', ...con('subterranea') },
        { a: '/terreno/infra/vigilancia', clave: 'infra_ir_vigilancia', Icono: IconoOjo, detalle: 'planificar_vigilancia_det', ...con('vigilancia') },
        { a: '/terreno/infra/materiales', clave: 'infra_ir_materiales', Icono: IconoCubo, detalle: 'planificar_materiales_det', ...con('materiales') },
      ]}
    />
  )
}
