import { describe, expect, it } from 'vitest'
import { renderToString } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { I18nProvider } from '../i18n'
import { TareasDelDia } from './TareasDelDia'

const hoy = '2026-12-19'
const riego = { disponible: true, estado: 'regar_ya', agua_pct: 30, umbral_pct: 50, ks_hoy: 0.8, capacidad_zona_raices_mm: 60, lamina_mm: 12, fecha_limite: hoy, dias_para_riego: 0, dias_revisados: 30, ultimo_riego: null, suelo_medido: false } as never
const eventos = [
  { fase: 'floracion', peligro: 'helada', efecto: 'total', valor: 1, primer_dia: '2026-12-20', ultimo_dia: '2026-12-20', dias: 1, horizonte: 'pronostico' },
] as never

describe('TareasDelDia', () => {
  it('la primera tarea va grande con su cifra y su botón; las demás en filas con el suyo', () => {
    const html = renderToString(
      <MemoryRouter><I18nProvider>
        <TareasDelDia hoy={hoy} idParcela={1} cultivos={[{ id: 1, especie: 'papa', riego, eventos }]} lotes={[]} onCambio={() => {}} onCultivo={() => {}} />
      </I18nProvider></MemoryRouter>,
    )
    expect(html).toContain('Riega tu papa')
    expect(html).toContain('30%')
    expect(html).toContain('Ya regué')
    expect(html.match(/class="ps-btn"/g)?.length).toBe(1)
    expect(html.match(/class="ps-fila"/g)?.length).toBe(1)
    expect(html).toContain('Protege tu papa de la helada')
  })
})
