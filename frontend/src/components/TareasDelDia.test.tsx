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
  it('la primera tarea va grande con su cifra y su acción; las demás en cuadros', () => {
    const html = renderToString(
      <MemoryRouter><I18nProvider>
        <TareasDelDia hoy={hoy} idParcela={1} idCultivo={1} especie="papa" riego={riego} eventos={eventos} lotes={[]} onCambio={() => {}} />
      </I18nProvider></MemoryRouter>,
    )
    expect(html).toContain('ps-tarea-principal')
    expect(html).toContain('12 mm')
    expect(html).toContain('Ya regué hoy')
    expect(html.match(/class="ps-cuadro /g)?.length).toBe(1)
  })
})
