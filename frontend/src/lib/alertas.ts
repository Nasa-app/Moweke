import type { AlertaClima, EventoDano, Horizonte } from './api'

export type MomentoEvento = 'en_curso' | Horizonte

// El servidor marca 'observado' cuando el daño ya se cumple con el clima medido, aunque siga pasando. Mientras no
// llega su último día, está en curso y no "ya ocurrió".
export function momentoEvento(evento: Pick<EventoDano, 'horizonte' | 'ultimo_dia'>, hoy: string): MomentoEvento {
  return evento.horizonte === 'observado' && evento.ultimo_dia >= hoy ? 'en_curso' : evento.horizonte
}

// Los peligros vigentes que se cuentan en Hoy, uno por tipo: daños del cultivo en curso o en el pronóstico y cambios
// fuertes de clima del predio. Fuera quedan lo que ya terminó y lo que solo se estima con el año anterior.
export function peligrosVigentes(eventos: EventoDano[], alertasClima: AlertaClima[], hoy: string): string[] {
  const delCultivo = eventos
    .filter((e) => e.ultimo_dia >= hoy && ['en_curso', 'pronostico'].includes(momentoEvento(e, hoy)))
    .map((e) => e.peligro)
  const delClima = alertasClima.filter((a) => a.ultimo_dia >= hoy).map((a) => a.tipo)
  return [...new Set([...delCultivo, ...delClima])]
}
