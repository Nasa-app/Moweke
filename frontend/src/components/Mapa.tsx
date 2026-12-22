import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { CeldaMapa, Poligono, SistemaHidrico } from '../lib/api'
import type { Punto } from '../lib/geometria'
import { guardar, leer } from '../state/storage'
import { useI18n } from '../i18n'
import { tr } from '../i18n/dictionary'
import { colorDeToken } from '../lib/escalas'

type Base = 'satelite' | 'mapa'

// Satélite: Mapbox Satellite (Raster Tiles API), con uso comercial en su nivel gratis y pago por uso después.
// Pide la clave pública VITE_MAPBOX_TOKEN (pk...) al compilar; Mapbox exige su logo y la atribución con
// "Improve this map" a la vista. Sin clave cae a Esri World Imagery, que sirve solo para desarrollo y uso no
// comercial: no se publica sin la clave.
// Mapa: OpenStreetMap. Sus servidores son de mejor esfuerzo y no admiten precargar zonas
// ni uso sin conexión; la atribución tiene que verse siempre sobre el mapa.
// Cada tesela se pide por la zona que se mira: la ubicación aproximada del predio sale
// del dispositivo hacia ese servicio.
// La atribución del satélite se lee al crear la capa para seguir el idioma vigente.
const TOKEN_MAPBOX = import.meta.env.VITE_MAPBOX_TOKEN?.trim() || ''
if (!TOKEN_MAPBOX) console.warn('VITE_MAPBOX_TOKEN no está definida: el satélite usa Esri, válido solo para desarrollo.')

const enlace = (href: string, texto: string) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${texto}</a>`
const atribucionMapbox = () => [
  enlace('https://www.mapbox.com/about/maps/', '<img class="ps-mapa-logo" src="/mapbox-logo.svg" alt="Mapbox">'),
  enlace('https://www.mapbox.com/about/maps/', '© Mapbox'),
  enlace('https://www.maxar.com/', '© Maxar'),
  enlace('https://www.openstreetmap.org/copyright', '© OpenStreetMap'),
  `<strong>${enlace('https://apps.mapbox.com/feedback/', tr('mapa_mejorar_mapbox'))}</strong>`,
  tr('mapa_captura_variable'),
].join(' ')

const SATELITE: { url: string; opciones: () => L.TileLayerOptions } = TOKEN_MAPBOX
  ? {
      url: `https://api.mapbox.com/v4/mapbox.satellite/{z}/{x}/{y}@2x.jpg90?access_token=${encodeURIComponent(TOKEN_MAPBOX)}`,
      opciones: () => ({ attribution: atribucionMapbox(), maxNativeZoom: 19, maxZoom: 20 }),
    }
  : {
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      opciones: () => ({ attribution: tr('mapa_atribucion_satelite_esri'), maxNativeZoom: 18, maxZoom: 20 }),
    }

const BASES: Record<Base, { url: string; opciones: () => L.TileLayerOptions }> = {
  satelite: SATELITE,
  mapa: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    opciones: () => ({
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
      maxNativeZoom: 19,
      maxZoom: 20,
    }),
  },
}

// Sobre el satélite las líneas van blancas; sobre el mapa claro, oscuras.
// Los colores del trazado de agua viven en tokens.css; Leaflet los pide como texto, asi que se leen de ahi.
const color = colorDeToken
const colorLinea = (base: Base) => color(base === 'mapa' ? '--mapa-linea-claro' : '--blanco')

// La rueda pide el doble de recorrido por nivel de zoom que lo normal (60): con un trackpad, un solo gesto saltaba varios niveles.
function crearMapa(contenedor: HTMLElement, opciones: L.MapOptions = {}): L.Map {
  const mapa = L.map(contenedor, { zoomControl: true, wheelPxPerZoomLevel: 120, ...opciones })
  mapa.attributionControl.setPrefix(false)
  return mapa
}

type Gesto = 'rueda' | 'dedos'

const DURACION_AVISO_GESTO_MS = 1600
const esTactil = () => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
const esMac = () => /Mac|iPhone|iPad/.test(navigator.userAgent)

// Un mapa dentro de una página que se desplaza no debe quedarse con el gesto: con la rueda o el trackpad encima, la
// página se quedaba quieta y el mapa cambiaba de zoom a cada movimiento; con el dedo, no había cómo pasar de largo. Se
// acerca con Ctrl o ⌘ + rueda (o pellizcando en el trackpad) y, en pantallas táctiles, el mapa se mueve con dos dedos
// (`conDedos`: el mapa se crea sin arrastre de un dedo y el pellizco de Leaflet también lo desplaza). Cuando el gesto se
// descarta, avisa cuál es el correcto.
function useGestosCooperativos(mapa: RefObject<L.Map | null>, envoltura: RefObject<HTMLDivElement | null>, conDedos: boolean): Gesto | null {
  const [aviso, setAviso] = useState<Gesto | null>(null)
  useEffect(() => {
    const sobre = envoltura.current
    if (!sobre) return
    let temporizador: number | undefined
    const mostrar = (gesto: Gesto) => {
      setAviso(gesto)
      window.clearTimeout(temporizador)
      temporizador = window.setTimeout(() => setAviso(null), DURACION_AVISO_GESTO_MS)
    }
    const dentro = (evento: Event) => mapa.current?.getContainer().contains(evento.target as Node) ?? false
    // Captura en el contenedor de fuera: así corre antes que el manejador de Leaflet y, sin Ctrl/⌘, no lo deja ver la rueda.
    const alRueda = (evento: WheelEvent) => {
      if (evento.ctrlKey || evento.metaKey || !dentro(evento)) return
      evento.stopPropagation()
      mostrar('rueda')
    }
    const alMover = (evento: TouchEvent) => {
      if (evento.touches.length === 1 && dentro(evento)) mostrar('dedos')
    }
    sobre.addEventListener('wheel', alRueda, { capture: true, passive: true })
    if (conDedos) sobre.addEventListener('touchmove', alMover, { passive: true })
    return () => {
      sobre.removeEventListener('wheel', alRueda, { capture: true })
      sobre.removeEventListener('touchmove', alMover)
      window.clearTimeout(temporizador)
    }
  }, [mapa, envoltura, conDedos])
  return aviso
}

function AvisoGesto({ gesto }: { gesto: Gesto | null }) {
  const { t } = useI18n()
  if (!gesto) return null
  const texto = gesto === 'dedos' ? t('mapa_gesto_dedos') : t(esMac() ? 'mapa_gesto_rueda_cmd' : 'mapa_gesto_rueda_ctrl')
  return (
    <div
      aria-hidden="true"
      style={{ position: 'absolute', inset: 0, zIndex: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, textAlign: 'center', pointerEvents: 'none', background: 'rgba(30, 28, 24, 0.55)', color: 'var(--blanco)', fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-fuerte)', lineHeight: 1.25 }}
    >
      {texto}
    </div>
  )
}

function useBase(): [Base, (nueva: Base) => void] {
  const [base, setBase] = useState<Base>(() => (leer<string>('mapa_base', 'satelite') === 'mapa' ? 'mapa' : 'satelite'))
  return [
    base,
    (nueva) => {
      setBase(nueva)
      guardar('mapa_base', nueva)
    },
  ]
}

// Pone la capa de fondo elegida y la cambia cuando cambia `base`. Va después del efecto
// que crea el mapa.
function useCapaBase(mapa: RefObject<L.Map | null>, base: Base) {
  const { idioma } = useI18n()
  const capa = useRef<L.TileLayer | null>(null)
  useEffect(() => {
    if (!mapa.current) return
    capa.current?.remove()
    capa.current = L.tileLayer(BASES[base].url, BASES[base].opciones()).addTo(mapa.current)
    capa.current.bringToBack()
  }, [mapa, base, idioma])
}

function SelectorBase({ base, onCambio }: { base: Base; onCambio: (nueva: Base) => void }) {
  const { t } = useI18n()
  return (
    <div
      role="group"
      aria-label={t('mapa_tipo')}
      style={{ position: 'absolute', top: 10, right: 10, zIndex: 2, display: 'flex', gap: 4, padding: 4, borderRadius: 16, background: 'rgba(255,255,255,.94)', boxShadow: 'var(--sombra-1)' }}
    >
      {(['satelite', 'mapa'] as const).map((opcion) => (
        <button
          key={opcion}
          type="button"
          aria-pressed={base === opcion}
          onClick={() => onCambio(opcion)}
          style={{ minHeight: 44, padding: '0 14px', borderRadius: 12, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-fuerte)', background: base === opcion ? 'var(--menta)' : 'transparent', color: base === opcion ? 'var(--verde)' : 'var(--carbon)' }}
        >
          {opcion === 'mapa' ? t('mapa_opcion_mapa') : t('mapa_opcion_satelite')}
        </button>
      ))}
    </div>
  )
}

// En los mapas de Mi campo, un solo botón cambia el fondo.
function BotonFondo({ base, onCambio }: { base: Base; onCambio: (nueva: Base) => void }) {
  const { t } = useI18n()
  const otra = t(base === 'mapa' ? 'mapa_opcion_satelite' : 'mapa_opcion_mapa')
  return (
    <button type="button" className="ps-mapa-tipo" aria-label={t('mapa_ver_como', { tipo: otra })} onClick={() => onCambio(base === 'mapa' ? 'satelite' : 'mapa')}>
      {otra}
    </button>
  )
}

// Mapa para dibujar el perímetro: cada toque agrega una esquina; las esquinas se pueden
// arrastrar para corregirlas.
// Desde este zoom se pueden marcar esquinas. Más lejos, un toque es para moverse o acercar el mapa (un doble
// toque para acercar contaría como dos esquinas), así que se ignora y se avisa.
export const ZOOM_MINIMO_PARA_MARCAR = 15

export function MapaDibujo({
  centro,
  zoom = 17,
  esquinas,
  onCambio,
  fondo,
}: {
  // El predio y los potreros que ya existen, cuando lo que se dibuja es un potrero: el mapa abre encuadrado en el predio.
  fondo?: { perimetro: Poligono; potreros: Poligono[] }
  centro: Punto
  zoom?: number
  esquinas: Punto[]
  onCambio: (esquinas: Punto[]) => void
}) {
  const contenedor = useRef<HTMLDivElement>(null)
  const envoltura = useRef<HTMLDivElement>(null)
  const mapa = useRef<L.Map | null>(null)
  const capa = useRef<L.LayerGroup | null>(null)
  const actuales = useRef(esquinas)
  const alCambiar = useRef(onCambio)
  const { t } = useI18n()
  const [base, cambiarBase] = useBase()
  const perimetroFondo = fondo?.perimetro
  const potrerosFondo = fondo?.potreros
  const [cerca, setCerca] = useState(zoom >= ZOOM_MINIMO_PARA_MARCAR)
  // Aquí el mapa es la tarea: se mueve con un dedo para llegar al predio; solo la rueda necesita Ctrl o ⌘.
  const gesto = useGestosCooperativos(mapa, envoltura, false)

  // Leaflet agrega sus propias clases a este elemento; si `className` cambiara, React las borraría todas.
  useEffect(() => {
    contenedor.current?.classList.toggle('ps-mapa-marcando', cerca)
  }, [cerca])

  useEffect(() => {
    alCambiar.current = onCambio
  }, [onCambio])

  useEffect(() => {
    if (!contenedor.current) return
    // Con el doble toque para acercar, cada toque marcaba una esquina y el gesto dejaba dos. Se acerca con los botones o pellizcando.
    const nuevo = crearMapa(contenedor.current, { doubleClickZoom: false })
    capa.current = L.layerGroup().addTo(nuevo)
    L.control.scale({ imperial: false, position: 'topleft' }).addTo(nuevo)
    nuevo.on('click', (evento: L.LeafletMouseEvent) => {
      if (nuevo.getZoom() < ZOOM_MINIMO_PARA_MARCAR) return
      alCambiar.current([...actuales.current, [evento.latlng.lat, evento.latlng.lng]])
    })
    nuevo.on('zoomend', () => setCerca(nuevo.getZoom() >= ZOOM_MINIMO_PARA_MARCAR))
    // Con ratón, un punto sigue al cursor y muestra dónde caería la próxima esquina. Con el dedo no hay cursor: no sale.
    const fantasma = L.circleMarker([0, 0], { radius: 8, color: color('--blanco'), weight: 3, fillColor: color('--verde'), fillOpacity: 0.6, interactive: false })
    nuevo.on('mousemove', (evento: L.LeafletMouseEvent) => {
      if (nuevo.getZoom() < ZOOM_MINIMO_PARA_MARCAR) {
        fantasma.remove()
        return
      }
      fantasma.setLatLng(evento.latlng)
      if (!nuevo.hasLayer(fantasma)) fantasma.addTo(nuevo)
    })
    nuevo.on('mouseout', () => fantasma.remove())
    mapa.current = nuevo
    return () => {
      nuevo.remove()
      mapa.current = null
      capa.current = null
    }
  }, [])

  useCapaBase(mapa, base)

  // Solo cuando el centro o el zoom piden otra cosa (la ubicación del teléfono, otra comuna): comparar por valor evita
  // que un arreglo nuevo con las mismas coordenadas devuelva el mapa al punto de partida tras cada esquina.
  const [latCentro, lonCentro] = centro
  useEffect(() => {
    if (!perimetroFondo) mapa.current?.setView([latCentro, lonCentro], zoom)
  }, [latCentro, lonCentro, zoom, perimetroFondo])

  useEffect(() => {
    if (!mapa.current || !perimetroFondo) return
    mapa.current.fitBounds(L.geoJSON(perimetroFondo as GeoJSON.Polygon).getBounds(), { padding: [16, 16] })
  }, [perimetroFondo])

  useEffect(() => {
    if (!mapa.current || !perimetroFondo) return
    const dibujo = L.layerGroup([
      L.geoJSON(perimetroFondo as GeoJSON.Polygon, { style: { color: colorLinea(base), weight: 3, dashArray: '6 8', fill: false }, interactive: false }),
      ...(potrerosFondo ?? []).map((p) => L.geoJSON(p as GeoJSON.Polygon, { style: { color: colorLinea(base), weight: 2, fillColor: color('--carbon'), fillOpacity: 0.4 }, interactive: false })),
    ]).addTo(mapa.current)
    return () => {
      dibujo.remove()
    }
  }, [perimetroFondo, potrerosFondo, base])

  useEffect(() => {
    actuales.current = esquinas
    const grupo = capa.current
    if (!grupo) return
    grupo.clearLayers()
    if (esquinas.length >= 2) {
      L.polygon(esquinas, { color: colorLinea(base), weight: 3, fillColor: colorLinea(base), fillOpacity: 0.2, interactive: false }).addTo(grupo)
    }
    esquinas.forEach((punto, indice) => {
      const marcador = L.marker(punto, {
        draggable: true,
        icon: L.divIcon({ className: 'ps-esquina', html: `<span>${indice + 1}</span>`, iconSize: [44, 44], iconAnchor: [22, 22] }),
      })
      marcador.on('dragend', () => {
        const { lat, lng } = marcador.getLatLng()
        alCambiar.current(actuales.current.map((otro, j) => (j === indice ? [lat, lng] : otro)))
      })
      marcador.addTo(grupo)
    })
  }, [esquinas, base])

  return (
    <div ref={envoltura} style={{ position: 'relative', isolation: 'isolate' }}>
      <div ref={contenedor} className="ps-mapa" role="application" aria-label={t(fondo ? 'mapa_aria_potrero' : 'mapa_aria_dibujo')} />
      <SelectorBase base={base} onCambio={cambiarBase} />
      <AvisoGesto gesto={gesto} />
      {cerca ? (
        <p
          role="status"
          style={{ position: 'absolute', left: 12, right: 12, bottom: 34, zIndex: 500, margin: '0 auto', width: 'fit-content', maxWidth: 'calc(100% - 24px)', padding: '8px 14px', borderRadius: 14, background: 'var(--verde)', color: 'var(--sobre-verde)', fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-fuerte)', textAlign: 'center', pointerEvents: 'none', boxShadow: 'var(--sombra-1)' }}
        >
          {t('mapa_listo_marcar')}
        </p>
      ) : (
        <p
          role="status"
          style={{ position: 'absolute', left: 12, right: 12, bottom: 34, zIndex: 500, margin: 0, padding: '10px 14px', borderRadius: 14, background: 'rgba(255,255,255,0.94)', color: 'var(--carbon)', fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-fuerte)', textAlign: 'center', pointerEvents: 'none', boxShadow: 'var(--sombra-1)' }}
        >
          {t('mapa_acerca')}
        </p>
      )}
    </div>
  )
}

// Arriba quedan libres los botones y abajo la atribución; el resto lo ocupa el predio.
const MARGENES = { arriba: 64, abajo: 44 }

// `conPanel`: el mapa es la base de la pantalla, sin botones de zoom (se pellizca) y con un solo botón para cambiar el fondo.
// Mapa del predio por celdas: el perímetro y, dentro, cada celda pintada según su valor.
export function MapaCeldas({
  perimetro,
  celdas,
  colorDe,
  elegida,
  onElegir,
  etiqueta,
  hidrico,
  margenes = MARGENES,
  conPanel,
}: {
  margenes?: { arriba: number; abajo: number }
  conPanel?: boolean
  etiqueta?: string
  hidrico?: SistemaHidrico | null
  perimetro: Poligono
  celdas: CeldaMapa[]
  colorDe: (valor: number) => string
  elegida: string | null
  onElegir: (celda: CeldaMapa) => void
}) {
  const contenedor = useRef<HTMLDivElement>(null)
  const envoltura = useRef<HTMLDivElement>(null)
  const mapa = useRef<L.Map | null>(null)
  const capa = useRef<L.LayerGroup | null>(null)
  const alElegir = useRef(onElegir)
  const { t } = useI18n()
  const [base, cambiarBase] = useBase()
  const [tactil] = useState(esTactil)
  const gesto = useGestosCooperativos(mapa, envoltura, tactil)

  useEffect(() => {
    alElegir.current = onElegir
  }, [onElegir])

  useEffect(() => {
    if (!contenedor.current) return
    const nuevo = crearMapa(contenedor.current, { dragging: !tactil, zoomSnap: 0.25 })
    capa.current = L.layerGroup().addTo(nuevo)
    mapa.current = nuevo
    return () => {
      nuevo.remove()
      mapa.current = null
      capa.current = null
    }
  }, [tactil])

  useCapaBase(mapa, base)

  useEffect(() => {
    const contorno = L.geoJSON(perimetro as GeoJSON.Polygon)
    mapa.current?.fitBounds(contorno.getBounds(), { paddingTopLeft: [16, margenes.arriba], paddingBottomRight: [16, margenes.abajo] })
  }, [perimetro, margenes])

  useEffect(() => {
    const grupo = capa.current
    if (!grupo) return
    grupo.clearLayers()
    L.geoJSON(celdas as unknown as GeoJSON.Feature[], {
      style: (entidad) => {
        const p = (entidad as unknown as CeldaMapa).properties
        const marcada = `${p.i},${p.j}` === elegida
        return p.valor === null
          ? { color: colorLinea(base), weight: marcada ? 3 : 1, fillColor: color('--carbon'), fillOpacity: 0.35, dashArray: '4 4' }
          : { color: colorLinea(base), weight: marcada ? 4 : 1, fillColor: colorDe(p.valor), fillOpacity: 0.78 }
      },
      onEachFeature: (entidad, figura) => {
        figura.on('click', () => alElegir.current(entidad as unknown as CeldaMapa))
      },
    }).addTo(grupo)
    L.geoJSON(perimetro as GeoJSON.Polygon, { style: { color: colorLinea(base), weight: 3, fill: false }, interactive: false }).addTo(grupo)
    if (hidrico?.disponible) {
      const tope = Math.max(1, ...(hidrico.lineas ?? []).map((l) => l.celdas))
      for (const l of hidrico.lineas ?? []) {
        L.polyline([[l.desde[1], l.desde[0]], [l.hasta[1], l.hasta[0]]], { color: color('--mapa-canal'), weight: 3 + 6 * Math.sqrt(l.celdas / tope), opacity: 0.95, lineCap: 'round', interactive: false }).addTo(grupo)
      }
      if (hidrico.alto) L.circleMarker([hidrico.alto.punto[1], hidrico.alto.punto[0]], { radius: 9, color: color('--blanco'), weight: 3, fillColor: color('--mapa-punto-alto'), fillOpacity: 1 }).bindTooltip(t('hidrico_alto_corto'), { permanent: true, direction: 'top' }).addTo(grupo)
      if (hidrico.bajo) L.circleMarker([hidrico.bajo.punto[1], hidrico.bajo.punto[0]], { radius: 9, color: color('--blanco'), weight: 3, fillColor: color('--mapa-canal'), fillOpacity: 1 }).bindTooltip(t('hidrico_bajo_corto'), { permanent: true, direction: 'top' }).addTo(grupo)
    }
  }, [celdas, colorDe, elegida, perimetro, base, hidrico, t])

  return (
    <div ref={envoltura} style={{ position: 'relative' }}>
      <div ref={contenedor} className="ps-mapa" role="application" aria-label={etiqueta ?? t('mapa_aria_celdas')} />
      {conPanel ? (
        <BotonFondo base={base} onCambio={cambiarBase} />
      ) : <SelectorBase base={base} onCambio={cambiarBase} />}
      <AvisoGesto gesto={gesto} />
    </div>
  )
}

export interface FiguraPotrero {
  id: number
  perimetro: Poligono
  punto: [lon: number, lat: number]
  color: string | null
  nombre: string
  cifra: string | null
}

// Bajo este ancho en pantalla el rótulo taparía el potrero entero: su nombre queda en la lista.
const ANCHO_MIN_ROTULO = 64

// Los potreros del predio, cada uno con el color de su verdor y su rótulo. Con `elegido`, los demás se apagan.
export function MapaPotreros({ perimetro, figuras, elegido = null, onElegir, margenes }: {
  perimetro: Poligono
  figuras: FiguraPotrero[]
  elegido?: number | null
  onElegir: (id: number) => void
  margenes: { arriba: number; abajo: number }
}) {
  const contenedor = useRef<HTMLDivElement>(null)
  const envoltura = useRef<HTMLDivElement>(null)
  const mapa = useRef<L.Map | null>(null)
  const alElegir = useRef(onElegir)
  const { t } = useI18n()
  const [base, cambiarBase] = useBase()
  const [tactil] = useState(esTactil)
  const gesto = useGestosCooperativos(mapa, envoltura, tactil)

  useEffect(() => {
    alElegir.current = onElegir
  }, [onElegir])

  useEffect(() => {
    if (!contenedor.current) return
    const nuevo = crearMapa(contenedor.current, { dragging: !tactil, zoomSnap: 0.25 })
    mapa.current = nuevo
    return () => {
      nuevo.remove()
      mapa.current = null
    }
  }, [tactil])

  useCapaBase(mapa, base)

  useEffect(() => {
    mapa.current?.fitBounds(L.geoJSON(perimetro as GeoJSON.Polygon).getBounds(), { paddingTopLeft: [16, margenes.arriba], paddingBottomRight: [16, margenes.abajo] })
  }, [perimetro, margenes])

  useEffect(() => {
    const m = mapa.current
    if (!m) return
    const grupo = L.layerGroup().addTo(m)
    const rotulos = L.layerGroup().addTo(m)
    L.geoJSON(perimetro as GeoJSON.Polygon, { style: { color: colorLinea(base), weight: 2, dashArray: '6 8', fill: false }, interactive: false }).addTo(grupo)
    const formas = figuras.map((f) => {
      const apagado = elegido !== null && f.id !== elegido
      const forma = L.geoJSON(f.perimetro as GeoJSON.Polygon, {
        style: { color: colorLinea(base), weight: f.id === elegido ? 5 : 3, fillColor: apagado || !f.color ? color('--carbon') : f.color, fillOpacity: apagado || !f.color ? 0.45 : 0.78 },
      })
      forma.on('click', () => alElegir.current(f.id))
      forma.addTo(grupo)
      return { f, forma, apagado }
    })
    const rotular = () => {
      rotulos.clearLayers()
      for (const { f, forma, apagado } of formas) {
        const caja = forma.getBounds()
        const ancho = m.latLngToContainerPoint(caja.getNorthEast()).x - m.latLngToContainerPoint(caja.getSouthWest()).x
        if (apagado || (ancho < ANCHO_MIN_ROTULO && f.id !== elegido)) continue
        // El nombre lo escribe la persona: va como texto, nunca como HTML.
        const rotulo = document.createElement('span')
        rotulo.append(f.nombre)
        if (f.cifra) rotulo.appendChild(document.createElement('b')).append(f.cifra)
        L.marker([f.punto[1], f.punto[0]], { icon: L.divIcon({ className: 'ps-rotulo-potrero', html: rotulo, iconSize: [0, 0] }), interactive: false, keyboard: false }).addTo(rotulos)
      }
    }
    rotular()
    m.on('zoomend', rotular)
    return () => {
      m.off('zoomend', rotular)
      grupo.remove()
      rotulos.remove()
    }
  }, [perimetro, figuras, elegido, base])

  return (
    <div ref={envoltura} style={{ position: 'relative' }}>
      <div ref={contenedor} className="ps-mapa" role="application" aria-label={t('mapa_aria_potreros')} />
      <BotonFondo base={base} onCambio={cambiarBase} />
      <AvisoGesto gesto={gesto} />
    </div>
  )
}

// Canal de desagüe: el predio, el canal por el borde bajo y su salida. Con `onMarcar`, tocar el mapa marca el punto bajo.
// Flechas de escurrimiento: una grilla de puntos dentro del predio, cada una apuntando hacia la bajada (este, norte).
function dentroDe(lon: number, lat: number, anillo: number[][]): boolean {
  let dentro = false
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i], [xj, yj] = anillo[j]
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) dentro = !dentro
  }
  return dentro
}

function flechas(perimetro: Poligono, bajada: number[]): L.LatLngTuple[][] {
  const anillo = perimetro.coordinates[0]
  const lons = anillo.map((c) => c[0]), lats = anillo.map((c) => c[1])
  const [x0, x1, y0, y1] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)]
  const kx = Math.cos((((y0 + y1) / 2) * Math.PI) / 180)
  const n = 5
  const paso = Math.max((x1 - x0) * kx, y1 - y0) / n
  const [bx, by] = bajada
  const largo = paso * 0.42
  const salida: L.LatLngTuple[][] = []
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const lon = x0 + ((i + 0.5) * (x1 - x0)) / n, lat = y0 + ((j + 0.5) * (y1 - y0)) / n
    if (!dentroDe(lon, lat, anillo)) continue
    const fin: L.LatLngTuple = [lat + by * largo / 2, lon + (bx * largo) / 2 / kx]
    const ini: L.LatLngTuple = [lat - by * largo / 2, lon - (bx * largo) / 2 / kx]
    const punta = (giro: number): L.LatLngTuple => {
      const c = Math.cos(giro), s = Math.sin(giro)
      const rx = -(bx * c - by * s), ry = -(bx * s + by * c)
      return [fin[0] + ry * largo * 0.35, fin[1] + (rx * largo * 0.35) / kx]
    }
    salida.push([ini, fin], [punta(0.5), fin, punta(-0.5)])
  }
  return salida
}

export function MapaCanal({ perimetro, trazado, salida, puntoBajo, bajada, onMarcar }: {
  perimetro: Poligono
  bajada?: number[]
  trazado?: number[][]
  salida?: number[]
  puntoBajo?: number[] | null
  onMarcar?: (lon: number, lat: number) => void
}) {
  const { t } = useI18n()
  const div = useRef<HTMLDivElement>(null)
  const envoltura = useRef<HTMLDivElement>(null)
  const mapa = useRef<L.Map | null>(null)
  const capas = useRef<L.LayerGroup | null>(null)
  const marcar = useRef(onMarcar)
  useEffect(() => { marcar.current = onMarcar }, [onMarcar])
  const [base, setBase] = useBase()
  const [tactil] = useState(esTactil)
  const gesto = useGestosCooperativos(mapa, envoltura, tactil)

  useEffect(() => {
    if (!div.current) return
    const m = crearMapa(div.current, { dragging: !tactil })
    m.on('click', (e: L.LeafletMouseEvent) => marcar.current?.(e.latlng.lng, e.latlng.lat))
    mapa.current = m
    capas.current = L.layerGroup().addTo(m)
    m.fitBounds(L.geoJSON(perimetro).getBounds(), { paddingTopLeft: [24, 56], paddingBottomRight: [24, 64] })
    return () => { m.remove(); mapa.current = null }
  }, [perimetro, tactil])
  useCapaBase(mapa, base)
  // Para quien no puede tocar el mapa: lo mueve con las flechas hasta la cruz y marca su centro con el boton.
  const marcarCentro = () => {
    const centro = mapa.current?.getCenter()
    if (centro) marcar.current?.(centro.lng, centro.lat)
  }

  useEffect(() => {
    const g = capas.current
    if (!g) return
    g.clearLayers()
    L.geoJSON(perimetro, { style: { color: colorLinea(base), weight: 2, fillOpacity: 0.08 } }).addTo(g)
    if (bajada && (bajada[0] || bajada[1])) for (const f of flechas(perimetro, bajada)) L.polyline(f, { color: color('--mapa-flecha'), weight: 3, opacity: 0.95, interactive: false }).addTo(g)
    if (trazado?.length) L.polyline(trazado.map(([lon, lat]) => [lat, lon] as L.LatLngTuple), { color: color('--mapa-canal'), weight: 7, opacity: 0.95 }).addTo(g)
    if (salida) L.circleMarker([salida[1], salida[0]], { radius: 9, color: color('--blanco'), weight: 3, fillColor: color('--mapa-canal'), fillOpacity: 1 }).bindTooltip(t('desague_salida'), { permanent: true, direction: 'top' }).addTo(g)
    if (puntoBajo) L.circleMarker([puntoBajo[1], puntoBajo[0]], { radius: 7, color: color('--blanco'), weight: 2, fillColor: color('--mapa-punto-bajo'), fillOpacity: 1 }).addTo(g)
  }, [perimetro, trazado, salida, puntoBajo, bajada, base, t])

  return (
    <>
      <div ref={envoltura} style={{ position: 'relative' }}>
        <div ref={div} className="ps-mapa" style={{ height: 240, borderRadius: 14, cursor: onMarcar ? 'crosshair' : undefined }} aria-label={t('desague_mapa')} role="application" />
        {onMarcar ? <div className="ps-mira" aria-hidden="true" /> : null}
        <SelectorBase base={base} onCambio={setBase} />
        <AvisoGesto gesto={gesto} />
      </div>
      {onMarcar ? <button type="button" className="ps-btn-secundario" onClick={marcarCentro} style={{ width: '100%' }}>{t('desague_marcar_centro')}</button> : null}
    </>
  )
}

// Capas de la vista "Sol, viento y sombras" sobre el mapa plano. Las arma la página (lib/escena3d.ts las pasa a lon/lat):
// una imagen (sombra, abrigo o sol del año), líneas (flechas de viento, rumbo del sol, agua), polígonos (paneles) y puntos
// con su rótulo (sol, molinos, alto y bajo).
export interface CapasMapaSol {
  imagen?: { url: string; sur: number; oeste: number; norte: number; este: number; opacidad?: number } | null
  lineas?: { puntos: [number, number][]; color: string; peso: number; punteada?: boolean; texto?: string }[]
  poligonos?: { puntos: [number, number][]; color: string; relleno: string; texto?: string; peso?: number; opacidad?: number }[]
  puntos?: { lat: number; lon: number; color: string; texto?: string; radio?: number; hueco?: boolean }[]
  // Áreas en GeoJSON (lon/lat), con huecos: zonas de vigilancia y contornos de cambios. Sin `relleno` van solo con borde.
  areas?: { geometria: GeoJSON.Polygon | GeoJSON.MultiPolygon; color: string; peso?: number; punteada?: boolean; relleno?: string; opacidad?: number }[]
}

// También es el mapa de las demás pantallas de infraestructura (caminería, árboles): `onTocar` deja marcar puntos, con la
// mira y un botón para quien no puede tocar el mapa; `brujula` muestra el norte.
export function MapaSolViento({ perimetro, capas, etiqueta, fondo, onTocar, textoMarcar, brujula = true, ajustarPuntos }: {
  perimetro: Poligono
  capas: CapasMapaSol
  etiqueta?: string
  onTocar?: (lon: number, lat: number) => void
  textoMarcar?: string
  brujula?: boolean
  // El encuadre incluye los puntos y las áreas además del predio (vigilancia: las zonas y los avisos están afuera).
  ajustarPuntos?: boolean
  // Imagen de fondo en lugar de las teselas (la vista previa fuera de la app no puede pedirlas).
  fondo?: { url: string; sur: number; oeste: number; norte: number; este: number; atribucion: string }
}) {
  const contenedor = useRef<HTMLDivElement>(null)
  const envoltura = useRef<HTMLDivElement>(null)
  const mapa = useRef<L.Map | null>(null)
  const grupo = useRef<L.LayerGroup | null>(null)
  const { t } = useI18n()
  const [base, cambiarBase] = useBase()
  const [tactil] = useState(esTactil)
  const gesto = useGestosCooperativos(mapa, envoltura, tactil)
  const tocar = useRef(onTocar)
  useEffect(() => { tocar.current = onTocar }, [onTocar])
  const marcarCentro = () => {
    const centro = mapa.current?.getCenter()
    if (centro) tocar.current?.(centro.lng, centro.lat)
  }

  useEffect(() => {
    if (!contenedor.current) return
    const nuevo = crearMapa(contenedor.current, { dragging: !tactil })
    nuevo.on('click', (e: L.LeafletMouseEvent) => tocar.current?.(e.latlng.lng, e.latlng.lat))
    grupo.current = L.layerGroup().addTo(nuevo)
    mapa.current = nuevo
    return () => {
      nuevo.remove()
      mapa.current = null
      grupo.current = null
    }
  }, [tactil])

  useCapaBaseSalvo(mapa, base, !fondo)

  useEffect(() => {
    if (!mapa.current || !fondo) return
    const capa = L.imageOverlay(fondo.url, [[fondo.sur, fondo.oeste], [fondo.norte, fondo.este]], { attribution: fondo.atribucion }).addTo(mapa.current)
    capa.bringToBack()
    return () => { capa.remove() }
  }, [fondo])

  const puntosEncuadre = ajustarPuntos ? capas.puntos : undefined
  const areasEncuadre = ajustarPuntos ? capas.areas : undefined
  useEffect(() => {
    const limites = L.geoJSON(perimetro as GeoJSON.Polygon).getBounds()
    for (const p of puntosEncuadre ?? []) limites.extend([p.lat, p.lon])
    for (const a of areasEncuadre ?? []) limites.extend(L.geoJSON(a.geometria).getBounds())
    // Con cosas en el borde del encuadre, más margen para que no queden bajo los botones del mapa.
    mapa.current?.fitBounds(limites, { padding: puntosEncuadre?.length || areasEncuadre?.length ? [56, 56] : [24, 24] })
  }, [perimetro, puntosEncuadre, areasEncuadre])

  useEffect(() => {
    const g = grupo.current
    if (!g) return
    g.clearLayers()
    const { imagen, lineas = [], poligonos = [], puntos = [], areas = [] } = capas
    if (imagen) L.imageOverlay(imagen.url, [[imagen.sur, imagen.oeste], [imagen.norte, imagen.este]], { opacity: imagen.opacidad ?? 0.75, interactive: false }).addTo(g)
    L.geoJSON(perimetro as GeoJSON.Polygon, { style: { color: colorLinea(fondo ? 'satelite' : base), weight: 3, fill: false }, interactive: false }).addTo(g)
    for (const a of areas) {
      L.geoJSON(a.geometria, { interactive: false, style: { color: a.color, weight: a.peso ?? 2, dashArray: a.punteada ? '6 8' : undefined, fill: !!a.relleno, fillColor: a.relleno, fillOpacity: a.opacidad ?? 0.15 } }).addTo(g)
    }
    for (const p of poligonos) {
      const f = L.polygon(p.puntos, { color: p.color, weight: p.peso ?? 3, fillColor: p.relleno, fillOpacity: p.opacidad ?? 0.9, interactive: false }).addTo(g)
      if (p.texto) f.bindTooltip(p.texto, { permanent: true, direction: 'top' })
    }
    for (const l of lineas) {
      const linea = L.polyline(l.puntos, { color: l.color, weight: l.peso, opacity: 0.95, lineCap: 'round', lineJoin: 'round', dashArray: l.punteada ? '6 8' : undefined, interactive: false }).addTo(g)
      if (l.texto) linea.bindTooltip(l.texto, { permanent: true, direction: 'center' })
    }
    for (const p of puntos) {
      const m = p.hueco
        ? L.circleMarker([p.lat, p.lon], { radius: p.radio ?? 9, color: p.color, weight: 3, fillOpacity: 0, interactive: false }).addTo(g)
        : L.circleMarker([p.lat, p.lon], { radius: p.radio ?? 9, color: color('--blanco'), weight: (p.radio ?? 9) >= 9 ? 3 : 2, fillColor: p.color, fillOpacity: 1, interactive: false }).addTo(g)
      if (p.texto) m.bindTooltip(p.texto, { permanent: true, direction: 'top' })
    }
  }, [capas, perimetro, base, fondo])

  return (
    <>
    <div ref={envoltura} style={{ position: 'relative' }}>
      <div ref={contenedor} className="ps-mapa" role="application" aria-label={etiqueta ?? t('mapa_aria_celdas')} style={onTocar ? { cursor: 'crosshair' } : undefined} />
      {onTocar ? <div className="ps-mira" aria-hidden="true" /> : null}
      {fondo ? null : <SelectorBase base={base} onCambio={cambiarBase} />}
      {brujula ? <span aria-hidden="true" style={{ position: 'absolute', left: 12, bottom: 30, zIndex: 2, width: 34, height: 34, borderRadius: 17, background: 'var(--blanco)', opacity: 0.94, boxShadow: 'var(--sombra-1)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'var(--fw-fuerte)', color: 'var(--semaforo-rojo)', fontSize: 'var(--fs-sm)' }}>N↑</span> : null}
      <AvisoGesto gesto={gesto} />
    </div>
    {onTocar && textoMarcar ? <button type="button" className="ps-btn-secundario" onClick={marcarCentro} style={{ width: '100%', marginTop: 'var(--space-2)' }}>{textoMarcar}</button> : null}
    </>
  )
}

function useCapaBaseSalvo(mapa: RefObject<L.Map | null>, base: Base, activa: boolean) {
  const { idioma } = useI18n()
  useEffect(() => {
    if (!mapa.current || !activa) return
    const capa = L.tileLayer(BASES[base].url, BASES[base].opciones()).addTo(mapa.current)
    capa.bringToBack()
    return () => { capa.remove() }
  }, [mapa, base, idioma, activa])
}
