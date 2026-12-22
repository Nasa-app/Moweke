// Las tareas del día en Hoy: lo que ya calcula la app (riego, daños del pronóstico, desagüe, alertas del ganado)
// convertido en "qué hacer y cuándo". Este archivo solo arma y ordena la lista, sin textos: TareasDelDia los pone.
import type { AlertaGanado, EventoDano, LoteEvaluado, Riego, SeveridadGanado, TipoLabor } from './api'
import { ORDEN_SEVERIDAD } from './ganado'

// Hasta dónde se mira hacia adelante. Más lejos que esto es planificación, no tarea del día.
export const DIAS_DANO = 7
export const DIAS_DESAGUE = 3
export const DIAS_GANADO = 3
export const DIAS_RIEGO_PROXIMO = 7

// Qué se anota en el registro del cultivo al tocar "Hecho". Lo demás queda marcado solo en el teléfono.
export type Anotacion = { tipo: 'labor'; labor: TipoLabor } | null

interface Base {
  clave: string
  desde: string          // primer día en que aplica (hoy, si ya empezó)
  hasta: string
  urgente: boolean       // empieza hoy o ya empezó
  anotacion: Anotacion
}
interface DelCultivo {
  idCultivo: number
  especie: string
}
export type Tarea =
  | (Base & DelCultivo & { tipo: 'riego'; mm: number | null; aguaPct: number; regoHoy: boolean })
  | (Base & DelCultivo & { tipo: 'dano'; peligro: string; efecto: string; valor: number; fase: string })
  | (Base & { tipo: 'desague'; mm: number; horas: number | null })
  | (Base & { tipo: 'ganado'; idLote: number; nombre: string | null; especie: string; alerta: AlertaGanado['tipo']; severidad: SeveridadGanado; valor: number | null })

export interface CultivoDelDia {
  id: number
  especie: string
  riego: Riego | null
  eventos: EventoDano[]
}

export interface Entradas {
  hoy: string
  idParcela: number | null
  cultivos: CultivoDelDia[]
  excesos: { fecha: string; exceso_mm: number; horas: number | null }[]
  lotes: LoteEvaluado[]
}

function sumarDias(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

// Con qué se responde a cada daño del pronóstico. La sequía se riega y el tizón se trata con fungicida: las dos labores
// cambian el cálculo, así que "Hecho" las anota. Helada, calor y anegamiento no tienen labor que anotar.
const ANOTACION_DANO: Record<string, Anotacion> = {
  sequia: { tipo: 'labor', labor: 'riego' },
  tizon: { tipo: 'labor', labor: 'fungicida' },
}

export const claveRiego = (idCultivo: number, hoy: string) => `riego-${idCultivo}-${hoy}`

export function armarTareas(e: Entradas): Tarea[] {
  const { hoy } = e
  const tareas: Tarea[] = []

  for (const c of e.cultivos) {
    const delCultivo = { idCultivo: c.id, especie: c.especie }

    // Riego: el balance de agua del cultivo. "Ya regué" va al registro y el cálculo parte de ahí.
    const r = c.riego
    let hayRiego = false
    if (r && r.disponible && 'agua_pct' in r) {
      const pronto = r.estado === 'proximos_dias' && r.dias_para_riego !== null && r.dias_para_riego <= DIAS_RIEGO_PROXIMO
      if (r.estado === 'regar_ya' || pronto) {
        hayRiego = true
        const limite = r.estado === 'regar_ya' ? hoy : (r.fecha_limite ?? hoy)
        tareas.push({
          ...delCultivo, tipo: 'riego', clave: claveRiego(c.id, hoy), desde: limite, hasta: limite, urgente: r.estado === 'regar_ya',
          anotacion: { tipo: 'labor', labor: 'riego' }, mm: r.lamina_mm, aguaPct: r.agua_pct, regoHoy: r.ultimo_riego === hoy,
        })
      }
    }

    // Daños que anuncia el pronóstico en la próxima semana, uno por peligro (el más próximo).
    const tope = sumarDias(hoy, DIAS_DANO)
    const vistos = new Set<string>()
    const proximos = c.eventos
      .filter((ev) => ev.horizonte === 'pronostico' && ev.ultimo_dia >= hoy && ev.primer_dia <= tope)
      .sort((a, b) => a.primer_dia.localeCompare(b.primer_dia))
    for (const ev of proximos) {
      if (vistos.has(ev.peligro)) continue
      vistos.add(ev.peligro)
      if (ev.peligro === 'sequia' && hayRiego) continue   // ya está la tarea de regar
      const desde = ev.primer_dia < hoy ? hoy : ev.primer_dia
      tareas.push({
        ...delCultivo, tipo: 'dano', clave: `dano-${c.id}-${ev.peligro}-${ev.primer_dia}`, desde, hasta: ev.ultimo_dia,
        urgente: desde === hoy, anotacion: ANOTACION_DANO[ev.peligro] ?? null, peligro: ev.peligro, efecto: ev.efecto, valor: ev.valor, fase: ev.fase,
      })
    }
  }

  // Lluvia que sobra en los próximos días: abrir las salidas al canal de desagüe.
  if (e.idParcela !== null) {
    const tope = sumarDias(hoy, DIAS_DESAGUE)
    const exceso = e.excesos.filter((x) => x.fecha >= hoy && x.fecha <= tope).sort((a, b) => a.fecha.localeCompare(b.fecha))[0]
    if (exceso) {
      tareas.push({
        tipo: 'desague', clave: `desague-${e.idParcela}-${exceso.fecha}`, desde: exceso.fecha, hasta: exceso.fecha,
        urgente: exceso.fecha === hoy, anotacion: null, mm: exceso.exceso_mm, horas: exceso.horas,
      })
    }
  }

  // Alertas del ganado que piden hacer algo en los próximos días: una por lote y tipo, la más próxima.
  const topeGanado = sumarDias(hoy, DIAS_GANADO)
  for (const lote of e.lotes) {
    const vistos = new Set<string>()
    const alertas = (lote.alertas ?? [])
      .filter((a) => a.severidad !== 'info' && a.ultimo_dia >= hoy && a.primer_dia <= topeGanado)
      .sort((a, b) => a.primer_dia.localeCompare(b.primer_dia) || ORDEN_SEVERIDAD[b.severidad] - ORDEN_SEVERIDAD[a.severidad])
    for (const a of alertas) {
      if (vistos.has(a.tipo)) continue
      vistos.add(a.tipo)
      const desde = a.primer_dia < hoy ? hoy : a.primer_dia
      tareas.push({
        tipo: 'ganado', clave: `ganado-${lote.id}-${a.tipo}-${a.primer_dia}`, desde, hasta: a.ultimo_dia, urgente: desde === hoy,
        anotacion: null, idLote: lote.id, nombre: lote.nombre ?? null, especie: lote.especie, alerta: a.tipo, severidad: a.severidad, valor: a.valor,
      })
    }
  }

  // Primero lo de hoy, después por fecha; el mismo día, el ganado con alerta más fuerte primero.
  const peso = (t: Tarea) => (t.tipo === 'ganado' ? -ORDEN_SEVERIDAD[t.severidad] : 0)
  return tareas.sort((a, b) => Number(b.urgente) - Number(a.urgente) || a.desde.localeCompare(b.desde) || peso(a) - peso(b))
}

// Lo marcado como hecho en este teléfono: clave de la tarea -> día en que se marcó. Lo de más de 30 días se olvida.
export type Hechas = Record<string, string>

export function podarHechas(hechas: Hechas, hoy: string): Hechas {
  const limite = sumarDias(hoy, -30)
  return Object.fromEntries(Object.entries(hechas).filter(([, dia]) => dia >= limite))
}

export function estaHecha(t: Tarea, hechas: Hechas): boolean {
  return t.clave in hechas || (t.tipo === 'riego' && t.regoHoy)
}
