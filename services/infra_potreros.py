"""
Planificar infraestructura -- potreros. Divide el predio en potreros permanentes y dice cuantas franjas con cerco
electrico pide cada uno por estacion (services/motor_pastoreo.py pone los dias).

  1. Al predio se le resta lo que no se pastorea en la rotacion: bajos humedos (HAND bajo 2 m), arbolado (ESA WorldCover)
     y lo que el productor marque (casa, huerta).
  2. Lo que queda se parte con lineas rectas en pedazos de igual area, lo mas cuadrados posible.
  3. Los bebederos se ponen donde se juntan mas potreros, a no mas de 240 m del punto mas lejano.

Funcion pura: recibe las grillas ya leidas. Trabaja en metros sobre un plano local centrado en el predio. Tambien
acepta un dibujo ya hecho (los potreros que el productor corrigio) y solo lo mide.

Reglas de forma y agua: NRCS, Pasture Management System Layout (largo menor a 4 veces el ancho; menos de 800 pies al
agua; lo humedo se cerca aparte). Es un anteproyecto: el HAND es de 30 m y la cobertura de 10 m y de 2021.
"""
from __future__ import annotations

import math

import numpy as np
from rasterio import features
from shapely import STRtree, affinity
from shapely.geometry import LineString, Point, Polygon, box, mapping, shape
from shapely.ops import split, unary_union
from shapely.validation import make_valid

import services.motor_pastoreo as motor_pastoreo

HAND_HUMEDO_M = 2.0
CLASE_ARBOLADO = 10
HA_MIN_RELIEVE = 2.0          # bajo esto, el HAND de 30 m no separa sectores (el corte de sistema_hidrico)
HUMEDO_MAX_FRAC = 0.6         # si casi todo es bajo, cercarlo aparte deja sin pradera
MANCHA_MIN_M2 = 1000.0
SUAVIZADO_M = 12.0
ANCHO_MIN_M = 12.0            # un pedazo mas angosto no sirve de potrero
PEDAZO_MIN_M2 = 1000.0
DISTANCIA_AGUA_M = 240.0
RELACION_MAX = 4.0
PASO_BEBEDERO_M = 20.0
TOLERANCIA_M = 0.5            # vertices mas cerca que esto son el mismo poste
TOPE_POTREROS = 12
ENCIMADO_MAX_FRAC = 0.05       # un roce al correr un poste se recorta; mas que esto es un error del dibujo
M_LAT = 110_540.0
VERIFICAR = ["potreros_estacas_y_cinta_antes_de_cercar", "potreros_zonas_humedas_en_invierno",
             "potreros_corte_de_pasto_para_calibrar", "potreros_agua_en_cada_franja",
             "potreros_cerrar_la_franja_ya_comida"]


# ---------------------------------------------------------------- plano local
class Plano:
    """Grados <-> metros alrededor de un punto: error despreciable en un predio."""

    def __init__(self, lon0: float, lat0: float):
        self.lon0, self.lat0, self.m_lon = lon0, lat0, 111_320.0 * math.cos(math.radians(lat0))

    def a_metros(self, geom):
        return affinity.affine_transform(geom, [self.m_lon, 0, 0, M_LAT, -self.lon0 * self.m_lon, -self.lat0 * M_LAT])

    def a_grados(self, x: float, y: float) -> list[float]:
        return [round(self.lon0 + x / self.m_lon, 7), round(self.lat0 + y / M_LAT, 7)]

    def geojson(self, geom) -> dict:
        def pasar(c):
            return self.a_grados(*c) if isinstance(c[0], (int, float)) else [pasar(x) for x in c]
        g = mapping(geom)
        return {"type": g["type"], "coordinates": pasar(g["coordinates"])}


def _pedazos(geom) -> list[Polygon]:
    if geom.is_empty:
        return []
    if isinstance(geom, Polygon):
        return [geom]
    return [p for g in getattr(geom, "geoms", []) for p in _pedazos(g)]


def _solo_area(geom):
    return unary_union(_pedazos(geom)) if not geom.is_empty else Polygon()


# ---------------------------------------------------------------- lo que no se pastorea
def manchas(baldosas: list[dict] | None, clave: str, condicion, plano: Plano, predio):
    """Las celdas que cumplen `condicion`, como area suavizada dentro del predio, sin las manchas chicas."""
    formas = []
    for b in baldosas or []:
        with np.errstate(invalid="ignore"):
            m = np.asarray(condicion(b[clave]), bool)
        formas += [shape(g) for g, _ in features.shapes(m.astype(np.uint8), mask=m, transform=b["transform"])]
    if not formas:
        return Polygon()
    area = plano.a_metros(unary_union(formas))
    area = area.buffer(SUAVIZADO_M).buffer(-2 * SUAVIZADO_M).buffer(SUAVIZADO_M).simplify(SUAVIZADO_M / 2)
    area = make_valid(area).intersection(predio)
    return unary_union([p for p in _pedazos(area) if p.area >= MANCHA_MIN_M2])


def superficie_util(predio, humedo, arboles, excluir) -> dict:
    """Los pedazos donde caben potreros y lo que se descarto por angosto o chico."""
    libre = _solo_area(predio.difference(unary_union([humedo, arboles, excluir])))
    r = ANCHO_MIN_M / 2
    nucleo = libre.buffer(-r, join_style="mitre").buffer(r, join_style="mitre").intersection(libre)
    utiles = [p.simplify(1.0) for p in _pedazos(nucleo) if p.area >= PEDAZO_MIN_M2]
    utiles.sort(key=lambda p: -p.area)
    return {"pedazos": utiles[:TOPE_POTREROS], "libre_m2": libre.area}


# ---------------------------------------------------------------- partir
def repartir(areas: list[float], n: int) -> list[int]:
    """Cuantos potreros le tocan a cada pedazo: al menos uno, y el siguiente siempre al de potreros mas grandes."""
    k = [1] * len(areas)
    while sum(k) < n:
        i = max(range(len(areas)), key=lambda j: areas[j] / k[j])
        k[i] += 1
    return k


def _ejes(p: Polygon) -> tuple[float, float, float]:
    """(angulo del lado largo en grados, largo, ancho) del rectangulo minimo."""
    c = list(p.minimum_rotated_rectangle.exterior.coords)
    a, b = math.dist(c[0], c[1]), math.dist(c[1], c[2])
    i = 0 if a >= b else 1
    ang = math.degrees(math.atan2(c[i + 1][1] - c[i][1], c[i + 1][0] - c[i][0]))
    return ang, max(a, b), max(min(a, b), 1e-6)


def _corte(p: Polygon, angulo: float, fraccion: float) -> tuple[Polygon, Polygon] | None:
    """Parte `p` con una recta de direccion `angulo` que deja `fraccion` del area a un lado. Un retazo suelto pasa al
    otro lado si lo toca; si no, el corte no sirve."""
    q = affinity.rotate(p, -angulo, origin=(0, 0))
    x0, y0, x1, y1 = q.bounds
    lo, hi = y0, y1
    for _ in range(40):
        y = (lo + hi) / 2
        if q.intersection(box(x0 - 1, y0 - 1, x1 + 1, y)).area < fraccion * q.area:
            lo = y
        else:
            hi = y
    lados = [[], []]
    for g in split(q, LineString([(x0 - 1, y), (x1 + 1, y)])).geoms:
        lados[0 if g.representative_point().y < y else 1].append(g)
    if not all(lados):
        return None
    for i in (0, 1):
        lados[i].sort(key=lambda g: g.area)
        while len(lados[i]) > 1:
            lados[1 - i].append(lados[i].pop(0))
        if i == 0:
            lados[1].sort(key=lambda g: g.area)
    a, b = (unary_union(x) for x in lados)
    if not (isinstance(a, Polygon) and isinstance(b, Polygon)):
        return None
    if abs(a.area / p.area - fraccion) > 0.15:
        return None
    return affinity.rotate(a, angulo, origin=(0, 0)), affinity.rotate(b, angulo, origin=(0, 0))


def _alargado(p: Polygon) -> float:
    return p.length ** 2 / (16 * p.area)      # 1 en un cuadrado; crece con lo alargado y lo recortado


def partir(p: Polygon, n: int) -> list[Polygon]:
    """`n` pedazos de area parecida, partiendo en dos cada vez por el corte que deja los mas cuadrados."""
    if n <= 1:
        return [p]
    k = n // 2
    eje = _ejes(p)[0]
    mejor = None
    for giro in (90, 0, 75, 105, 60, 120, 45, 135, 30, 150, 15, 165):
        c = _corte(p, eje + giro, k / n)
        if c is None:
            continue
        # Se prefieren los cercos a escuadra: uno en diagonal tiene que ganar por harto.
        nota = (_alargado(c[0]) + _alargado(c[1])) * (1.0 if giro in (0, 90) else 1.15)
        if mejor is None or nota < mejor[0]:
            mejor = (nota, c)
    if mejor is None:
        return [p]
    return partir(mejor[1][0], k) + partir(mejor[1][1], n - k)


def lineas_franjas(p: Polygon, n: int) -> list[LineString]:
    """Los cercos electricos que dividen el potrero en `n` franjas de igual area, a lo ancho del potrero."""
    if n <= 1:
        return []
    ang = _ejes(p)[0] + 90
    q = affinity.rotate(p, -ang, origin=(0, 0))
    x0, y0, x1, y1 = q.bounds
    salida = []
    for i in range(1, n):
        lo, hi = y0, y1
        for _ in range(30):
            y = (lo + hi) / 2
            if q.intersection(box(x0 - 1, y0 - 1, x1 + 1, y)).area < i / n * q.area:
                lo = y
            else:
                hi = y
        dentro = q.intersection(LineString([(x0 - 1, y), (x1 + 1, y)]))
        for g in getattr(dentro, "geoms", [dentro]):
            if isinstance(g, LineString) and g.length > 1:
                salida.append(affinity.rotate(g, ang, origin=(0, 0)))
    return salida


# ---------------------------------------------------------------- postes compartidos
def compartir_postes(potreros: list[Polygon]) -> list[Polygon]:
    """Los vertices que casi coinciden pasan a ser el mismo, y donde un cerco llega al medio de otro se agrega el
    vertice que falta. Asi mover un poste en el mapa mueve todos los potreros que lo usan."""
    unicos: list[tuple[float, float]] = []

    def poste(x, y):
        for u in unicos:
            if math.hypot(u[0] - x, u[1] - y) <= TOLERANCIA_M:
                return u
        unicos.append((round(x, 2), round(y, 2)))
        return unicos[-1]

    anillos = [[[poste(*c) for c in a.coords] for a in (p.exterior, *p.interiors)] for p in potreros]
    arbol = STRtree([Point(u) for u in unicos])

    def completar(anillo):
        salida = []
        for a, b in zip(anillo, anillo[1:]):
            if a == b:
                continue
            tramo = LineString([a, b])
            medios = [unicos[i] for i in arbol.query(tramo, predicate="dwithin", distance=TOLERANCIA_M)]
            medios = [m for m in medios if m not in (a, b)]
            salida += [a, *sorted(medios, key=lambda m: math.dist(a, m))]
        return salida + salida[:1]

    salida = []
    for an in anillos:
        completos = [completar(a) for a in an]
        completos = [a for a in completos if len(a) >= 4]
        p = Polygon(completos[0], completos[1:])
        salida.append(p if p.is_valid else max(_pedazos(make_valid(p)), key=lambda g: g.area))
    return salida


# ---------------------------------------------------------------- agua
def bebederos(potreros: list[Polygon], fuentes: list[Point]) -> list[dict]:
    """El menor numero de puntos sobre los cercos que da agua a todos: cada vez, el que sirve a mas potreros. Un
    potrero demasiado grande recibe el punto de su cerco que mas acorta la distancia, y se marca `lejos`."""
    candidatos: list[Point] = []
    for p in potreros:
        borde = p.exterior
        candidatos += [Point(c) for c in borde.coords[:-1]]
        candidatos += [borde.interpolate(d) for d in np.arange(0, borde.length, PASO_BEBEDERO_M)]
    # distancia de cada candidato al punto mas lejano de cada potrero (inf si no esta en su cerco)
    vertices = [np.array(p.exterior.coords) for p in potreros]
    alcance = np.array([[np.hypot(v[:, 0] - c.x, v[:, 1] - c.y).max() if p.distance(c) <= 1.0 else np.inf
                         for p, v in zip(potreros, vertices)] for c in candidatos])
    hasta_fuente = np.array([min((c.distance(f) for f in fuentes), default=0.0) for c in candidatos])
    faltan, salida = set(range(len(potreros))), []
    while faltan:
        idx = sorted(faltan)
        sirve = alcance[:, idx] <= DISTANCIA_AGUA_M
        cuenta = sirve.sum(axis=1)
        if cuenta.max() == 0:
            j = idx[0]
            c = int(np.argmin(alcance[:, j]))
            cubre, lejos = [j], True
        else:
            tope = np.flatnonzero(cuenta == cuenta.max())
            lejania = np.where(sirve[tope], alcance[np.ix_(tope, idx)], 0).max(axis=1)
            c = int(tope[np.lexsort((lejania, hasta_fuente[tope]))[0]])
            cubre, lejos = [j for j, s in zip(idx, sirve[c]) if s], False
        salida.append({"punto": candidatos[c], "potreros": [j + 1 for j in cubre],
                       "distancia_max_m": round(float(alcance[c, cubre].max())), "lejos": lejos})
        faltan -= set(cubre)
    return salida


def metros_manguera(puntos: list[Point], fuentes: list[Point]) -> int | None:
    """Largo en linea recta de la red que une los bebederos con la fuente mas cercana (arbol de costo minimo)."""
    if not fuentes:
        return None
    red, faltan, total = list(fuentes), list(puntos), 0.0
    while faltan:
        d, p = min(((min(p.distance(r) for r in red), p) for p in faltan), key=lambda t: t[0])
        total += d
        red.append(p)
        faltan.remove(p)
    return round(total)


# ---------------------------------------------------------------- plan
def terreno(perimetro: dict, hand: list[dict] | None, cobertura: list[dict] | None, excluir: list[list],
            separar_humedo: bool = True, separar_arboles: bool = True) -> dict:
    """El predio en metros y lo que queda para pastorear."""
    geo = shape(perimetro)
    plano = Plano(geo.centroid.x, geo.centroid.y)
    predio = _solo_area(make_valid(plano.a_metros(geo)))
    avisos = []
    humedo = arboles = Polygon()
    if separar_humedo:
        if predio.area < HA_MIN_RELIEVE * 1e4:
            avisos.append({"tipo": "predio_chico_para_relieve", "ha": HA_MIN_RELIEVE})
        else:
            humedo = manchas(hand, "altitud", lambda h: (h >= 0) & (h < HAND_HUMEDO_M), plano, predio)
            if humedo.area > HUMEDO_MAX_FRAC * predio.area:
                avisos.append({"tipo": "casi_todo_humedo", "pct": round(100 * humedo.area / predio.area)})
                humedo = Polygon()
    if separar_arboles:
        arboles = _solo_area(manchas(cobertura, "clase", lambda c: c == CLASE_ARBOLADO, plano, predio).difference(humedo))
    marcado = _solo_area(unary_union([make_valid(plano.a_metros(Polygon(a))) for a in excluir]).intersection(predio))
    return {"plano": plano, "predio": predio, "humedo": humedo, "arboles": arboles, "excluir": marcado,
            "avisos": avisos, **superficie_util(predio, humedo, arboles, marcado)}


def leer_dibujo(t: dict, dibujo: list[list]) -> tuple[list[Polygon] | None, str | None]:
    """Los potreros que el productor corrigio, recortados al predio. (None, motivo) si no se pueden usar."""
    potreros = []
    for anillos in dibujo:
        p = t["plano"].a_metros(Polygon(anillos[0], anillos[1:]))
        if not p.is_valid:
            return None, "potrero_cruzado"
        partes = _pedazos(p.intersection(t["predio"]))
        if not partes or max(x.area for x in partes) < PEDAZO_MIN_M2 / 4:
            return None, "potrero_muy_chico"
        potreros.append(max(partes, key=lambda x: x.area))
    for i, a in enumerate(potreros):
        for j in range(i + 1, len(potreros)):
            b = potreros[j]
            encimado = a.intersection(b).area
            if encimado > ENCIMADO_MAX_FRAC * min(a.area, b.area):
                return None, "potreros_encimados"
            if encimado > 0:
                potreros[j] = max(_pedazos(b.difference(a)), key=lambda x: x.area)
    return potreros, None


def dividir(t: dict, n: int) -> list[Polygon]:
    """Los potreros de la superficie util, numerados de norte a sur y de oeste a este."""
    n = min(TOPE_POTREROS, max(n, len(t["pedazos"])))
    salida = []
    for p, k in zip(t["pedazos"], repartir([p.area for p in t["pedazos"]], n)):
        salida += partir(p, k)
    alto = max(1.0, math.sqrt(sum(p.area for p in salida) / len(salida)))
    return sorted(salida, key=lambda p: (-round(p.centroid.y / alto), p.centroid.x))


def planificar(t: dict, potreros: list[Polygon], ocupacion_max: int, descansos: dict[str, int],
               fuentes_agua: list[dict]) -> dict:
    """Mide los potreros, reparte los dias por estacion y ubica bebederos. `descansos`: {estacion: dias}."""
    plano = t["plano"]
    potreros = compartir_postes(potreros)
    areas = [p.area for p in potreros]
    total = sum(areas)
    fuentes = [plano.a_metros(Point(f["lon"], f["lat"])) for f in fuentes_agua]
    agua = bebederos(potreros, fuentes)
    borde = t["predio"].boundary.buffer(1.0)
    cerco = unary_union([p.boundary for p in potreros]).difference(borde).length
    avisos = list(t["avisos"])
    largos = [i + 1 for i, p in enumerate(potreros) if (e := _ejes(p))[1] >= RELACION_MAX * e[2]]
    if largos:
        avisos.append({"tipo": "potrero_alargado", "potreros": largos})
    if any(b["lejos"] for b in agua):
        avisos.append({"tipo": "agua_lejos", "potreros": [j for b in agua if b["lejos"] for j in b["potreros"]],
                       "m": round(DISTANCIA_AGUA_M)})
    estaciones = {}
    for nombre, descanso in descansos.items():
        turnos = motor_pastoreo.turno(descanso, ocupacion_max, areas)
        estaciones[nombre] = {"descanso_dias": descanso, "potreros": [
            {**x, "lineas": [plano.geojson(g)["coordinates"] for g in lineas_franjas(p, x["franjas"])]}
            for p, x in zip(potreros, turnos)]}
    apartado = {k: {"ha": round(t[k].area / 1e4, 2), "geometria": plano.geojson(t[k]) if t[k].area else None}
                for k in ("humedo", "arboles", "excluir")}
    return {"disponible": True,
            "potreros": [{"numero": i + 1, "ha": round(p.area / 1e4, 2), "geometria": plano.geojson(p)}
                         for i, p in enumerate(potreros)],
            "pastoreo_ha": round(total / 1e4, 2), "sin_usar_ha": round(max(0.0, t["libre_m2"] - total) / 1e4, 2),
            "apartado": apartado, "estaciones": estaciones,
            "bebederos": [{**b, "punto": plano.a_grados(b["punto"].x, b["punto"].y)} for b in agua],
            "manguera_m": metros_manguera([b["punto"] for b in agua], fuentes), "cerco_m": round(cerco),
            "avisos": avisos, "confianza": "media", "verificar_en_terreno": list(VERIFICAR)}
