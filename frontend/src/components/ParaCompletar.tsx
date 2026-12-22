import { Link } from 'react-router-dom'
import type { Pendiente } from '../lib/configuracion'
import { useConfiguracion } from '../state/useConfiguracion'
import { useI18n } from '../i18n'
import { Fila } from './Accion'

const DESTINO: Record<Pendiente, { a: string; boton: string }> = {
  agua: { a: '/terreno/agua', boton: 'configurar_completar' },
  potreros: { a: '/campo/potrero/nuevo', boton: 'configurar_dibujar' },
  suelo: { a: '/cultivo#suelo', boton: 'configurar_responder' },
}
const A_LA_VISTA = 2

// En Hoy, después de las tareas: lo que falta configurar, de a dos. Se va solo cuando no falta nada; todo está en Configurar.
export function ParaCompletar({ idParcela }: { idParcela: number }) {
  const { t } = useI18n()
  const { datos } = useConfiguracion(idParcela)
  if (!datos?.falta.length) return null
  return (
    <section aria-labelledby="completar-titulo" className="ps-pad-16" style={{ marginTop: 'var(--sep-seccion)' }}>
      <h2 id="completar-titulo" className="ps-h2">{t('completar_titulo')}</h2>
      <ul className="ps-filas">
        {datos.falta.slice(0, A_LA_VISTA).map((f) => (
          <Fila key={f} titulo={t(`completar_${f}`)} detalle={t(`completar_${f}_det`)}>
            <Link to={DESTINO[f].a} className="ps-btn-secundario" aria-label={`${t(DESTINO[f].boton)}: ${t(`completar_${f}`)}`}>{t(DESTINO[f].boton)}</Link>
          </Fila>
        ))}
      </ul>
    </section>
  )
}
