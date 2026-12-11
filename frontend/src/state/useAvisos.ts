import { createContext, useContext } from 'react'
import type { TonoAviso } from '../components/Aviso'

type Avisar = (texto: string, tono?: Exclude<TonoAviso, 'error'>) => void

export const ContextoAvisos = createContext<Avisar | null>(null)

// Confirma algo que el usuario acaba de hacer con un aviso emergente (ver components/Avisos.tsx).
export function useAvisos(): Avisar {
  const avisar = useContext(ContextoAvisos)
  if (!avisar) throw new Error('useAvisos debe usarse dentro de AvisosProvider')
  return avisar
}
