import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { colorDeToken as tok, rgbDeToken } from '../lib/escalas'
import { alturaSuelo, colorSol, grosorAgua, haciaElSol, solEn, ALTURA_ARBOL_MIN_M, type AguaLocal, type Escena, type VientoMes } from '../lib/escena3d'

// Terreno 3D del predio: relieve, árboles, sol con su arco, sombras, puntos cardinales y líneas de viento. Ejes de three:
// x = este, y = arriba, z = sur (el norte queda hacia -z). Los colores salen de la ilustración (tokens: --ilus-*).
export type Capa = 'ninguna' | 'sombra' | 'abrigo' | 'energia' | 'agua'

interface Props {
  escena: Escena
  azimut: number
  elevacion: number
  arco: { azimut: number; elevacion: number; hora: number }[]
  viento: VientoMes | null
  abrigoViento: Uint8Array | null // abrigo del viento del mes: frena las líneas de viento
  capa: Capa
  mascara: Uint8Array | null // lo que pinta la capa elegida sobre el suelo
  predio: Uint8Array | null
  onRumbo?: (grados: number) => void // hacia dónde mira la cámara (0 = norte), para la rosa de los vientos
  agua?: AguaLocal | null // sistema hídrico: líneas de desagüe, punto alto y bajo (capa "agua")
}

const PARTICULAS = 320
const ESTELA = 9
const ALTURA_VIENTO_M = 14
const ACELERA_VIENTO = 14 // el viento real se vería inmóvil a esta escala
const TRAMO_ESTELA_M = 12 // separación entre los puntos de la estela

interface Estado {
  renderer: THREE.WebGLRenderer
  escenaGl: THREE.Scene
  camara: THREE.PerspectiveCamera
  controles: OrbitControls
  sol: THREE.DirectionalLight
  cielo: THREE.HemisphereLight
  disco: THREE.Mesh
  arco: THREE.Group
  textura: THREE.CanvasTexture
  lienzo: HTMLCanvasElement
  centro: THREE.Vector3
  radio: number
  viento: { geom: LineSegmentsGeometry; mat: LineMaterial; lineas: LineSegments2; pos: Float32Array; edad: Float32Array; hist: Float32Array }
  params: { viento: VientoMes | null; abrigo: Uint8Array | null }
  energia: THREE.Group
  rotores: THREE.Object3D[]
  yaws: THREE.Object3D[]
}

// Cartel de texto (rectángulo redondeado) que siempre mira a la cámara.
function cartel(texto: string, escala: number): THREE.Sprite {
  const c = document.createElement('canvas')
  const g = c.getContext('2d')!
  const fuente = "600 44px 'Atkinson Hyperlegible Next', system-ui, sans-serif"
  g.font = fuente
  c.width = Math.ceil(g.measureText(texto).width) + 40
  c.height = 64
  g.font = fuente
  g.fillStyle = 'rgba(255,255,255,0.92)'
  g.beginPath()
  g.roundRect(0, 0, c.width, c.height, 18)
  g.fill()
  g.fillStyle = tok('--carbon')
  g.textBaseline = 'middle'
  g.fillText(texto, 20, 34)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }))
  sp.scale.set((escala * c.width) / c.height, escala, 1)
  sp.renderOrder = 11
  return sp
}

function letrero(texto: string, fondo: string, color: string, px = 128): THREE.Sprite {
  const c = document.createElement('canvas')
  c.width = c.height = px
  const g = c.getContext('2d')!
  g.fillStyle = fondo
  g.beginPath()
  g.arc(px / 2, px / 2, px / 2 - 4, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = color
  g.font = `600 ${Math.round(px * (texto.length > 2 ? 0.34 : 0.52))}px 'Atkinson Hyperlegible Next', system-ui, sans-serif`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(texto, px / 2, px / 2 + px * 0.03)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }))
}

function colorCielo(elev: number): THREE.Color {
  const noche = new THREE.Color(tok('--escena-noche'))
  const alba = new THREE.Color(tok('--escena-alba'))
  const dia = new THREE.Color(tok('--cielo'))
  if (elev <= -6) return noche
  if (elev <= 0) return noche.clone().lerp(alba, (elev + 6) / 6)
  if (elev <= 12) return alba.clone().lerp(dia, elev / 12)
  return dia
}

export function Escena3D({ escena, azimut, elevacion, arco, viento, abrigoViento, capa, mascara, predio, onRumbo, agua }: Props) {
  const caja = useRef<HTMLDivElement>(null)
  const estado = useRef<Estado | null>(null)
  const aguaGl = useRef<{ grupo: THREE.Group; flujo: THREE.CanvasTexture } | null>(null)
  const rumbo = useRef(onRumbo)
  useEffect(() => { rumbo.current = onRumbo }, [onRumbo])

  // Montaje: todo lo que no cambia con la hora, la fecha ni la capa.
  useEffect(() => {
    const div = caja.current!
    const r = escena.relieve
    const a = escena.arboles
    const ancho = (r.nx - 1) * r.paso_m
    const largo = (r.ny - 1) * r.paso_m
    const diag = Math.hypot(ancho, largo)
    const xc = r.x0 + ancho / 2
    const yc = r.y0 + largo / 2
    let zmax = 0
    for (const v of r.alturas) zmax = Math.max(zmax, v)
    const centro = new THREE.Vector3(xc, zmax * 0.3, -yc)
    const radio = diag * 0.5

    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    div.appendChild(renderer.domElement)
    renderer.domElement.style.display = 'block'
    renderer.domElement.style.touchAction = 'none'

    const escenaGl = new THREE.Scene()
    const camara = new THREE.PerspectiveCamera(45, 1, 5, diag * 8)
    camara.position.set(xc + diag * 0.4, zmax + diag * 0.75, -yc + diag * 1.05)
    const controles = new OrbitControls(camara, renderer.domElement)
    controles.target.copy(centro)
    controles.maxPolarAngle = Math.PI * 0.47
    controles.minDistance = diag * 0.15
    controles.maxDistance = diag * 2.2
    controles.enableDamping = true

    // Suelo: la textura lleva el color del pasto, el predio y la capa elegida (sombra o abrigo).
    const lienzo = document.createElement('canvas')
    const gx = a?.nx ?? 64
    const gy = a?.ny ?? 64
    const celda = a?.celda_m ?? ancho / 63
    const ax0 = a?.x0 ?? r.x0
    const ay0 = a?.y0 ?? r.y0
    lienzo.width = gx
    lienzo.height = gy
    const textura = new THREE.CanvasTexture(lienzo)
    textura.colorSpace = THREE.SRGBColorSpace
    const pos = new Float32Array(r.nx * r.ny * 3)
    const uv = new Float32Array(r.nx * r.ny * 2)
    for (let j = 0; j < r.ny; j++)
      for (let i = 0; i < r.nx; i++) {
        const k = j * r.nx + i
        const x = r.x0 + i * r.paso_m
        const y = r.y0 + j * r.paso_m
        pos.set([x, r.alturas[k], -y], k * 3)
        uv.set([(x - ax0) / (gx * celda), (y - ay0) / (gy * celda)], k * 2)
      }
    const indices: number[] = []
    for (let j = 0; j < r.ny - 1; j++)
      for (let i = 0; i < r.nx - 1; i++) {
        const k = j * r.nx + i
        indices.push(k, k + 1, k + r.nx, k + 1, k + r.nx + 1, k + r.nx)
      }
    const geoSuelo = new THREE.BufferGeometry()
    geoSuelo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geoSuelo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    geoSuelo.setIndex(indices)
    geoSuelo.computeVertexNormals()
    const suelo = new THREE.Mesh(geoSuelo, new THREE.MeshLambertMaterial({ map: textura }))
    suelo.receiveShadow = true
    escenaGl.add(suelo)

    // Árboles: un cono por celda con dosel de 3 m o más, de la altura medida.
    if (a) {
      const celdas: number[] = []
      a.alturas.forEach((h, k) => { if (h >= ALTURA_ARBOL_MIN_M) celdas.push(k) })
      const geo = new THREE.ConeGeometry(0.5, 1, 7)
      geo.translate(0, 0.5, 0)
      const arboles = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial(), celdas.length)
      const m = new THREE.Matrix4()
      const oscuro = new THREE.Color(tok('--verde-oscuro'))
      const claro = new THREE.Color(tok('--semaforo-verde'))
      const col = new THREE.Color()
      celdas.forEach((k, n) => {
        const i = k % a.nx
        const j = Math.floor(k / a.nx)
        const x = a.x0 + (i + 0.5) * a.celda_m
        const y = a.y0 + (j + 0.5) * a.celda_m
        const h = a.alturas[k]
        m.makeScale(a.celda_m * 1.05, h, a.celda_m * 1.05)
        m.setPosition(x, alturaSuelo(r, x, y) - 0.5, -y)
        arboles.setMatrixAt(n, m)
        arboles.setColorAt(n, col.copy(claro).lerp(oscuro, Math.min(1, h / 20)))
      })
      arboles.castShadow = true
      arboles.receiveShadow = true
      escenaGl.add(arboles)
    }

    // Borde del predio: un tubo blanco sobre el suelo.
    const camino = new THREE.CurvePath<THREE.Vector3>()
    const p = escena.perimetro
    for (let n = 0; n < p.length - 1; n++) {
      const [x1, y1] = p[n]
      const [x2, y2] = p[n + 1]
      const tramos = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 8))
      for (let s = 0; s < tramos; s++) {
        const pa = [x1 + ((x2 - x1) * s) / tramos, y1 + ((y2 - y1) * s) / tramos]
        const pb = [x1 + ((x2 - x1) * (s + 1)) / tramos, y1 + ((y2 - y1) * (s + 1)) / tramos]
        camino.add(new THREE.LineCurve3(
          new THREE.Vector3(pa[0], alturaSuelo(r, pa[0], pa[1]) + 1.5, -pa[1]),
          new THREE.Vector3(pb[0], alturaSuelo(r, pb[0], pb[1]) + 1.5, -pb[1])))
      }
    }
    const borde = new THREE.Mesh(new THREE.TubeGeometry(camino, Math.max(64, camino.curves.length * 2), diag * 0.0018 + 0.6, 6, false),
      new THREE.MeshBasicMaterial({ color: tok('--blanco') }))
    escenaGl.add(borde)

    // Puntos cardinales en el borde de la escena.
    const margen = diag * 0.06
    const cardinales: [string, number, number, string][] = [
      ['N', xc, r.y0 + largo + margen, tok('--semaforo-rojo')], ['S', xc, r.y0 - margen, tok('--carbon')],
      ['E', r.x0 + ancho + margen, yc, tok('--carbon')], ['O', r.x0 - margen, yc, tok('--carbon')]]
    for (const [txt, x, y, fondo] of cardinales) {
      const s = letrero(txt, fondo, tok('--blanco'))
      s.position.set(x, zmax * 0.5 + diag * 0.03, -y)
      s.scale.setScalar(diag * 0.05)
      s.renderOrder = 10
      escenaGl.add(s)
    }

    // Sol, cielo y arco.
    const cielo = new THREE.HemisphereLight(tok('--blanco'), tok('--escena-luz-suelo'), 0.9)
    escenaGl.add(cielo)
    const sol = new THREE.DirectionalLight(tok('--escena-luz-sol'), 2.2)
    sol.castShadow = true
    sol.shadow.mapSize.set(2048, 2048)
    const cam = sol.shadow.camera
    cam.left = cam.bottom = -diag * 0.6
    cam.right = cam.top = diag * 0.6
    cam.near = 1
    cam.far = radio * 3
    sol.shadow.bias = -0.0004
    sol.shadow.normalBias = 1.5
    sol.target.position.copy(centro)
    escenaGl.add(sol, sol.target)
    const disco = new THREE.Mesh(new THREE.SphereGeometry(diag * 0.025, 24, 16), new THREE.MeshBasicMaterial({ color: tok('--mapa-sol') }))
    escenaGl.add(disco)
    const grupoArco = new THREE.Group()
    escenaGl.add(grupoArco)

    // Viento: estelas que avanzan a favor del viento a unos metros sobre el suelo.
    const segmentos = PARTICULAS * (ESTELA - 1)
    const geomViento = new LineSegmentsGeometry()
    geomViento.setPositions(new Float32Array(segmentos * 6))
    const colores = new Float32Array(segmentos * 6)
    for (let q = 0; q < PARTICULAS; q++)
      for (let s = 0; s < ESTELA - 1; s++) {
        const f0 = 1 - s / (ESTELA - 1)
        const f1 = 1 - (s + 1) / (ESTELA - 1)
        const o = (q * (ESTELA - 1) + s) * 6
        colores.set([0.55 + 0.45 * f0, 0.75 + 0.25 * f0, 0.9 + 0.1 * f0, 0.55 + 0.45 * f1, 0.75 + 0.25 * f1, 0.9 + 0.1 * f1], o)
      }
    geomViento.setColors(colores)
    const matViento = new LineMaterial({ vertexColors: true, linewidth: 2, transparent: true, opacity: 0.85, depthWrite: false })
    const lineasViento = new LineSegments2(geomViento, matViento)
    lineasViento.frustumCulled = false
    escenaGl.add(lineasViento)
    const posV = new Float32Array(PARTICULAS * 2)
    const edad = new Float32Array(PARTICULAS)
    const recorrido = new Float32Array(PARTICULAS)
    const hist = new Float32Array(PARTICULAS * ESTELA * 3)
    const nueva = (q: number, entrada: boolean, desde: number) => {
      // Entran por el lado de donde viene el viento, repartidas a lo ancho.
      let x = r.x0 + Math.random() * ancho
      let y = r.y0 + Math.random() * largo
      if (entrada) {
        const sx = Math.sin((desde * Math.PI) / 180)
        const sy = Math.cos((desde * Math.PI) / 180)
        if (Math.abs(sx) * Math.random() > Math.abs(sy) * Math.random()) x = sx > 0 ? r.x0 + ancho : r.x0
        else y = sy > 0 ? r.y0 + largo : r.y0
      }
      posV[q * 2] = x
      posV[q * 2 + 1] = y
      edad[q] = Math.random() * 4
      const z = alturaSuelo(r, x, y) + ALTURA_VIENTO_M
      for (let s = 0; s < ESTELA; s++) hist.set([x, z, -y], (q * ESTELA + s) * 3)
    }
    for (let q = 0; q < PARTICULAS; q++) nueva(q, false, 0)

    // Paneles y molinos del mapa de energía: se muestran con la capa "energía".
    const grupoEnergia = new THREE.Group()
    grupoEnergia.visible = false
    escenaGl.add(grupoEnergia)
    const rotores: THREE.Object3D[] = []
    const yaws: THREE.Object3D[] = []
    const en = escena.energia
    const pv = en?.paneles
    if (pv?.disponible && pv.centro && pv.lado_m) {
      const [cx, cy] = pv.centro
      const lado = pv.lado_m
      const fondo = 2 // m de panel en pendiente por fila (dos módulos)
      const filas = Math.max(1, Math.floor(lado / (fondo / 0.5)))
      const incl = ((pv.inclinacion_grados ?? 30) * Math.PI) / 180
      const signo = pv.mirando_a === 'sur' ? 1 : -1
      const geo = new THREE.BoxGeometry(lado, 0.08, fondo)
      const mat = new THREE.MeshLambertMaterial({ color: tok('--mapa-panel') })
      for (let f = 0; f < filas; f++) {
        const y = cy - lado / 2 + (f + 0.5) * (lado / filas)
        const fila = new THREE.Mesh(geo, mat)
        fila.rotation.x = signo * incl
        fila.position.set(cx, alturaSuelo(r, cx, y) + 0.6 + (fondo / 2) * Math.sin(incl), -y)
        fila.castShadow = true
        grupoEnergia.add(fila)
      }
      const c = cartel(`Paneles ${pv.kwp} kWp`, diag * 0.025)
      c.position.set(cx, alturaSuelo(r, cx, cy) + diag * 0.04, -cy)
      grupoEnergia.add(c)
    }
    if (en?.molinos.disponible && en.molinos.sitios) {
      const matTorre = new THREE.MeshLambertMaterial({ color: tok('--mapa-molino') })
      en.molinos.sitios.forEach((m, n) => {
        const [x, y] = m.punto
        const z0 = alturaSuelo(r, x, y)
        const t = m.torre_m
        const torre = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.45, t, 10), matTorre)
        torre.position.set(x, z0 + t / 2, -y)
        torre.castShadow = true
        const cabeza = new THREE.Group()
        cabeza.position.set(x, z0 + t, -y)
        const gondola = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 1.6), matTorre)
        cabeza.add(gondola)
        const rotor = new THREE.Group()
        rotor.position.z = 0.9
        for (let k = 0; k < 3; k++) {
          const aspa = new THREE.Mesh(new THREE.BoxGeometry(0.35, t * 0.3, 0.08), matTorre)
          aspa.geometry.translate(0, t * 0.15, 0)
          aspa.rotation.z = (k * 2 * Math.PI) / 3
          aspa.castShadow = true
          rotor.add(aspa)
        }
        cabeza.add(rotor)
        grupoEnergia.add(torre, cabeza)
        rotores.push(rotor)
        yaws.push(cabeza)
        const c = cartel(`Molino ${n + 1} · torre ${t} m`, diag * 0.022)
        c.position.set(x, z0 + t * 1.4 + diag * 0.03, -y)
        grupoEnergia.add(c)
      })
    }

    const st: Estado = {
      renderer, escenaGl, camara, controles, sol, cielo, disco, arco: grupoArco, textura, lienzo, centro, radio,
      viento: { geom: geomViento, mat: matViento, lineas: lineasViento, pos: posV, edad, hist },
      params: { viento: null, abrigo: null },
      energia: grupoEnergia, rotores, yaws,
    }
    estado.current = st

    const ajustar = () => {
      const w = div.clientWidth
      const h = div.clientHeight
      renderer.setSize(w, h, false)
      renderer.domElement.style.width = '100%'
      renderer.domElement.style.height = '100%'
      camara.aspect = w / Math.max(1, h)
      camara.updateProjectionMatrix()
      matViento.resolution.set(w, h)
    }
    ajustar()
    const obs = new ResizeObserver(ajustar)
    obs.observe(div)

    let ultimo = performance.now()
    let rumboPrevio = NaN
    let cuadro = 0
    const buffer = (geomViento.attributes.instanceStart as THREE.InterleavedBufferAttribute).data
    const animar = () => {
      cuadro = requestAnimationFrame(animar)
      const ahora = performance.now()
      const dt = Math.min(0.05, (ahora - ultimo) / 1000)
      ultimo = ahora
      controles.update()
      const v = st.params.viento
      lineasViento.visible = v !== null && !aguaGl.current?.grupo.visible
      const ag = aguaGl.current
      if (ag?.grupo.visible) ag.flujo.offset.x -= dt * 0.8
      if (grupoEnergia.visible)
        for (const rot of rotores) rot.rotation.z += dt * (v ? 0.6 + v.velocidad_media_ms * 0.5 : 0.6)
      if (v) {
        const hacia = ((v.desde_grados + 180) * Math.PI) / 180
        const ux = Math.sin(hacia)
        const uy = Math.cos(hacia)
        const rapidez = Math.max(1.5, v.velocidad_media_ms) * ACELERA_VIENTO
        const ab = st.params.abrigo
        const arr = buffer.array as Float32Array
        for (let q = 0; q < PARTICULAS; q++) {
          let x = posV[q * 2]
          let y = posV[q * 2 + 1]
          let freno = 1
          if (ab && a) {
            const i = Math.floor((x - a.x0) / a.celda_m)
            const j = Math.floor((y - a.y0) / a.celda_m)
            if (i >= 0 && j >= 0 && i < a.nx && j < a.ny) freno = [1, 0.6, 0.3][ab[j * a.nx + i]]
          }
          const paso = rapidez * freno * dt
          x += ux * paso
          y += uy * paso
          recorrido[q] += paso
          edad[q] += dt
          if (x < r.x0 || x > r.x0 + ancho || y < r.y0 || y > r.y0 + largo || edad[q] > 9) {
            nueva(q, true, v.desde_grados)
            continue
          }
          posV[q * 2] = x
          posV[q * 2 + 1] = y
          const base = q * ESTELA * 3
          if (recorrido[q] >= TRAMO_ESTELA_M) {
            recorrido[q] = 0
            hist.copyWithin(base + 3, base, base + (ESTELA - 1) * 3)
          }
          hist.set([x, alturaSuelo(r, x, y) + ALTURA_VIENTO_M, -y], base)
        }
        for (let q = 0; q < PARTICULAS; q++)
          for (let s = 0; s < ESTELA - 1; s++) {
            const b = (q * ESTELA + s) * 3
            const o = (q * (ESTELA - 1) + s) * 6
            arr[o] = hist[b]; arr[o + 1] = hist[b + 1]; arr[o + 2] = hist[b + 2]
            arr[o + 3] = hist[b + 3]; arr[o + 4] = hist[b + 4]; arr[o + 5] = hist[b + 5]
          }
        buffer.needsUpdate = true
      }
      renderer.render(escenaGl, camara)
      const dx = controles.target.x - camara.position.x
      const dn = -(controles.target.z - camara.position.z)
      const rumboAhora = ((Math.atan2(dx, dn) * 180) / Math.PI + 360) % 360
      if (!(Math.abs(rumboAhora - rumboPrevio) < 0.5)) {
        rumboPrevio = rumboAhora
        rumbo.current?.(rumboAhora)
      }
    }
    animar()

    return () => {
      cancelAnimationFrame(cuadro)
      obs.disconnect()
      controles.dispose()
      escenaGl.traverse((o) => {
        const malla = o as THREE.Mesh
        malla.geometry?.dispose()
        const mat = malla.material as THREE.Material | THREE.Material[] | undefined
        for (const x of Array.isArray(mat) ? mat : mat ? [mat] : []) {
          ;(x as THREE.MeshBasicMaterial).map?.dispose()
          x.dispose()
        }
      })
      renderer.dispose()
      div.removeChild(renderer.domElement)
      estado.current = null
    }
  }, [escena])

  // Sol: luz, color del cielo, disco y sombras.
  useEffect(() => {
    const st = estado.current
    if (!st) return
    const [e, u, n] = haciaElSol(azimut, Math.max(elevacion, -8))
    const dir = new THREE.Vector3(e, u, -n)
    st.disco.position.copy(st.centro).addScaledVector(dir, st.radio)
    st.disco.visible = elevacion > -1
    st.sol.position.copy(st.centro).addScaledVector(dir, st.radio * 1.4)
    const altura = Math.max(0, Math.sin((elevacion * Math.PI) / 180))
    st.sol.intensity = elevacion > 0 ? 1.2 + 2.2 * Math.min(1, altura * 1.6) : 0
    st.sol.castShadow = elevacion > 0
    st.cielo.intensity = elevacion > 0 ? 0.45 + 0.35 * altura : 0.3
    const fondo = colorCielo(elevacion)
    st.escenaGl.background = fondo
  }, [escena, azimut, elevacion])

  // Arco del sol del día, con marcas cada dos horas.
  useEffect(() => {
    const st = estado.current
    if (!st) return
    for (const hijo of [...st.arco.children]) {
      st.arco.remove(hijo)
      const m = hijo as THREE.Mesh
      m.geometry?.dispose()
      const mat = m.material as THREE.SpriteMaterial
      mat.map?.dispose()
      mat.dispose()
    }
    const sobre = arco.filter((s) => s.elevacion > -0.5)
    if (sobre.length < 2) return
    const punto = (s: { azimut: number; elevacion: number }) => {
      const [e, u, n] = haciaElSol(s.azimut, s.elevacion)
      return st.centro.clone().addScaledVector(new THREE.Vector3(e, u, -n), st.radio)
    }
    const linea = new THREE.Line(new THREE.BufferGeometry().setFromPoints(sobre.map(punto)),
      new THREE.LineDashedMaterial({ color: tok('--ilus-sol'), dashSize: st.radio * 0.03, gapSize: st.radio * 0.02 }))
    linea.computeLineDistances()
    st.arco.add(linea)
    for (const s of sobre)
      if (Math.abs(s.hora - Math.round(s.hora)) < 1e-6 && Math.round(s.hora) % 2 === 0 && s.elevacion > 2) {
        const l = letrero(`${Math.round(s.hora)}h`, 'rgba(255,255,255,0.85)', tok('--precaucion-texto'), 96)
        l.position.copy(punto(s))
        l.scale.setScalar(st.radio * 0.07)
        st.arco.add(l)
      }
  }, [escena, arco])

  // Viento del mes.
  useEffect(() => {
    const st = estado.current
    if (!st) return
    st.params.viento = viento
    st.params.abrigo = abrigoViento
    st.viento.mat.linewidth = viento ? 1.5 + Math.min(4, viento.velocidad_media_ms * 0.7) : 2
    // El rotor mira hacia donde viene el viento: su eje (+z local) apunta a ese rumbo.
    const desde = ((viento?.desde_grados ?? 0) * Math.PI) / 180
    const yaw = Math.atan2(Math.sin(desde), -Math.cos(desde))
    for (const c of st.yaws) c.rotation.set(0, yaw, 0)
  }, [escena, viento, abrigoViento])

  // Sistema hídrico: tubos azules sobre el suelo con el agua que avanza hacia abajo, y los puntos alto y bajo.
  useEffect(() => {
    const st = estado.current
    if (!st || !agua) return
    const r = escena.relieve
    const diag = Math.hypot((r.nx - 1) * r.paso_m, (r.ny - 1) * r.paso_m)
    const grupo = new THREE.Group()
    grupo.visible = capa === 'agua'
    // Franjas claras sobre azul: al correr la textura se ve el agua bajar desde "desde" hacia "hasta".
    const lienzo = document.createElement('canvas')
    lienzo.width = 64
    lienzo.height = 4
    const g = lienzo.getContext('2d')!
    g.fillStyle = tok('--mapa-canal')
    g.fillRect(0, 0, 64, 4)
    g.fillStyle = tok('--mapa-flecha')
    g.fillRect(40, 0, 14, 4)
    const flujo = new THREE.CanvasTexture(lienzo)
    flujo.colorSpace = THREE.SRGBColorSpace
    flujo.wrapS = THREE.RepeatWrapping
    flujo.repeat.set(3, 1)
    const mat = new THREE.MeshBasicMaterial({ map: flujo })
    const umbral = Math.min(...agua.lineas.map((l) => l.celdas), Infinity)
    for (const l of agua.lineas) {
      const puntos: THREE.Vector3[] = []
      for (let k = 0; k <= 6; k++) {
        const x = l.desde[0] + ((l.hasta[0] - l.desde[0]) * k) / 6
        const y = l.desde[1] + ((l.hasta[1] - l.desde[1]) * k) / 6
        puntos.push(new THREE.Vector3(x, alturaSuelo(r, x, y) + 2.5, -y))
      }
      const tubo = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(puntos), 12, grosorAgua(l.celdas, umbral) * Math.max(1, diag / 450), 6), mat)
      grupo.add(tubo)
    }
    const pin = (p: { x: number; y: number; altitud_m: number }, color: string, texto: string) => {
      const z = alturaSuelo(r, p.x, p.y)
      const alto = diag * 0.035
      const palo = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, alto, 8), new THREE.MeshBasicMaterial({ color: tok('--blanco') }))
      palo.position.set(p.x, z + alto / 2, -p.y)
      const bola = new THREE.Mesh(new THREE.SphereGeometry(diag * 0.007, 16, 12), new THREE.MeshBasicMaterial({ color }))
      bola.position.set(p.x, z + alto, -p.y)
      const c = cartel(texto, diag * 0.024)
      c.position.set(p.x, z + alto + diag * 0.025, -p.y)
      grupo.add(palo, bola, c)
    }
    if (agua.alto) pin(agua.alto, tok('--mapa-punto-alto'), `Alto · ${Math.round(agua.alto.altitud_m)} m`)
    if (agua.bajo) pin(agua.bajo, tok('--mapa-canal'), `Bajo · ${Math.round(agua.bajo.altitud_m)} m`)
    st.escenaGl.add(grupo)
    aguaGl.current = { grupo, flujo }
    return () => {
      st.escenaGl.remove(grupo)
      grupo.traverse((o) => {
        const m = o as THREE.Mesh
        m.geometry?.dispose()
        const mt = m.material as THREE.MeshBasicMaterial | undefined
        mt?.map?.dispose()
        mt?.dispose()
      })
      aguaGl.current = null
    }
    // La visibilidad la pone el efecto de la capa: no se rearma el grupo al cambiar de capa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [escena, agua])

  // Color del suelo: pasto, predio y la capa elegida.
  useEffect(() => {
    const st = estado.current
    const a = escena.arboles
    if (!st) return
    const { lienzo, textura } = st
    const g = lienzo.getContext('2d')!
    const img = g.createImageData(lienzo.width, lienzo.height)
    const pastoDentro = rgbDeToken('--ilus-pasto')
    const pastoFuera = rgbDeToken('--escena-pasto-fuera')
    const tonoSombra = rgbDeToken('--mapa-sombra')
    const rel = escena.relieve
    const gc = a?.celda_m ?? ((rel.nx - 1) * rel.paso_m) / 63
    const gx0 = a?.x0 ?? rel.x0
    const gy0 = a?.y0 ?? rel.y0
    const zmax = Math.max(...rel.alturas)
    const abrigoFuerte = rgbDeToken('--agua')
    const abrigoLeve = rgbDeToken('--celeste')
    const tierraAlta = rgbDeToken('--escena-tierra-alta')
    const coloresSol = [rgbDeToken('--mapa-sol-anio-1'), rgbDeToken('--mapa-sol-anio-2'), rgbDeToken('--mapa-sol-anio-3')] as const
    for (let j = 0; j < lienzo.height; j++)
      for (let i = 0; i < lienzo.width; i++) {
        const k = j * lienzo.width + i
        let c: number[] = predio && predio[k] ? pastoDentro : pastoFuera
        const m = mascara && a ? mascara[k] : 0
        if (capa === 'sombra' && m) c = mezclar(c, tonoSombra, 0.8)
        if (capa === 'abrigo' && m === 2) c = mezclar(c, abrigoFuerte, 0.7)
        if (capa === 'abrigo' && m === 1) c = mezclar(c, abrigoLeve, 0.7)
        if (capa === 'agua') {
          const t = zmax > 0 ? alturaSuelo(rel, gx0 + (i + 0.5) * gc, gy0 + (j + 0.5) * gc) / zmax : 0
          c = mezclar(c, mezclar(abrigoLeve, tierraAlta, t), 0.55)
        }
        if (capa === 'energia' && escena.energia) {
          const pct = solEn(escena.energia, gx0 + (i + 0.5) * gc, gy0 + (j + 0.5) * gc)
          if (pct !== null) c = mezclar(c, colorSol(pct, coloresSol), 0.75)
        }
        const o = ((lienzo.height - 1 - j) * lienzo.width + i) * 4
        img.data[o] = c[0]
        img.data[o + 1] = c[1]
        img.data[o + 2] = c[2]
        img.data[o + 3] = 255
      }
    g.putImageData(img, 0, 0)
    textura.needsUpdate = true
    st.energia.visible = capa === 'energia'
    if (aguaGl.current) aguaGl.current.grupo.visible = capa === 'agua'
  }, [escena, capa, mascara, predio])

  return <div ref={caja} style={{ position: 'absolute', inset: 0 }} />
}

function mezclar(a: number[], b: number[], t: number): number[] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}
