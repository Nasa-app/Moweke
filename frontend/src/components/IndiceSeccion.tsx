import type { ReactNode } from 'react'
import { Screen, BarraSuperior, Titulo } from './Screen'
import { Cuadro, type TonoCuadro } from './Cuadro'
import { useI18n } from '../i18n'

export type EntradaIndice = { a: string; clave: string; detalle?: string; estado?: string; tono?: TonoCuadro }

// Pantalla índice: título, una frase y botones de a dos, con el estado cuando lo hay. Cada botón lleva a una pantalla que ya
// existe; el índice ordena, no esconde.
export function IndiceSeccion({ titulo, sub, entradas, arriba, abajo, tituloEntradas, volverA }: { volverA: string; titulo: string; sub: string; entradas: EntradaIndice[]; arriba?: ReactNode; abajo?: ReactNode; tituloEntradas?: string }) {
  const { t } = useI18n()
  return (
    <Screen>
      <BarraSuperior volverA={volverA} />
      <Titulo sub={sub}>{titulo}</Titulo>
      {arriba}
      {tituloEntradas ? <h2 className="ps-h2 ps-pad" style={{ margin: 'var(--space-5) 0 0' }}>{tituloEntradas}</h2> : null}
      <nav aria-label={titulo} className="ps-pad-16 ps-grid-2" style={{ marginTop: 'var(--space-4)' }}>
        {entradas.map(({ a, clave, detalle, estado, tono }) => (
          <Cuadro
            key={a}
            destino={a}
            titulo={t(clave)}
            detalle={detalle ? t(detalle) : undefined}
            estado={estado}
            tono={tono}
          />
        ))}
      </nav>
      {abajo}
    </Screen>
  )
}
