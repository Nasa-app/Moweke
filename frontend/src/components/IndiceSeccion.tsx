import type { ComponentType, ReactNode } from 'react'
import { Screen, BarraSuperior, Titulo } from './Screen'
import { Cuadro, type TonoCuadro } from './Cuadro'
import { useI18n } from '../i18n'

type IconoProps = { tamano?: number }
export type EntradaIndice = { a: string; clave: string; Icono: ComponentType<IconoProps>; detalle?: string; esquina?: string; tono?: TonoCuadro }

// Pantalla índice de una pestaña: título, una frase y botones con dibujo de a dos. Cada botón lleva a una pantalla que ya
// existe; la pestaña ordena, no esconde.
export function IndiceSeccion({ titulo, sub, entradas, arriba, tituloEntradas }: { titulo: string; sub: string; entradas: EntradaIndice[]; arriba?: ReactNode; tituloEntradas?: string }) {
  const { t } = useI18n()
  return (
    <Screen>
      <BarraSuperior />
      <Titulo sub={sub}>{titulo}</Titulo>
      {arriba}
      {tituloEntradas ? <h2 className="ps-h2 ps-pad" style={{ margin: 'var(--space-5) 0 0 0' }}>{tituloEntradas}</h2> : null}
      <nav aria-label={titulo} className="ps-pad-16 ps-grid-2" style={{ marginTop: 'var(--space-4)' }}>
        {entradas.map(({ a, clave, Icono, detalle, esquina, tono }) => (
          <Cuadro
            key={a}
            variante="boton"
            destino={a}
            icono={<Icono tamano={26} />}
            titulo={t(clave)}
            detalle={detalle ? t(detalle) : undefined}
            esquina={esquina}
            tono={tono}
          />
        ))}
      </nav>
    </Screen>
  )
}
