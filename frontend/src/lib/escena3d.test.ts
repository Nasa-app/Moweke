import { describe, expect, it } from 'vitest'
import {
  abrigo, aguaLocal, aLatLon, aLocal, cajaGrilla, flechasViento, rayo, alturaSuelo, colorSol, diaDelAnio, grosorAgua, solEn, fechaDelDia, haciaElSol, horaTexto, mascaraPredio, offsetUtc, porcentaje, posicionSolar,
  rumboEnPalabras, salidaYPuesta, sector16, sombra, type Arboles, type Relieve,
} from './escena3d'

// Grilla plana de 40 x 40 celdas de 5 m, con una hilera de árboles de 10 m de este a oeste en la fila 20.
function plano(nx = 11, ny = 11, paso = 20): Relieve {
  return { nx, ny, x0: 0, y0: 0, paso_m: paso, base_msnm: 0, alturas: new Array(nx * ny).fill(0) }
}
function hilera(alto = 10, fila = 20, n = 40): Arboles {
  const alturas = new Array(n * n).fill(0)
  for (let i = 0; i < n; i++) alturas[fila * n + i] = alto
  return { nx: n, ny: n, x0: 0, y0: 0, celda_m: 5, alturas }
}

describe('sol', () => {
  it('coincide con services/infra_arboles.posicion_solar', () => {
    const casos: [number, number, number, number, number, number, number, number][] = [
      [-42.5, -73.8, 1, 15, 14, -3, 2.5, 68.7],
      [-42.5, -73.8, 6, 21, 12, -4, 14.1, 22.8],
      [-33.45, -70.66, 12, 21, 13.5, -3, 13.6, 79.7],
    ]
    for (const [lat, lon, mes, dia, hora, off, az, el] of casos) {
      const s = posicionSolar(lat, lon, mes, dia, hora, off)
      expect(s.azimut).toBeCloseTo(az, 0)
      expect(s.elevacion).toBeCloseTo(el, 0)
    }
  })

  it('días largos en verano y cortos en invierno en Chiloé', () => {
    const verano = salidaYPuesta(-42.5, -73.8, 12, 21, -3)
    const invierno = salidaYPuesta(-42.5, -73.8, 6, 21, -4)
    expect(verano.puesta! - verano.salida!).toBeGreaterThan(15)
    expect(invierno.puesta! - invierno.salida!).toBeLessThan(9.5)
    expect(verano.salida!).toBeGreaterThan(5.5)
    expect(verano.puesta!).toBeGreaterThan(21)
  })

  it('el vector hacia el sol', () => {
    const [e, u, n] = haciaElSol(90, 0)
    expect(e).toBeCloseTo(1)
    expect(u).toBeCloseTo(0)
    expect(n).toBeCloseTo(0)
    expect(haciaElSol(0, 90)[1]).toBeCloseTo(1)
  })

  it('hora de Chile según la fecha', () => {
    expect(offsetUtc(2026, 1, 15)).toBe(-3)
    expect(offsetUtc(2026, 6, 21)).toBe(-4)
  })
})

describe('fechas y textos', () => {
  it('día del año ida y vuelta', () => {
    expect(diaDelAnio(1, 1)).toBe(1)
    expect(diaDelAnio(12, 21)).toBe(355)
    expect(fechaDelDia(172)).toEqual({ mes: 6, dia: 21 })
  })
  it('rumbos y horas', () => {
    expect(rumboEnPalabras(315)).toBe('noroeste')
    expect(rumboEnPalabras(350)).toBe('norte')
    expect(rumboEnPalabras(200)).toBe('sur')
    expect(sector16(202)).toBe('SSO')
    expect(horaTexto(14.25)).toBe('14:15')
    expect(horaTexto(6.999)).toBe('7:00')
  })
})

describe('terreno', () => {
  it('altura del suelo interpolada', () => {
    const r = plano(2, 2, 10)
    r.alturas = [0, 10, 0, 10]
    expect(alturaSuelo(r, 5, 5)).toBeCloseTo(5)
    expect(alturaSuelo(r, 100, 5)).toBeCloseTo(10)
  })

  it('máscara del predio', () => {
    const m = mascaraPredio(hilera(0), [[0, 0], [100, 0], [100, 200], [0, 200], [0, 0]])
    expect(porcentaje(m, new Uint8Array(m.length).fill(1))).toBe(50)
  })
})

describe('abrigo', () => {
  it('a sotavento de la hilera: fuerte hasta 10 alturas y algo hasta 15', () => {
    // Viento del norte: la zona protegida queda al sur de la hilera (filas menores).
    const a = abrigo(hilera(10), 0)
    const col = 20
    expect(a[15 * 40 + col]).toBe(2) // 25 m al sur
    expect(a[2 * 40 + col]).toBe(2) // 90 m: 9 alturas
    expect(a[25 * 40 + col]).toBe(0) // al norte, de donde viene el viento
  })

  it('de 10 a 15 alturas: algo de abrigo', () => {
    const a = abrigo(hilera(4, 35), 0)
    expect(a[(35 - 8) * 40 + 20]).toBe(2) // 40 m: 10 alturas
    expect(a[(35 - 9) * 40 + 20]).toBe(1) // 45 m: 11,25 alturas
    expect(a[(35 - 11) * 40 + 20]).toBe(1) // 55 m: 13,75 alturas
    expect(a[(35 - 13) * 40 + 20]).toBe(0) // 65 m: más de 15 alturas
  })

  it('sin árboles no hay abrigo', () => {
    expect(abrigo(hilera(0), 0).every((v) => v === 0)).toBe(true)
  })
})

describe('sombra', () => {
  it('la hilera hace sombra hacia el lado contrario al sol, del largo que da la elevación', () => {
    // Sol al norte a 45°: la sombra de 10 m de alto cae 10 m (2 celdas) al sur.
    const s = sombra(plano(), hilera(10), 0, 45)
    expect(s[20 * 40 + 10]).toBe(1) // bajo la copa
    expect(s[19 * 40 + 10]).toBe(1)
    expect(s[18 * 40 + 10]).toBe(1)
    expect(s[16 * 40 + 10]).toBe(0)
    expect(s[22 * 40 + 10]).toBe(0) // al norte, del lado del sol
  })

  it('un cerro también hace sombra', () => {
    const r = plano()
    for (let i = 0; i < 11; i++) r.alturas[8 * 11 + i] = 60 // loma al norte (y = 160 m)
    const s = sombra(r, hilera(0), 0, 30)
    expect(s[25 * 40 + 10]).toBe(1) // 125 m: justo al sur de la loma
    expect(s[2 * 40 + 10]).toBe(0) // lejos de la loma
  })

  it('de noche todo es sombra', () => {
    expect(sombra(plano(), hilera(0), 0, -5).every((v) => v === 1)).toBe(true)
  })
})

describe('mapa de energía', () => {
  const energia = {
    disponible: true,
    sol: { nx: 2, ny: 2, x0: 0, y0: 0, celda_m: 10, pct: [50, 90, 100, 70], pct_medio_predio: 78 },
    paneles: { disponible: false, kwp_origen: 'por_defecto' as const },
    molinos: { disponible: false },
  }
  it('lee el % de sol por posición, filas desde el sur', () => {
    expect(solEn(energia, 5, 5)).toBe(50)
    expect(solEn(energia, 15, 5)).toBe(90)
    expect(solEn(energia, 5, 15)).toBe(100)
    expect(solEn(energia, 25, 5)).toBeNull()
  })
  it('colores de morado a amarillo', () => {
    expect(colorSol(40)).toEqual([75, 63, 114])
    expect(colorSol(100)).toEqual([247, 208, 70])
    const medio = colorSol(92.5)
    expect(medio[0]).toBeGreaterThan(201)
    expect(medio[0]).toBeLessThan(247)
  })
})

describe('sistema hídrico', () => {
  const origen = { lon: -73.8, lat: -42.5 }
  it('lon/lat a metros locales como services/escena_3d.a_local', () => {
    const [x, y] = aLocal(-73.79, -42.49, origen)
    expect(x).toBeCloseTo(0.01 * 111_320 * Math.cos((-42.5 * Math.PI) / 180), 3)
    expect(y).toBeCloseTo(0.01 * 110_540, 3)
  })
  it('pasa líneas y puntos a la escena', () => {
    const a = aguaLocal({
      disponible: true, confiable: false, motivo: 'muy_plano', desnivel_m: 1.5,
      alto: { punto: [-73.8, -42.5], altitud_m: 20 }, bajo: { punto: [-73.8, -42.501], altitud_m: 18.5 },
      lineas: [{ desde: [-73.8, -42.5], hasta: [-73.8, -42.5003], celdas: 4 }],
    }, origen)!
    expect(a.confiable).toBe(false)
    expect(a.alto).toEqual({ x: 0, y: 0, altitud_m: 20 })
    expect(a.bajo!.y).toBeCloseTo(-110.54, 1)
    expect(a.lineas[0].hasta[1]).toBeCloseTo(-33.16, 1)
    expect(aguaLocal({ disponible: false }, origen)).toBeNull()
    expect(aguaLocal(null, origen)).toBeNull()
  })
  it('las líneas que juntan más agua son más gruesas, con tope', () => {
    expect(grosorAgua(3, 3)).toBeCloseTo(1.2)
    expect(grosorAgua(30, 3)).toBeGreaterThan(grosorAgua(6, 3))
    expect(grosorAgua(100000, 3)).toBe(6)
  })
})

describe('mapa plano', () => {
  const o = { lon: -73.72, lat: -42.44 }
  it('aLatLon deshace aLocal', () => {
    const [x, y] = aLocal(-73.71, -42.45, o)
    const [la, lo] = aLatLon(x, y, o)
    expect(la).toBeCloseTo(-42.45, 8)
    expect(lo).toBeCloseTo(-73.71, 8)
  })
  it('cajaGrilla va de sur-oeste a nor-este', () => {
    const c = cajaGrilla({ nx: 10, ny: 5, x0: -50, y0: -25, celda_m: 10 }, o)
    expect(c.sur).toBeLessThan(o.lat)
    expect(c.norte).toBeGreaterThan(o.lat)
    expect(c.oeste).toBeLessThan(o.lon)
    expect(c.este).toBeGreaterThan(o.lon)
  })
  it('las flechas apuntan hacia donde va el viento', () => {
    const anillo: [number, number][] = [[-100, -100], [100, -100], [100, 100], [-100, 100], [-100, -100]]
    const f = flechasViento(anillo, 0, 5)
    expect(f.length).toBeGreaterThan(0)
    const [a, b] = f[0]
    expect(b[1]).toBeLessThan(a[1])
    expect(Math.abs(b[0] - a[0])).toBeLessThan(1e-6)
  })
  it('rayo hacia el este', () => {
    const [, p] = rayo([0, 0], 90, 10)
    expect(p[0]).toBeCloseTo(10)
    expect(p[1]).toBeCloseTo(0)
  })
})
