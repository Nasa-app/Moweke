import { useCallback, useEffect, useState } from 'react'
import { leerAguaSubterranea, leerPlanInfra, leerVigilancia, leerVocaciones, type NotaVocacion } from '../lib/api'
import { armarEtapas, mejorVocacion, type DatosEtapas, type Etapa, type ObraEtapa } from '../lib/etapas'
import { guardar, leer } from './storage'

type Planes = DatosEtapas['planes']
const entero = (n: number) => Math.round(n).toLocaleString('es-CL')

// Lee la vocación y los planes ya calculados del predio, y lo que la persona marcó como hecho (queda en este teléfono).
// Mientras no llega una respuesta, esa obra cuenta como "sin plan".
export function usePlanEtapas(idParcela: number | null): { etapas: Etapa[]; mejor: NotaVocacion | null; cambiarHecha: (o: ObraEtapa) => void; hechas: ObraEtapa[] } {
  const clave = `obras_hechas_${idParcela ?? 0}`
  // Todo queda guardado por predio: al cambiar de predio no se mezclan los datos del anterior.
  const [marcas, setMarcas] = useState<Record<string, ObraEtapa[]>>({})
  const hechas = marcas[clave] ?? leer<ObraEtapa[]>(clave, [])
  const [vocPor, setVocPor] = useState<{ id: number | null; v: NotaVocacion[] | null }>({ id: null, v: null })
  const [planesPor, setPlanesPor] = useState<{ id: number | null; p: Planes }>({ id: null, p: {} })
  const vocaciones = vocPor.id === idParcela ? vocPor.v : null
  const planes = planesPor.id === idParcela ? planesPor.p : {}

  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    const poner = (o: keyof Planes, v: string | null) =>
      vigente && setPlanesPor((a) => ({ id: idParcela, p: { ...(a.id === idParcela ? a.p : {}), [o]: v } }))
    leerVocaciones(idParcela).then((r) => vigente && setVocPor({ id: idParcela, v: r.vocaciones })).catch(() => {})
    leerPlanInfra(idParcela, 'hidrica')
      .then((p) => {
        const est = p?.resultado.combinaciones?.[0]?.estanque
        poner('hidrica', p ? (est ? `${entero(est.volumen_util_m3)} m³` : '') : null)
      })
      .catch(() => {})
    leerPlanInfra(idParcela, 'materiales').then((p) => poner('materiales', p ? '' : null)).catch(() => {})
    leerPlanInfra(idParcela, 'caminos')
      .then((p) => poner('caminos', p ? (p.resultado.longitud_total_m ? `${entero(p.resultado.longitud_total_m)} m` : '') : null))
      .catch(() => {})
    leerPlanInfra(idParcela, 'arboles')
      .then((p) => {
        const m = p?.resultado.cortinas_nuevas?.metros_totales
        poner('arboles', p ? (m ? `${entero(m)} m` : '') : null)
      })
      .catch(() => {})
    leerPlanInfra(idParcela, 'energia')
      .then((p) => {
        const kw = p?.resultado.fotovoltaica?.kwp_total
        poner('energia', p ? (kw ? `${kw.toLocaleString('es-CL', { maximumFractionDigits: 1 })} kW` : '') : null)
      })
      .catch(() => {})
    leerAguaSubterranea(idParcela).then((p) => poner('subterranea', p ? '' : null)).catch(() => {})
    leerVigilancia(idParcela).then((v) => poner('vigilancia', v.ultima_completa ? '' : null)).catch(() => {})
    return () => {
      vigente = false
    }
  }, [idParcela])

  const cambiarHecha = useCallback(
    (o: ObraEtapa) => {
      const nuevas = hechas.includes(o) ? hechas.filter((x) => x !== o) : [...hechas, o]
      guardar(clave, nuevas)
      setMarcas((m) => ({ ...m, [clave]: nuevas }))
    },
    [clave, hechas],
  )

  const etapas = armarEtapas({ vocaciones, planes, hechas })
  const mejor = mejorVocacion(vocaciones)
  return { etapas, mejor, cambiarHecha, hechas }
}
