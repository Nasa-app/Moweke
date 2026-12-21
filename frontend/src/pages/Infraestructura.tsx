import { Link, Navigate } from 'react-router-dom'
import { Screen } from '../components/Screen'
import { Chip, type TonoChip } from '../components/Chip'
import { EncabezadoInfra } from '../components/Infra'
import { IconoSiguiente } from '../components/icons'
import { useEstadoObras, type EstadoObra } from '../state/useEstadoObras'
import { usePredio } from '../state/PredioContext'
import { useI18n } from '../i18n'

const TONO: Record<EstadoObra, TonoChip> = { hecho: 'favorable', pendiente: 'neutro', requiere: 'precaucion' }

// Índice del módulo: cada pantalla con su estado (calculado o no). Materiales depende del plan del estanque.
export default function Infraestructura() {
  const { t } = useI18n()
  const { idParcela } = usePredio()
  const estado = useEstadoObras(idParcela)

  if (!idParcela) return <Navigate to="/terreno/perimetro" replace />

  const pasos: { a: string; titulo: string; detalle: string; estado: EstadoObra | null }[] = [
    { a: '/terreno/zonas', titulo: t('infra_ir_hidrico'), detalle: t('infra_ir_hidrico_det'), estado: null },
    { a: '/terreno/infra/agua', titulo: t('infra_ir_agua'), detalle: t('infra_ir_agua_det'), estado: estado('hidrica') },
    { a: '/terreno/infra/energia', titulo: t('infra_ir_energia'), detalle: t('infra_ir_energia_det'), estado: estado('energia') },
    { a: '/terreno/sol-viento', titulo: t('sol_titulo'), detalle: t('sol_enlace'), estado: null },
    { a: '/terreno/infra/materiales', titulo: t('infra_ir_materiales'), detalle: t('infra_ir_materiales_det'), estado: estado('materiales') },
    { a: '/terreno/infra/potreros', titulo: t('infra_ir_potreros'), detalle: t('infra_ir_potreros_det'), estado: estado('potreros') },
    { a: '/terreno/infra/caminos', titulo: t('infra_ir_caminos'), detalle: t('infra_ir_caminos_det'), estado: estado('caminos') },
    { a: '/terreno/infra/arboles', titulo: t('infra_ir_arboles'), detalle: t('infra_ir_arboles_det'), estado: estado('arboles') },
    { a: '/terreno/infra/subterranea', titulo: t('infra_ir_subterranea'), detalle: t('infra_ir_subterranea_det'), estado: estado('subterranea') },
    { a: '/terreno/infra/vigilancia', titulo: t('infra_ir_vigilancia'), detalle: t('infra_ir_vigilancia_det'), estado: estado('vigilancia') },
  ]

  return (
    <Screen>
      <EncabezadoInfra titulo={t('infra_titulo')} volverA="/planificar" />
      <p className="ps-pad ps-lectura" style={{ margin: 'var(--space-2) 0 0 0' }}>{t('infra_sub')}</p>
      <nav aria-label={t('infra_titulo')} className="ps-pad-16" style={{ marginTop: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        {pasos.map((p) => (
          <Link key={p.a} to={p.a} className="ps-card" style={{ textDecoration: 'none', color: 'var(--carbon)', display: 'flex', alignItems: 'center', gap: 'var(--space-3)', minHeight: 'var(--toque-min)' }}>
            <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
              <span style={{ fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-fuerte)', lineHeight: 1.1 }}>{p.titulo}</span>
              <span className="ps-detalle">{p.detalle}</span>
              {p.estado ? <span><Chip tono={TONO[p.estado]}>{t(`infra_paso_${p.estado}`)}</Chip></span> : null}
            </span>
            <IconoSiguiente stroke="var(--verde)" />
          </Link>
        ))}
      </nav>
    </Screen>
  )
}
