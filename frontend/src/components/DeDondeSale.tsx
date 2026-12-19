import { useId, useState, type ReactNode } from 'react'
import { useI18n } from '../i18n'

// La fuente de un dato queda a un toque en vez de ir en letra chica bajo cada tarjeta. Al abrirla se lee en tamaño
// normal, con su enlace si lo tiene.
export function DeDondeSale({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  const [abierta, setAbierta] = useState(false)
  const id = useId()
  return (
    <div className="ps-de-donde">
      <button type="button" className="ps-de-donde-boton" aria-expanded={abierta} aria-controls={id} onClick={() => setAbierta((a) => !a)}>
        {abierta ? t('comun_ocultar_fuente') : t('comun_de_donde_sale')}
      </button>
      {abierta ? (
        <div id={id} className="ps-lectura">
          {children}
        </div>
      ) : null}
    </div>
  )
}
