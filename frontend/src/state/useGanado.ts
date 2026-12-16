import { useCallback, useEffect, useState } from 'react'
import { ganadoHoy, mensajeDeError, type GanadoHoy } from '../lib/api'
import { tr } from '../i18n/dictionary'

// Los lotes del predio con lo que el clima les pide hoy. Se pide al abrir y cada vez que se llama `recargar`.
export function useGanado(idParcela: number | null) {
  const [datos, setDatos] = useState<GanadoHoy | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const recargar = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    ganadoHoy(idParcela)
      .then((d) => {
        if (!vigente) return
        setDatos(d)
        setError(null)
      })
      .catch((err) => {
        if (vigente) setError(mensajeDeError(err, tr('ganado_error_leer')))
      })
    return () => {
      vigente = false
    }
  }, [idParcela, version])

  // Al volver la conexión se pide de nuevo: si se estaba mostrando lo guardado, se cambia por lo vigente sin que la persona
  // tenga que tocar "Reintentar".
  useEffect(() => {
    window.addEventListener('online', recargar)
    return () => window.removeEventListener('online', recargar)
  }, [recargar])

  // Lo que llegó de otro predio no se muestra mientras llega el de este.
  return { datos: datos && datos.id_parcela === idParcela ? datos : null, error, recargar }
}
