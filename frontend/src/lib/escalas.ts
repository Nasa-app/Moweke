// Escalas de color de los mapas del predio. Un color significa lo mismo en cualquier predio cuando la escala es fija.
// Las escalas son nombres de token de tokens.css: colorEnEscala necesita el hex (coloresDeTokens) y la leyenda usa degradado().
export const COLORES_NDVI = ['--escala-ndvi-1', '--escala-ndvi-2', '--escala-ndvi-3', '--escala-ndvi-4']
export const DOMINIO_NDVI: [number, number] = [0.1, 0.9]

function mezclar(desde: string, hasta: string, t: number): string {
  const canal = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)
  return `rgb(${[0, 1, 2].map((i) => Math.round(canal(desde, i) + (canal(hasta, i) - canal(desde, i)) * t)).join(', ')})`
}

export function colorEnEscala(colores: string[], [minimo, maximo]: [number, number], valor: number): string {
  const posicion = Math.min(1, Math.max(0, (valor - minimo) / (maximo - minimo))) * (colores.length - 1)
  const tramo = Math.min(colores.length - 2, Math.floor(posicion))
  return mezclar(colores[tramo], colores[tramo + 1], posicion - tramo)
}

// Valor de un token de tokens.css. Leaflet dibuja en SVG con atributos, que no entienden var(--token).
export const colorDeToken = (token: string) => getComputedStyle(document.documentElement).getPropertyValue(token).trim()
export const coloresDeTokens = (tokens: string[]) => tokens.map(colorDeToken)
export const degradado = (tokens: string[]) => `linear-gradient(to right, ${tokens.map((t) => `var(${t})`).join(', ')})`
// [r, g, b] de un token, para pintar píxeles en un canvas.
export function rgbDeToken(token: string): [number, number, number] {
  const hex = colorDeToken(token)
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]
}
