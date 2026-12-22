// El historial del predio: lo que se anotó, lo que cambió en el verdor de cada potrero y los avisos de la vigilancia, en
// una sola lista. Aquí se arma y se escribe; la pantalla solo la muestra.
import type { LoteEvaluado, Potrero, Suceso } from './api'
import { fechaCorta, nombreClave, nombreEspecie } from './formato'
import { nombreDelLugar, nombreLote, nombrePotrero, tendencia } from './potreros'
import type { Hechas, Tarea } from './tareas'
import { aCien, pasadasDeLaSerie } from './verdor'
import { tr } from '../i18n/dictionary'

export interface Entrada {
  clave: string
  fecha: string            // AAAA-MM-DD, o solo el año si se contó de memoria
  titulo: string
  detalle: string
  grupo: string | null     // de qué cultivo o potrero es; null si es de todo el predio
  origen?: string | null   // el otro potrero de un traslado
  tono: 'hecho' | 'aviso'
  labor?: { idCultivo: number; tipo: string }   // para deshacer lo anotado hoy
  marca?: string                                // clave de una tarea marcada solo en este teléfono
}

export interface Contada {
  anio: number
  especie: string          // como la guarda el alta: "Papa"
}

const primeraPalabra = (texto: string) => texto.toLowerCase().split(/[ _]/)[0]

// Las siembras de una especie en distintos años son un mismo grupo: "Papa" muestra todas sus temporadas.
export const grupoDeEspecie = (especie: string) => primeraPalabra(especie)
export const grupoDePotrero = (p: Pick<Potrero, 'id' | 'cultivo'>) => (p.cultivo ? grupoDeEspecie(p.cultivo.especie) : `potrero-${p.id}`)
const grupoDeLote = (idLote: number, potreros: Potrero[]) => {
  const p = potreros.find((x) => x.lote?.id === idLote)
  return p ? grupoDePotrero(p) : null
}

export function grupoDeTarea(x: Tarea, potreros: Potrero[]): string | null {
  if ('idCultivo' in x) return grupoDeEspecie(x.especie)
  return x.tipo === 'ganado' ? grupoDeLote(x.idLote, potreros) : null
}

// "20 nov"; con el año si no es el actual.
export const fechaConAnio = (fecha: string, hoy: string) =>
  fecha.length === 4 ? fecha : fecha.slice(0, 4) === hoy.slice(0, 4) ? fechaCorta(fecha) : `${fechaCorta(fecha)} ${fecha.slice(0, 4)}`

export interface Fuentes {
  hoy: string
  sucesos: Suceso[]
  potreros: Potrero[]
  hechas: Hechas
  lotes: LoteEvaluado[]
  contadas: Contada[]
}

// Los animales que entran a un potrero, desde dónde, o que salen de él sin llegar a otro.
function deTraslado(s: Suceso, potreros: Potrero[], hoy: string): Entrada[] {
  const lugar = potreros.find((p) => p.id === s.id_potrero)
  if (!lugar) return []
  const origen = potreros.find((p) => p.id === s.id_origen)
  const nombre = s.especie ? nombreLote({ nombre: s.que, especie: s.especie }) : tr('historial_animales')
  const cuando = fechaConAnio(s.fecha, hoy)
  return [{
    clave: `${s.tipo}-${s.id}`, fecha: s.fecha, titulo: tr(`historial_${s.tipo}`, { nombre, potrero: nombreDelLugar(lugar, potreros) }),
    detalle: origen ? tr('historial_desde', { fecha: cuando, potrero: nombreDelLugar(origen, potreros) }) : cuando,
    grupo: grupoDePotrero(lugar), origen: origen ? grupoDePotrero(origen) : null, tono: 'hecho',
  }]
}

function deSuceso(s: Suceso, hoy: string): Entrada {
  const cuando = fechaConAnio(s.fecha, hoy)
  const base = { clave: `${s.tipo}-${s.id}`, fecha: s.fecha }
  if (s.tipo === 'aviso') {
    return { ...base, titulo: tr(`infra_vig_tipo_${s.que}`), detalle: `${cuando}, ${tr(`infra_vig_zona_${s.zona}`)}`, grupo: null, tono: 'aviso' }
  }
  const especie = nombreEspecie(s.especie!).toLowerCase()
  const suyo = { ...base, grupo: grupoDeEspecie(s.especie!), tono: 'hecho' as const }
  if (s.tipo === 'siembra') return { ...suyo, titulo: tr('historial_siembra', { especie }), detalle: s.que ? `${cuando}, ${s.que}` : cuando }
  if (s.tipo === 'etapa') return { ...suyo, titulo: tr(`historial_etapa_${s.que}`, { especie }), detalle: tr('historial_lo_viste', { fecha: cuando }) }
  return { ...suyo, titulo: tr(`historial_labor_${s.que}`, { especie }), detalle: cuando, labor: { idCultivo: s.id_cultivo!, tipo: s.que! } }
}

// Cuánto cambió el verdor de un potrero entre las fotos que muestra su ficha. Los cambios chicos no se cuentan.
function deVerdor(p: Potrero, potreros: Potrero[], hoy: string): Entrada[] {
  const serie = pasadasDeLaSerie(p.pasadas)
  return serie.slice(1).flatMap((actual, i) => {
    const valor = aCien(actual.media)
    const hacia = tendencia(valor - aCien(serie[i].media))
    if (hacia !== 'sube' && hacia !== 'baja') return []
    return [{
      clave: `verdor-${p.id}-${actual.fecha}`, fecha: actual.fecha, titulo: tr(`historial_verdor_${hacia}`, { nombre: nombrePotrero(p, potreros), n: valor }),
      detalle: tr('historial_satelite', { fecha: fechaConAnio(actual.fecha, hoy) }), grupo: grupoDePotrero(p), tono: 'hecho' as const,
    }]
  })
}

// Lo que se marcó "Listo" y no va al registro del cultivo. Solo está en este teléfono, y por 30 días.
const MARCA = /^(ganado|dano|desague)-(\d+)-(?:([a-z_]+)-)?\d{4}-\d{2}-\d{2}$/
const SE_ANOTA = new Set(['sequia', 'tizon'])

function deMarca(clave: string, dia: string, f: Fuentes): Entrada[] {
  const partes = MARCA.exec(clave)
  if (!partes) return []
  const [, tipo, id, motivo] = partes
  const base = { clave: `marca-${clave}`, fecha: dia, tono: 'hecho' as const, marca: clave }
  const cuando = fechaConAnio(dia, f.hoy)
  if (tipo === 'desague') return [{ ...base, titulo: tr('historial_desague'), detalle: cuando, grupo: null }]
  if (tipo === 'ganado') {
    const lote = f.lotes.find((l) => l.id === Number(id))
    if (!lote) return []
    return [{ ...base, titulo: tr('historial_ganado', { nombre: nombreLote({ nombre: lote.nombre ?? null, especie: lote.especie }) }), detalle: `${cuando}, ${tr(`tareas_por_${motivo}`).toLowerCase()}`, grupo: grupoDeLote(lote.id, f.potreros) }]
  }
  const especie = f.sucesos.find((s) => s.id_cultivo === Number(id))?.especie
  if (!especie || SE_ANOTA.has(motivo)) return []
  return [{ ...base, titulo: tr('historial_dano', { especie: nombreEspecie(especie).toLowerCase() }), detalle: `${cuando}, ${nombreClave(motivo).toLowerCase()}`, grupo: grupoDeEspecie(especie) }]
}

// Lo que se contó de memoria al entrar, si no hay una siembra anotada de ese año.
function sinRepetir(f: Fuentes): Contada[] {
  return f.contadas.filter((c) => !f.sucesos.some((s) => s.tipo === 'siembra' && Number(s.fecha.slice(0, 4)) === c.anio && grupoDeEspecie(s.especie!) === grupoDeEspecie(c.especie)))
}

export function armarHistorial(f: Fuentes): Entrada[] {
  const entradas = [
    ...f.sucesos.flatMap((s) => (s.tipo === 'entrada' || s.tipo === 'salida' ? deTraslado(s, f.potreros, f.hoy) : [deSuceso(s, f.hoy)])),
    ...f.potreros.flatMap((p) => deVerdor(p, f.potreros, f.hoy)),
    ...Object.entries(f.hechas).flatMap(([clave, dia]) => deMarca(clave, dia, f)),
    ...sinRepetir(f).map((c): Entrada => ({
      clave: `contada-${c.anio}`, fecha: String(c.anio), titulo: tr('historial_siembra', { especie: tr(`onb_antes_${c.especie.toLowerCase()}`).toLowerCase() }),
      detalle: `${c.anio}, ${tr('historial_lo_contaste').toLowerCase()}`, grupo: grupoDeEspecie(c.especie), tono: 'hecho',
    })),
  ]
  // El orden del servidor manda dentro del mismo día; un año suelto va al final de su año.
  return entradas.sort((a, b) => b.fecha.localeCompare(a.fecha))
}

// La misma especie en dos o más de los últimos tres años: conviene alternar.
export function especieRepetida(f: Fuentes): { especie: string; anios: number } | null {
  const desde = Number(f.hoy.slice(0, 4)) - 2
  const anios = new Map<string, { especie: string; anios: Set<number> }>()
  const siembras = [
    ...f.sucesos.filter((s) => s.tipo === 'siembra').map((s) => ({ especie: s.especie!, anio: Number(s.fecha.slice(0, 4)) })),
    ...sinRepetir(f).map((c) => ({ especie: c.especie.toLowerCase(), anio: c.anio })),
  ]
  for (const s of siembras.filter((x) => x.anio >= desde)) {
    const grupo = grupoDeEspecie(s.especie)
    const previo = anios.get(grupo) ?? { especie: s.especie, anios: new Set<number>() }
    anios.set(grupo, { ...previo, anios: previo.anios.add(s.anio) })
  }
  const r = [...anios.values()].find((x) => x.anios.size >= 2)
  return r ? { especie: nombreEspecie(r.especie), anios: r.anios.size } : null
}
