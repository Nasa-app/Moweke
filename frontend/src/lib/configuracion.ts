// Qué falta configurar en el campo. Solo cuenta lo que sirve con lo que ya hay: los potreros, para saber cuál descansa, si
// hay animales; el agua y el suelo, para calcular el riego y qué sembrar, si hay cultivos. Va primero lo que más cambia las tareas del día.
export type Pendiente = 'agua' | 'potreros' | 'suelo'

export interface Configurado {
  cultivos: number
  lotes: number
  potreros: number
  aguaLista: boolean
  sueloRespondidas: number
}

export function faltaConfigurar(c: Configurado): Pendiente[] {
  const falta: Pendiente[] = []
  if (c.cultivos && !c.aguaLista) falta.push('agua')
  if (c.lotes && !c.potreros) falta.push('potreros')
  if (c.cultivos && !c.sueloRespondidas) falta.push('suelo')
  return falta
}
