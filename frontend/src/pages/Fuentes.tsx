import { Link } from 'react-router-dom'
import { Screen, BarraSuperior, Titulo } from '../components/Screen'
import { IconoUbicacion } from '../components/icons'
import { CLASE_ORIGEN, FUENTES, type Origen } from '../lib/fuentes'
import { usePredio } from '../state/PredioContext'
import { useI18n } from '../i18n'

const CLAVE_ORIGEN: Record<Origen, string> = {
  NASA: 'origen_nasa',
  Copernicus: 'origen_copernicus',
  Chile: 'origen_chile',
  'Otras fuentes': 'origen_otras',
  Comunidad: 'origen_comunidad',
}

export default function Fuentes() {
  const { t } = useI18n()
  const { idParcela } = usePredio()
  return (
    <Screen>
      <BarraSuperior volverA="/configurar" />
      <Titulo>{t('fuentes_titulo')}</Titulo>

      <div className="ps-pad-16" style={{ marginTop: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 12 }}>
        {FUENTES.map((f) => (
          <article key={f.titulo} className="ps-card" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
              {f.origenes.map((o) => (
                <span key={o} className={`ps-chip ${CLASE_ORIGEN[o]}`}>{t(CLAVE_ORIGEN[o])}</span>
              ))}
            </span>
            <h2 style={{ margin: 0, fontWeight: 'var(--fw-fuerte)', fontSize: 'var(--fs-lg)' }}>{f.titulo}</h2>
            <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' }}>{f.detalle}</span>
            <span className="ps-lectura">{f.nota}</span>
          </article>
        ))}
        <article className="ps-card" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <h2 style={{ margin: 0, fontWeight: 'var(--fw-fuerte)', fontSize: 'var(--fs-lg)' }}>{t('fuentes_tus_parcelas')}</h2>
          <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' }}>{t('fuentes_lo_que_marcas')}</span>
          <span className="ps-lectura">{t('fuentes_se_guarda')}</span>
        </article>
      </div>

      {/* Sin predio, los datos son de la zona y no del lugar exacto: marcarlo es lo que los afina. */}
      {idParcela ? null : (
        <Link to="/terreno/perimetro" className="ps-pad-16 ps-btn-secundario" style={{ margin: 'var(--space-4) var(--space-4) var(--space-6)', gap: 8, textDecoration: 'none' }}>
          <IconoUbicacion />
          {t('fuentes_mas_precision')}
        </Link>
      )}
    </Screen>
  )
}
