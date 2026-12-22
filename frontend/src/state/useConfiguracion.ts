import { useEffect, useState } from 'react'
import { ganadoHoy, leerConfigAgua, listarCultivos, listarPotreros, verParcela, type Cultivo, type Lote, type ParcelaDetalle } from '../lib/api'
import { faltaConfigurar, type Pendiente } from '../lib/configuracion'
import { PREGUNTAS_SUELO } from '../lib/suelo'

export interface Configuracion {
  parcela: ParcelaDetalle
  cultivos: Cultivo[]
  lotes: Lote[]
  potreros: number
  aguaLista: boolean
  sueloRespondidas: number
  falta: Pendiente[]
}

// Lo que ya se configuró del predio y lo que falta. Llega completo o no llega: con una parte no se afirma que algo falta.
export function useConfiguracion(idParcela: number | null): { datos: Configuracion | null; error: boolean; recargar: () => void } {
  const [estado, setEstado] = useState<{ id: number; datos: Configuracion | null } | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    Promise.all([verParcela(idParcela), listarCultivos(idParcela), ganadoHoy(idParcela), listarPotreros(idParcela), leerConfigAgua(idParcela)])
      .then(([parcela, { cultivos }, { lotes }, { potreros }, agua]) => {
        if (!vigente) return
        const hay = {
          aguaLista: cultivos.some((c) => Object.keys(agua.riego?.[String(c.id)] ?? {}).length > 0),
          sueloRespondidas: PREGUNTAS_SUELO.filter((p) => parcela.suelo[p.campo] !== null).length,
          potreros: potreros.length,
        }
        setEstado({ id: idParcela, datos: { parcela, cultivos, lotes, ...hay, falta: faltaConfigurar({ cultivos: cultivos.length, lotes: lotes.length, ...hay }) } })
      })
      .catch(() => vigente && setEstado({ id: idParcela, datos: null }))
    return () => {
      vigente = false
    }
  }, [idParcela, version])

  const actual = estado && estado.id === idParcela ? estado : null
  return { datos: actual?.datos ?? null, error: actual !== null && actual.datos === null, recargar: () => setVersion((v) => v + 1) }
}
