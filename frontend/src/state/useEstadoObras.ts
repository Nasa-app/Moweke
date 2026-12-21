import { useEffect, useState } from 'react'
import { leerAguaSubterranea, leerPlanInfra, leerVigilancia, type SubmoduloInfra } from '../lib/api'

export type EstadoObra = 'hecho' | 'pendiente' | 'requiere'
export type Obra = SubmoduloInfra | 'subterranea' | 'vigilancia'

// Qué obras ya tienen un plan calculado en el servidor. Materiales depende del estanque: sin él, "Primero el estanque".
// Mientras no llega la respuesta, el estado es null y no se muestra nada.
export function useEstadoObras(idParcela: number | null): (o: Obra) => EstadoObra | null {
  const [hechos, setHechos] = useState<{ idParcela: number | null; datos: Partial<Record<Obra, boolean>> }>({ idParcela: null, datos: {} })

  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    const poner = (o: Obra, v: boolean) =>
      vigente && setHechos((h) => ({ idParcela, datos: { ...(h.idParcela === idParcela ? h.datos : {}), [o]: v } }))
    for (const s of ['hidrica', 'energia', 'materiales', 'caminos', 'arboles', 'potreros'] as const) {
      leerPlanInfra(idParcela, s).then((p) => poner(s, p !== null)).catch(() => {})
    }
    leerAguaSubterranea(idParcela).then((p) => poner('subterranea', p !== null)).catch(() => {})
    leerVigilancia(idParcela).then((v) => poner('vigilancia', v.ultima_completa !== null)).catch(() => {})
    return () => {
      vigente = false
    }
  }, [idParcela])

  const datos = hechos.idParcela === idParcela ? hechos.datos : {}
  return (o) => {
    if (datos[o] === undefined) return null
    if (datos[o]) return 'hecho'
    return o === 'materiales' && datos.hidrica === false ? 'requiere' : 'pendiente'
  }
}
