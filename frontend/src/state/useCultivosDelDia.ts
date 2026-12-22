import { useCallback, useEffect, useState } from 'react'
import { fenologiaCultivo, listarCultivos } from '../lib/api'
import type { CultivoDelDia } from '../lib/tareas'

// Todos los cultivos del predio con su riego y sus daños, para Hoy: la tarea de un cultivo no depende de cuál esté
// elegido en Cultivos. Uno sin seguimiento (especie sin calendario, clima sin llegar) va sin tareas.
export function useCultivosDelDia(idParcela: number | null) {
  const [datos, setDatos] = useState<{ idParcela: number; cultivos: CultivoDelDia[] } | null>(null)
  const [error, setError] = useState(false)
  const [version, setVersion] = useState(0)
  const recargar = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    listarCultivos(idParcela)
      .then(({ cultivos }) =>
        Promise.all(
          cultivos.map((c) =>
            fenologiaCultivo(c.id)
              .then((f) => ({ id: c.id, especie: c.especie, riego: f.riego, eventos: f.fases.flatMap((x) => x.eventos) }))
              .catch(() => ({ id: c.id, especie: c.especie, riego: null, eventos: [] })),
          ),
        ),
      )
      .then((cultivos) => {
        if (!vigente) return
        setDatos({ idParcela, cultivos })
        setError(false)
      })
      .catch(() => vigente && setError(true))
    return () => {
      vigente = false
    }
  }, [idParcela, version])

  return { cultivos: datos && datos.idParcela === idParcela ? datos.cultivos : null, error, recargar }
}
