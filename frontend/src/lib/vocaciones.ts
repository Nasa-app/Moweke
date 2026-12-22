import type { NivelVocacion, NotaVocacion } from './api'

const PASOS: NivelVocacion[] = ['dificil', 'regular', 'bueno', 'muy_bueno']

// De 1 (difícil) a 4 (muy bueno): el número del anillo.
export const pasoVocacion = (n: NivelVocacion) => PASOS.indexOf(n) + 1

// Los usos que comparten el mejor nivel del predio; null si no hay ninguna nota.
export function mejoresUsos(vocaciones: NotaVocacion[]): { nivel: NivelVocacion; usos: NotaVocacion['vocacion'][] } | null {
  if (!vocaciones.length) return null
  const nivel = PASOS[Math.max(...vocaciones.map((n) => pasoVocacion(n.nivel))) - 1]
  return { nivel, usos: vocaciones.filter((n) => n.nivel === nivel).map((n) => n.vocacion) }
}
