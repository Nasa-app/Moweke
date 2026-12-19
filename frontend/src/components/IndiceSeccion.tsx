import type { ComponentType } from 'react'
import { Screen, BarraSuperior, Titulo } from './Screen'
import { Cuadro } from './Cuadro'
import { useI18n } from '../i18n'

type IconoProps = { tamano?: number }
export type EntradaIndice = { a: string; clave: string; Icono: ComponentType<IconoProps>; detalle?: string }

// Pantalla índice de una pestaña: título, una frase y botones con dibujo de a dos. Cada botón lleva a una pantalla que ya
// existe; la pestaña ordena, no esconde.
export function IndiceSeccion({ titulo, sub, entradas }: { titulo: string; sub: string; entradas: EntradaIndice[] }) {
  const { t } = useI18n()
  return (
    <Screen>
      <BarraSuperior />
      <Titulo sub={sub}>{titulo}</Titulo>
      <nav aria-label={titulo} className="ps-pad-16 ps-grid-2" style={{ marginTop: 'var(--space-4)' }}>
        {entradas.map(({ a, clave, Icono, detalle }) => (
          <Cuadro
            key={a}
            variante="boton"
            destino={a}
            icono={<Icono tamano={26} />}
            titulo={t(clave)}
            detalle={detalle ? t(detalle) : undefined}
          />
        ))}
      </nav>
    </Screen>
  )
}
