import { Link, useSearchParams } from 'react-router-dom'
import { Fila, Principal } from '../components/Accion'
import { IndiceSeccion, type EntradaIndice } from '../components/IndiceSeccion'
import { BarraSuperior, Screen, Titulo } from '../components/Screen'
import type { TonoCuadro } from '../components/Cuadro'
import { usePredio } from '../state/PredioContext'
import { useEstadoObras, type EstadoObra, type Obra } from '../state/useEstadoObras'
import { useI18n } from '../i18n'

const TONO: Record<EstadoObra, TonoCuadro> = { hecho: 'favorable', pendiente: 'neutro', requiere: 'precaucion' }

const GRUPOS: { clave: string; entradas: (EntradaIndice & { obra?: Obra })[] }[] = [
  {
    clave: 'agua',
    entradas: [
      { a: '/terreno/agua', clave: 'campo_agua', detalle: 'campo_agua_det' },
      { a: '/terreno/infra/agua', clave: 'infra_ir_agua', detalle: 'planificar_agua_det', obra: 'hidrica' },
      { a: '/terreno/infra/subterranea', clave: 'infra_ir_subterranea', detalle: 'planificar_subterranea_det', obra: 'subterranea' },
    ],
  },
  {
    clave: 'siembra',
    entradas: [
      { a: '/planificar/rotacion', clave: 'planificar_rotacion', detalle: 'planificar_rotacion_det' },
      { a: '/terreno/infra/arboles', clave: 'infra_ir_arboles', detalle: 'planificar_arboles_det', obra: 'arboles' },
      { a: '/terreno/sol-viento', clave: 'campo_sol', detalle: 'campo_sol_det' },
    ],
  },
  {
    clave: 'obras',
    entradas: [
      { a: '/terreno/infra/caminos', clave: 'infra_ir_caminos', detalle: 'planificar_caminos_det', obra: 'caminos' },
      { a: '/terreno/infra/energia', clave: 'infra_ir_energia', detalle: 'planificar_energia_det', obra: 'energia' },
      { a: '/terreno/infra/materiales', clave: 'infra_ir_materiales', detalle: 'planificar_materiales_det', obra: 'materiales' },
      { a: '/terreno/infra/vigilancia', clave: 'infra_ir_vigilancia', detalle: 'planificar_vigilancia_det', obra: 'vigilancia' },
    ],
  },
]

// Mejorar mi campo: lo que se decide una vez y se hace después. Primero el plan por etapas; lo demás, en tres grupos
// (`?grupo=`) que se abren con sus obras y el estado de cada una.
export default function Planificar() {
  const { t } = useI18n()
  const [parametros] = useSearchParams()
  const grupo = GRUPOS.find((g) => g.clave === parametros.get('grupo'))
  if (grupo) return <Grupo clave={grupo.clave} entradas={grupo.entradas} />
  return (
    <Screen>
      <BarraSuperior volverA="/campo" />
      <Titulo>{t('campo_mejorar')}</Titulo>
      <Principal titulo={t('planificar_partir')} detalle={t('planificar_etapas_det')}>
        <Link to="/planificar/etapas" className="ps-btn">{t('planificar_ver_plan')}</Link>
      </Principal>
      <ul className="ps-filas ps-pad-16" style={{ marginTop: 'var(--sep-seccion)' }}>
        {GRUPOS.map(({ clave }) => (
          <Fila key={clave} titulo={t(`planificar_grupo_${clave}`)} detalle={t(`planificar_grupo_${clave}_det`)}>
            <Link to={`/planificar?grupo=${clave}`} className="ps-btn-secundario" aria-label={`${t('tareas_ver')}: ${t(`planificar_grupo_${clave}`)}`}>{t('tareas_ver')}</Link>
          </Fila>
        ))}
      </ul>
    </Screen>
  )
}

function Grupo({ clave, entradas }: (typeof GRUPOS)[number]) {
  const { t } = useI18n()
  const { idParcela } = usePredio()
  const estado = useEstadoObras(idParcela)
  return (
    <IndiceSeccion
      volverA="/planificar"
      titulo={t(`planificar_grupo_${clave}`)}
      sub={t('planificar_sub')}
      entradas={entradas.map(({ obra, ...e }) => {
        const como = obra ? estado(obra) : null
        return como ? { ...e, estado: t(`infra_paso_${como}`), tono: TONO[como] } : e
      })}
    />
  )
}
