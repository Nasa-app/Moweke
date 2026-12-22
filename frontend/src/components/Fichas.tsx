import { useI18n } from '../i18n'

// Elige qué cultivo o qué lote se mira y, al lado, agrega otro.
export function Fichas({ etiqueta, opciones, elegida, onElegir, onAgregar }: {
  etiqueta: string
  opciones: { id: number; texto: string }[]
  elegida: number | null
  onElegir: (id: number) => void
  onAgregar: () => void
}) {
  const { t } = useI18n()
  return (
    <div className="ps-fichas">
      <div role="group" aria-label={etiqueta}>
        {opciones.map((o) => (
          <button key={o.id} type="button" aria-pressed={o.id === elegida} onClick={() => onElegir(o.id)} className={`ps-pill ${o.id === elegida ? 'activo' : ''}`}>
            {o.texto}
          </button>
        ))}
      </div>
      <button type="button" className="ps-fichas-agregar" onClick={onAgregar}>+ {t('main_agregar')}</button>
    </div>
  )
}
