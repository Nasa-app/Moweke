import { describe, expect, it } from 'vitest'
import { renderToString } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { I18nProvider } from '../i18n'
import { Cuadro } from './Cuadro'
import { DeDondeSale } from './DeDondeSale'
import { PuntosAnios } from './grafico/PuntosAnios'
import { ConteoDibujos } from './grafico/ConteoDibujos'
import { IconoGota, IconoVaca } from './icons'

const pintar = (nodo: React.ReactNode) =>
  renderToString(<MemoryRouter><I18nProvider>{nodo}</I18nProvider></MemoryRouter>)

describe('piezas comunes', () => {
  it('Cuadro tocable lleva flecha y la marca la reemplaza', () => {
    const conFlecha = pintar(<Cuadro icono={<IconoGota />} esquina="Hoy" titulo="Regar" destino="/riego" variante="boton" />)
    expect(conFlecha).toContain('href="/riego"')
    expect(conFlecha).toContain('ps-cuadro-flecha')
    const hecho = pintar(<Cuadro titulo="Regar" onTocar={() => {}} marca={<span>✓</span>} />)
    expect(hecho).not.toContain('ps-cuadro-flecha')
    expect(hecho).toContain('✓')
  })

  it('DeDondeSale parte cerrado', () => {
    const html = pintar(<DeDondeSale>ERA5</DeDondeSale>)
    expect(html).toContain('¿De dónde sale?')
    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain('ERA5')
  })

  it('PuntosAnios cuenta los años buenos', () => {
    const html = pintar(<PuntosAnios anios={[{ anio: 2020, bueno: true }, { anio: 2021, bueno: false }, { anio: 2022, bueno: true }]} />)
    expect(html).toContain('2 de 3 años fueron buenos')
    expect(html.match(/class="bueno"/g)?.length).toBe(2 + 1)
  })

  it('ConteoDibujos pinta un dibujo por unidad', () => {
    const html = pintar(<ConteoDibujos cifras={[{ cifra: '7', texto: 'aguanta' }]} filas={[{ texto: 'Tienes', total: 8, llenos: 7, Icono: IconoVaca, color: 'var(--verde)' }]} />)
    expect(html.match(/<svg/g)?.length).toBe(8)
  })
})
