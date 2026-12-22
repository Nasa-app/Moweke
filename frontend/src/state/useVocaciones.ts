import { useEffect, useState } from 'react'
import { ApiError, leerVocaciones, type VocacionesPredio } from '../lib/api'

const SEGUNDOS_ENTRE_CONSULTAS = 5

export interface EstadoVocaciones {
  datos: VocacionesPredio | null
  fallo: 'clima' | 'error' | null
}

// Para qué sirve el predio. Mientras no llega su clima el servidor responde 409: con `esperar` se vuelve a preguntar solo
// hasta que esté, salvo con la pantalla oculta. Devuelve null hasta la primera respuesta.
export function useVocaciones(idParcela: number | null, esperar = false): EstadoVocaciones | null {
  const [estado, setEstado] = useState<(EstadoVocaciones & { id: number }) | null>(null)

  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    let reloj: ReturnType<typeof setTimeout> | undefined
    const otraVez = () => {
      reloj = setTimeout(pedir, SEGUNDOS_ENTRE_CONSULTAS * 1000)
    }
    function pedir() {
      if (document.hidden) {
        otraVez()
        return
      }
      leerVocaciones(idParcela!)
        .then((datos) => vigente && setEstado({ id: idParcela!, datos, fallo: null }))
        .catch((err) => {
          if (!vigente) return
          const sinClima = err instanceof ApiError && err.status === 409
          setEstado({ id: idParcela!, datos: null, fallo: sinClima ? 'clima' : 'error' })
          if (sinClima && esperar) otraVez()
        })
    }
    pedir()
    return () => {
      vigente = false
      clearTimeout(reloj)
    }
  }, [idParcela, esperar])

  return estado && estado.id === idParcela ? estado : null
}
