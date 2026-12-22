import { useState } from 'react'
import { anularLabor, anularRiego, declararLabor, declararRiego, mensajeDeError } from '../lib/api'
import { podarHechas, type Anotacion, type Hechas } from '../lib/tareas'
import { guardar, leer } from './storage'
import { tr } from '../i18n/dictionary'

const CLAVE_HECHAS = 'tareas_hechas'

export interface Marcable {
  clave: string
  anotacion: Anotacion
  idCultivo?: number
}

// Marcar una tarea como hecha, igual en Hoy, Cultivos y Animales. Riego y fungicida se anotan en el registro del cultivo
// (cambian el cálculo); lo demás queda marcado en este teléfono. El riego no se guarda aquí: manda el registro, para que
// quitarlo en Cultivos también lo quite de Hoy. `recien` solo cubre el rato en que llega el cálculo nuevo.
export function useHechas(hoy: string, onCambio: () => void) {
  const [hechas, setHechas] = useState<Hechas>(() => leer<Hechas>(CLAVE_HECHAS, {}))
  const [recien, setRecien] = useState<Hechas>({})
  const [enviando, setEnviando] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  function marcar(previas: Hechas, clave: string, hecha: boolean): Hechas {
    const { [clave]: _anterior, ...resto } = previas
    return hecha ? { ...resto, [clave]: hoy } : resto
  }

  async function cambiar({ clave, anotacion, idCultivo }: Marcable, hecha: boolean) {
    setError(null)
    const seAnota = anotacion !== null && idCultivo !== undefined
    if (seAnota) {
      setEnviando(clave)
      try {
        if (anotacion.labor === 'riego') await (hecha ? declararRiego(idCultivo, hoy) : anularRiego(idCultivo, hoy))
        else await (hecha ? declararLabor(idCultivo, anotacion.labor, hoy) : anularLabor(idCultivo, anotacion.labor, hoy))
      } catch (err) {
        setError(mensajeDeError(err, tr('tareas_error_anotar')))
        return
      } finally {
        setEnviando(null)
      }
      onCambio()
    }
    if (clave.startsWith('riego-')) {
      setRecien(marcar(recien, clave, hecha))
      return
    }
    // Se lee de nuevo antes de guardar: otra pantalla pudo marcar algo.
    const nuevas = marcar(podarHechas(leer<Hechas>(CLAVE_HECHAS, {}), hoy), clave, hecha)
    setHechas(nuevas)
    guardar(CLAVE_HECHAS, nuevas)
  }

  return { hechas: { ...hechas, ...recien }, cambiar, enviando, error }
}
