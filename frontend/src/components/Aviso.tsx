import type { CSSProperties, ReactNode } from 'react'
import { IconoAlerta, IconoCerrar, IconoCheck, IconoInfo } from './icons'
import { useI18n } from '../i18n'

export type TonoAviso = 'error' | 'exito' | 'info' | 'advertencia'

const ICONO = { error: IconoAlerta, advertencia: IconoAlerta, exito: IconoCheck, info: IconoInfo } as const

// Un aviso de la interfaz: lo que pasó y, si hay, qué hacer. Lleva un ícono además del color (el color solo no basta) y
// su rol dice cómo se anuncia: un error es una alerta que interrumpe; lo demás espera su turno. `rol="ninguno"` es para
// avisos que ya están dentro de una región que se anuncia sola (los emergentes).
export function Aviso({
  tono,
  children,
  accion,
  onCerrar,
  rol,
  className = '',
  style,
}: {
  tono: TonoAviso
  children: ReactNode
  accion?: ReactNode
  onCerrar?: () => void
  rol?: 'alert' | 'status' | 'ninguno'
  className?: string
  style?: CSSProperties
}) {
  const { t } = useI18n()
  const Icono = ICONO[tono]
  const rolFinal = rol ?? (tono === 'error' ? 'alert' : 'status')
  return (
    <div role={rolFinal === 'ninguno' ? undefined : rolFinal} className={`ps-aviso ps-aviso-${tono} ${className}`.trim()} style={style}>
      <span className="ps-aviso-icono">
        <Icono tamano={20} />
      </span>
      <div className="ps-aviso-texto">{children}</div>
      {accion ? <div className="ps-aviso-accion">{accion}</div> : null}
      {onCerrar ? (
        <button type="button" className="ps-aviso-cerrar" aria-label={t('aviso_cerrar')} onClick={onCerrar}>
          <IconoCerrar tamano={18} />
        </button>
      ) : null}
    </div>
  )
}
