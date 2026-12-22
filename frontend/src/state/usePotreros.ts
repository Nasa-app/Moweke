import { useCallback, useEffect, useState } from 'react'
import { listarPotreros, mensajeDeError, verParcela, type ParcelaDetalle, type Potrero } from '../lib/api'
import { tr } from '../i18n/dictionary'

// Los potreros del predio con su nombre y su borde, que los enmarca en el mapa. `potreros` es null hasta que llegan.
export function usePotreros(idParcela: number | null) {
  const [datos, setDatos] = useState<{ potreros: Potrero[]; fuente: string } | null>(null)
  const [parcela, setParcela] = useState<ParcelaDetalle | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const recargar = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    const fallo = (err: unknown) => {
      if (vigente) setError(mensajeDeError(err, tr('potreros_error')))
    }
    verParcela(idParcela).then((p) => vigente && setParcela(p)).catch(fallo)
    listarPotreros(idParcela)
      .then((r) => {
        if (!vigente) return
        setDatos(r)
        setError(null)
      })
      .catch(fallo)
    return () => {
      vigente = false
    }
  }, [idParcela, version])

  return { potreros: datos?.potreros ?? null, fuente: datos?.fuente ?? '', nombre: parcela?.nombre ?? null, perimetro: parcela?.perimetro ?? null, error, recargar }
}
