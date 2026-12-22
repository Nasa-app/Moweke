import { useEffect, useState } from 'react'
import { canalDesague, leerConfigAgua, type OpcionesDesague } from '../lib/api'
import { leer } from './storage'

// Lluvia que sobra en los próximos días, con las medidas del canal que el productor guardó (las mismas de Agua del
// predio). Si no se puede leer, no hay tarea de desagüe: la tarjeta completa sigue en Agua del predio.
export function useExcesos(idParcela: number) {
  const [excesos, setExcesos] = useState<{ fecha: string; exceso_mm: number; horas: number | null }[]>([])
  useEffect(() => {
    let vigente = true
    leerConfigAgua(idParcela)
      .then((c) => c.desague ?? {})
      .catch(() => leer<OpcionesDesague>(`desague_${idParcela}`, {}))
      .then((op) => canalDesague(idParcela, op))
      .then((d) => vigente && setExcesos(d.proximos_excesos))
      .catch(() => vigente && setExcesos([]))
    return () => {
      vigente = false
    }
  }, [idParcela])
  return excesos
}
