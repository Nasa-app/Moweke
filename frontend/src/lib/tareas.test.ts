import { describe, expect, it } from 'vitest'
import type { EventoDano, LoteEvaluado, Riego } from './api'
import { armarTareas, estaHecha, podarHechas, type CultivoDelDia, type Entradas } from './tareas'

const HOY = '2026-12-19'
const base: Entradas = { hoy: HOY, idParcela: 1, cultivos: [], excesos: [], lotes: [] }
const cultivo = (datos: Partial<CultivoDelDia>): CultivoDelDia[] => [{ id: 7, especie: 'papa', riego: null, eventos: [], ...datos }]
const riego = (estado: string, extra: object = {}) =>
  ({ disponible: true, agua_pct: 30, estado, dias_para_riego: null, fecha_limite: null, lamina_mm: 12, ultimo_riego: null, ...extra }) as unknown as Riego
const evento = (peligro: string, primer_dia: string, ultimo_dia = primer_dia, horizonte = 'pronostico') =>
  ({ peligro, primer_dia, ultimo_dia, horizonte, efecto: 'dano', fase: 'floracion' }) as unknown as EventoDano

describe('armarTareas', () => {
  it('sin datos no hay tareas', () => {
    expect(armarTareas(base)).toEqual([])
  })

  it('regar ya es urgente y se anota como labor de riego', () => {
    const [t] = armarTareas({ ...base, cultivos: cultivo({ riego: riego('regar_ya') }) })
    expect(t).toMatchObject({ tipo: 'riego', urgente: true, hasta: HOY, anotacion: { tipo: 'labor', labor: 'riego' } })
  })

  it('riego a más de una semana no es tarea del día', () => {
    expect(armarTareas({ ...base, cultivos: cultivo({ riego: riego('proximos_dias', { dias_para_riego: 9 }) }) })).toEqual([])
  })

  it('riego dentro de la semana: va por su fecha límite, después de lo que toca antes', () => {
    const tareas = armarTareas({
      ...base,
      cultivos: cultivo({ riego: riego('proximos_dias', { dias_para_riego: 6, fecha_limite: '2026-12-25' }) }),
      excesos: [{ fecha: '2026-12-20', exceso_mm: 8, horas: 3 }],
    })
    expect(tareas.map((t) => `${t.tipo}:${t.desde}`)).toEqual(['desague:2026-12-20', 'riego:2026-12-25'])
  })

  it('junta las tareas de todos los cultivos del predio', () => {
    const tareas = armarTareas({ ...base, cultivos: [...cultivo({ riego: riego('regar_ya') }), ...cultivo({ id: 8, especie: 'haba', riego: riego('regar_ya') })] })
    expect(tareas.map((t) => t.tipo === 'riego' && t.especie)).toEqual(['papa', 'haba'])
  })

  it('un daño por peligro, solo del pronóstico y dentro de 7 días; la sequía se omite si ya hay riego', () => {
    const tareas = armarTareas({
      ...base,
      cultivos: cultivo({ riego: riego('regar_ya'), eventos: [
        evento('helada', '2026-12-21'), evento('helada', '2026-12-23'), evento('sequia', HOY),
        evento('calor', '2026-12-30'), evento('tizon', '2026-12-20', '2026-12-20', 'historico'),
      ] }),
    })
    expect(tareas.map((t) => t.tipo === 'dano' ? `${t.peligro}:${t.desde}` : t.tipo)).toEqual(['riego', 'helada:2026-12-21'])
  })

  it('un daño que ya empezó parte hoy y es urgente', () => {
    const [t] = armarTareas({ ...base, cultivos: cultivo({ eventos: [evento('calor', '2026-12-17', '2026-12-20')] }) })
    expect(t).toMatchObject({ desde: HOY, urgente: true, anotacion: null })
  })

  it('desagüe: el exceso más próximo dentro de 3 días', () => {
    const tareas = armarTareas({ ...base, excesos: [
      { fecha: '2026-12-21', exceso_mm: 20, horas: null }, { fecha: '2026-12-20', exceso_mm: 8, horas: 3 },
      { fecha: '2026-12-25', exceso_mm: 50, horas: null },
    ] })
    expect(tareas).toHaveLength(1)
    expect(tareas[0]).toMatchObject({ tipo: 'desague', desde: '2026-12-20', mm: 8 })
  })

  it('ganado: ignora info, una por lote y tipo, la más fuerte primero el mismo día', () => {
    const lote = (id: number, alertas: object[]) => ({ id, nombre: null, especie: 'bovino', alertas }) as unknown as LoteEvaluado
    const a = (tipo: string, severidad: string, dia = HOY) => ({ tipo, severidad, primer_dia: dia, ultimo_dia: dia })
    const tareas = armarTareas({ ...base, lotes: [
      lote(1, [a('calor', 'atencion'), a('calor', 'alta', '2026-12-20'), a('frio', 'info')]),
      lote(2, [a('calor', 'alta')]),
    ] })
    expect(tareas.map((t) => t.tipo === 'ganado' ? `${t.idLote}:${t.severidad}` : t.tipo)).toEqual(['2:alta', '1:atencion'])
  })
})

describe('hechas', () => {
  it('olvida lo de más de 30 días', () => {
    expect(podarHechas({ a: '2026-11-01', b: '2026-12-01' }, HOY)).toEqual({ b: '2026-12-01' })
  })

  it('el riego anotado hoy cuenta como hecho aunque no se haya marcado aquí', () => {
    const [t] = armarTareas({ ...base, cultivos: cultivo({ riego: riego('regar_ya', { ultimo_riego: HOY }) }) })
    expect(estaHecha(t, {})).toBe(true)
    expect(estaHecha(t, { otra: HOY })).toBe(true)
  })
})
