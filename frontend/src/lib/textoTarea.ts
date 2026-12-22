import type { Tarea } from './tareas'
import { diaSemanaLargo, diasEntre, fechaCorta, nombreEfecto, nombreClave, nombreEspecie, numero } from './formato'
import { tr } from '../i18n/dictionary'

// Peligros con una acción escrita (tareas_hacer_<peligro>); los demás dicen "Revisa el cultivo".
const CON_ACCION = new Set(['helada', 'calor', 'sequia', 'anegamiento', 'tizon'])

export interface TextoTarea {
  titulo: string
  detalle: string
  boton: string        // en la tarea principal
  corto: string        // en una fila
  a: string            // dónde se explica
  cifra: { valor: string; rotulo: string; fraccion?: number; tono: 'agua' | 'cuidado' | 'riesgo' } | null
}

// "hoy", "hasta mañana", "hasta el 25 dic" si ya empezó; "mañana", "el jueves 24" si no.
export function cuandoEs(desde: string, hasta: string, hoy: string): string {
  if (desde > hoy) return diasEntre(hoy, desde) === 1 ? tr('cuando_manana') : tr('cuando_el', { dia: diaSemanaLargo(desde), fecha: Number(desde.slice(8)) })
  if (hasta <= hoy) return tr('cuando_hoy')
  return diasEntre(hoy, hasta) === 1 ? tr('cuando_hasta_manana') : tr('cuando_hasta', { fecha: fechaCorta(hasta) })
}

export const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function textoTarea(x: Tarea, hoy: string): TextoTarea {
  const cuando = cuandoEs(x.desde, x.hasta, hoy)
  switch (x.tipo) {
    case 'riego': {
      const plazo = x.urgente ? tr('tareas_hoy') : tr('tareas_antes_del', { fecha: fechaCorta(x.hasta) })
      return {
        titulo: tr('tareas_riego_titulo', { especie: nombreEspecie(x.especie).toLowerCase() }),
        detalle: x.mm !== null ? tr('tareas_riego_detalle', { plazo, mm: numero(x.mm) }) : plazo,
        boton: tr('riego_ya_regue'), corto: tr('tareas_corto_riego'), a: '/cultivo#riego',
        cifra: { valor: `${numero(x.aguaPct)}%`, rotulo: tr('tareas_cifra_agua'), fraccion: x.aguaPct / 100, tono: 'agua' },
      }
    }
    case 'dano': {
      const especie = nombreEspecie(x.especie).toLowerCase()
      const fungicida = x.anotacion?.labor === 'fungicida'
      const riego = x.anotacion?.labor === 'riego'
      return {
        titulo: CON_ACCION.has(x.peligro) ? tr(`tareas_hacer_${x.peligro}`, { especie }) : tr('tareas_hacer_otro', { especie, peligro: nombreClave(x.peligro).toLowerCase() }),
        detalle: `${mayuscula(cuando)}. ${tr('tareas_si_no', { efecto: nombreEfecto(x.efecto).toLowerCase() })}`,
        boton: fungicida ? tr('tareas_aplique_fungicida') : riego ? tr('riego_ya_regue')
          : x.peligro === 'helada' ? tr('tareas_boton_helada') : x.peligro === 'anegamiento' ? tr('tareas_boton_desague') : tr('tareas_corto'),
        corto: fungicida ? tr('tareas_corto_fungicida') : riego ? tr('tareas_corto_riego') : tr('tareas_corto'),
        a: '/alertas',
        // 'atraso' trae días, no una parte de la cosecha.
        cifra: x.efecto === 'atraso' ? null : { valor: `${numero(x.valor * 100)}%`, rotulo: tr('tareas_cifra_perdida'), fraccion: x.valor, tono: 'riesgo' },
      }
    }
    case 'desague':
      return {
        titulo: tr('tareas_desague_titulo'),
        detalle: tr('tareas_desague_detalle', { cuando: mayuscula(cuando), mm: numero(x.mm) }),
        boton: tr('tareas_boton_desague'), corto: tr('tareas_corto'), a: '/terreno/agua',
        cifra: { valor: `${numero(x.mm)} mm`, rotulo: tr('tareas_cifra_sobran'), tono: 'agua' },
      }
    case 'ganado':
      return {
        titulo: tr(`tareas_ganado_${x.alerta}`, { nombre: x.nombre ?? tr('ganado_lote_sin_nombre', { especie: tr(`ganado_especie_${x.especie}`).toLowerCase() }) }),
        detalle: `${tr(`tareas_por_${x.alerta}`)} ${cuando}`,
        boton: tr('tareas_boton_ganado'), corto: tr('tareas_corto'), a: `/ganado?lote=${x.idLote}#como`,
        cifra: x.alerta === 'calor' || x.valor === null ? null : { valor: `${numero(x.valor)}%`, rotulo: tr('tareas_cifra_mas'), fraccion: x.valor / 100, tono: 'cuidado' },
      }
  }
}
