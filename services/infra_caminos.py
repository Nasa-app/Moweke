"""
Planificar infraestructura -- caminos. Ruta de menor costo entre el acceso, la casa, los corrales, el estanque y los
potreros, sobre el DEM Copernicus GLO-30 de 30 m (services/cliente_dem.py), con el HAND (cliente_hand.py) y la cobertura
ESA WorldCover (cliente_worldcover.py) como obstaculos.

Funcion pura: recibe las grillas ya leidas. Reglas del diseno (criterio, no medidas del predio):
  - pendiente de la ruta hasta 8 %: costo base; entre 8 y 12 %: solo en tramos cortos (se penaliza y, si un tramo pasa de
    TRAMO_CORTO_M, se avisa); sobre 12 %: en zigzag (la ruta efectiva se alarga en pendiente / 12);
  - se evita lo que tenga HAND bajo 2 m, el arbolado, los cultivos y lo que el productor marque; si no queda otra,
    cruza y lo declara.
A 30 m el DEM no resuelve zanjas ni cortes; el error vertical del GLO-30 mueve la pendiente de celda a celda, de modo
que el trazado es un anteproyecto que se replantea en terreno. Nunca entrega confianza alta.
"""
from __future__ import annotations

import heapq
import math

import numpy as np
from rasterio.transform import rowcol, xy

PENDIENTE_LLANA_MAX_PCT = 8.0
PENDIENTE_MODERADA_MAX_PCT = 12.0
TRAMO_CORTO_M = 100.0
MULT_MODERADA = 3.0
MULT_ZIGZAG = 4.0                      # por cada multiplo de 12 % sobre el limite
HAND_ANEGABLE_M = 2.0
MULT_ANEGABLE = 200.0
MULT_ARBOLADO = 30.0
MULT_CULTIVO = 30.0
MULT_EVITAR = 30.0
MULT_AGUA = 500.0
CLASE_ARBOLADO, CLASE_CULTIVO, CLASE_AGUA = 10, 40, 80   # ESA WorldCover
CUNETA_MIN_PCT = 3.0                   # desde aca el agua corre por el camino: cuneta y descargas
ARCILLA_RIPIO_PCT = 30.0
LLUVIA_SIN_PASO_MM = 150.0             # mes con tanta lluvia mediana: el camino de arcilla sin ripio no se transita
ANCHO_CAMINO_M = 3.5
ESPESOR_RIPIO_M = 0.15
LADERA_MIN_PCT = 8.0                   # pendiente del terreno desde la que cuenta la orientacion
SOMBRA_GRADOS = 45.0                   # +- desde el polo en el que la ladera recibe menos sol
SNAP_MAX_M = 60.0
CELDAS_MIN = 20
SUAVIZADO = 3                          # promedio movil 3 x 3: el ruido del GLO-30 (metros) arruina pendientes de 30 m
DEDUP_CRUCE_M = 20.0
HA_MIN_CONFIABLE = 2.0

VECINOS = ((-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1))

LEY_20283_ART_5 = {"norma": "Ley 20283", "norma_id": "cl/bcn/274894", "unidad_id": "cl/bcn/274894/8676415",
                   "fuente": "LeyChile (BCN)", "leida": "2026-12-16",
                   "huella_version": "286ec5b534e7992ca2730f426d901dbf02ea8591bb7f83a96af438ef45c71be6",
                   "extracto": "Toda acción de corta de bosque nativo, cualquiera sea el tipo de terreno en que éste se "
                               "encuentre, deberá hacerse previo plan de manejo aprobado por la Corporación"}
BOSQUE_DEFINICION = ("Bosque (art. 2): al menos 5.000 m², ancho mínimo de 40 m y copa sobre 25 % de la superficie "
                     "(10 % en condiciones áridas y semiáridas). Bosque nativo de conservación y protección: pendiente "
                     "de 45 % o más, suelos frágiles o a menos de 200 m de cursos de agua. WorldCover no distingue "
                     "nativo de plantación ni mide copa: confirma en terreno si hay bosque en el sentido legal.")


def _metros_por_celda(transform, lat: float) -> tuple[float, float]:
    dx = abs(transform.a) * 111_320 * math.cos(math.radians(lat))
    dy = abs(transform.e) * 110_540
    return dx, dy


def suavizar(z: np.ndarray, dentro: np.ndarray) -> np.ndarray:
    """Promedio 3 x 3 de las celdas validas vecinas (el borde del predio usa lo que tiene)."""
    valido = np.isfinite(z) & (z > -100)
    base = np.where(valido, z, 0.0)
    suma = np.zeros_like(base)
    n = np.zeros_like(base)
    for df in (-1, 0, 1):
        for dc in (-1, 0, 1):
            suma += np.roll(np.roll(base, df, 0), dc, 1)
            n += np.roll(np.roll(valido.astype(float), df, 0), dc, 1)
    return np.where(n > 0, suma / np.maximum(n, 1), np.nan)


def remuestrear(baldosas: list[dict], clave: str, transform, forma: tuple[int, int], vacio: float) -> np.ndarray:
    """Lleva una o varias grillas (HAND, cobertura) a la grilla del DEM: el valor de la celda de la fuente que contiene
    el centro de cada celda del DEM (vecino mas cercano). Donde la fuente no llega queda `vacio`."""
    salida = np.full(forma, vacio, dtype=float)
    filas, cols = np.indices(forma)
    lon, lat = xy(transform, filas.ravel(), cols.ravel())
    lon, lat = np.asarray(lon), np.asarray(lat)
    for b in baldosas:
        datos = b[clave]
        f, c = rowcol(b["transform"], lon, lat)
        f, c = np.asarray(f), np.asarray(c)
        ok = (f >= 0) & (f < datos.shape[0]) & (c >= 0) & (c < datos.shape[1])
        salida.ravel()[ok] = datos[f[ok], c[ok]]
    return salida


def multiplicadores(forma: tuple[int, int], hand: np.ndarray | None, clase: np.ndarray | None,
                    evitar: np.ndarray | None) -> tuple[np.ndarray, dict[str, np.ndarray]]:
    """Costo por celda segun lo que hay y marcas booleanas de cada obstaculo."""
    mult = np.ones(forma)
    marcas = {k: np.zeros(forma, bool) for k in ("anegable", "arbolado", "cultivo", "agua", "evitar")}
    if hand is not None:
        marcas["anegable"] = np.isfinite(hand) & (hand < HAND_ANEGABLE_M)
        mult = np.where(marcas["anegable"], mult * MULT_ANEGABLE, mult)
    if clase is not None:
        marcas["arbolado"], marcas["cultivo"], marcas["agua"] = (clase == CLASE_ARBOLADO), (clase == CLASE_CULTIVO), (clase == CLASE_AGUA)
        mult = np.where(marcas["arbolado"], mult * MULT_ARBOLADO, mult)
        mult = np.where(marcas["cultivo"], mult * MULT_CULTIVO, mult)
        mult = np.where(marcas["agua"], mult * MULT_AGUA, mult)
    if evitar is not None:
        marcas["evitar"] = evitar.astype(bool)
        mult = np.where(marcas["evitar"], mult * MULT_EVITAR, mult)
    return mult, marcas


def mult_pendiente(pct: float) -> float:
    if pct <= PENDIENTE_LLANA_MAX_PCT:
        return 1.0
    if pct <= PENDIENTE_MODERADA_MAX_PCT:
        return MULT_MODERADA
    return MULT_ZIGZAG * pct / PENDIENTE_MODERADA_MAX_PCT


def _dijkstra(z: np.ndarray, dentro: np.ndarray, mult: np.ndarray, dx: float, dy: float, origen: tuple[int, int],
              destinos: set[tuple[int, int]]) -> tuple[dict, dict]:
    """Costos y predecesores desde `origen`; se detiene al sacar de la cola todos los `destinos`."""
    filas, cols = z.shape
    dist = {origen: 0.0}
    prev: dict = {}
    cola = [(0.0, origen)]
    pendientes = set(destinos) - {origen}
    hecho = set()
    while cola and pendientes:
        costo, (f, c) = heapq.heappop(cola)
        if (f, c) in hecho:
            continue
        hecho.add((f, c))
        pendientes.discard((f, c))
        for df, dc in VECINOS:
            g, h = f + df, c + dc
            if not (0 <= g < filas and 0 <= h < cols) or not dentro[g, h] or (g, h) in hecho:
                continue
            largo = math.hypot(df * dy, dc * dx)
            pct = abs(z[g, h] - z[f, c]) / largo * 100
            nuevo = costo + largo * mult_pendiente(pct) * mult[g, h]
            if nuevo < dist.get((g, h), math.inf):
                dist[(g, h)] = nuevo
                prev[(g, h)] = (f, c)
                heapq.heappush(cola, (nuevo, (g, h)))
    return dist, prev


def _camino(prev: dict, origen: tuple[int, int], destino: tuple[int, int]) -> list[tuple[int, int]]:
    ruta = [destino]
    while ruta[-1] != origen:
        ruta.append(prev[ruta[-1]])
    return ruta[::-1]


def _vecina_dentro(dentro: np.ndarray, f: int, c: int, dx: float, dy: float) -> tuple[tuple[int, int], float] | None:
    """La celda del predio mas cercana a (f, c) y su distancia en metros."""
    fs, cs = np.nonzero(dentro)
    if not len(fs):
        return None
    d = np.hypot((fs - f) * dy, (cs - c) * dx)
    i = int(np.argmin(d))
    return (int(fs[i]), int(cs[i])), float(d[i])


def _cruce(a, b, p, q):
    """Interseccion de los segmentos ab y pq (planos, en metros) o None."""
    r, s = (b[0] - a[0], b[1] - a[1]), (q[0] - p[0], q[1] - p[1])
    den = r[0] * s[1] - r[1] * s[0]
    if abs(den) < 1e-12:
        return None
    t = ((p[0] - a[0]) * s[1] - (p[1] - a[1]) * s[0]) / den
    u = ((p[0] - a[0]) * r[1] - (p[1] - a[1]) * r[0]) / den
    return (a[0] + t * r[0], a[1] + t * r[1]) if 0 <= t <= 1 and 0 <= u <= 1 else None


def lluvia_mensual_mediana(historia: dict) -> list[float] | None:
    """Mediana por mes (enero a diciembre) de la lluvia mensual de la serie del predio ({ano: DataFrame con 'lluvia'})."""
    if len(historia) < 5:
        return None
    por_anio = [d["lluvia"].groupby(d.index.month).sum().reindex(range(1, 13), fill_value=0.0).to_numpy(float)
                for d in historia.values()]
    return [round(float(v), 1) for v in np.median(np.vstack(por_anio), axis=0)]


def meses_sin_paso(lluvia_mensual_mm: list[float] | None, arcilla_pct: float | None) -> dict:
    if not lluvia_mensual_mm:
        return {"disponible": False, "motivo": "sin_lluvia"}
    lluviosos = [m + 1 for m, v in enumerate(lluvia_mensual_mm) if v >= LLUVIA_SIN_PASO_MM]
    arcilloso = arcilla_pct is not None and arcilla_pct > ARCILLA_RIPIO_PCT
    return {"disponible": True, "meses_lluviosos": lluviosos, "sin_paso_sin_ripio": lluviosos if arcilloso else [],
            "criterio": f"lluvia mensual mediana desde {LLUVIA_SIN_PASO_MM:g} mm y arcilla sobre {ARCILLA_RIPIO_PCT:g} %",
            "textura_conocida": arcilla_pct is not None}


def _tramos(pasos: list[dict]) -> list[dict]:
    """Agrupa pasos consecutivos por clase de pendiente."""
    tramos: list[dict] = []
    for p in pasos:
        if not tramos or tramos[-1]["tipo"] != p["tipo"]:
            tramos.append({"tipo": p["tipo"], "largo_m": 0.0, "_pend": 0.0, "marcas": set(), "desde_m": p["acum"]})
        t = tramos[-1]
        t["largo_m"] += p["largo"]
        t["_pend"] += p["pct"] * p["largo"]
        t["marcas"] |= p["marcas"]
    salida, acum = [], 0.0
    for t in tramos:
        t["pendiente_media_pct"] = round(t.pop("_pend") / t["largo_m"], 1)
        t["largo_m"] = round(t["largo_m"])
        t["desde_m"] = round(acum)
        acum += t["largo_m"]
        t["marcas"] = sorted(t["marcas"])
        if t["tipo"] == "moderada" and t["largo_m"] > TRAMO_CORTO_M:
            t["marcas"].append("tramo_largo_en_8_12")
        salida.append(t)
    return salida


def _analizar_ruta(ruta, z, dx, dy, transform, lat, marcas, forma_terreno, arcilla_pct, lineas_m, lat0, lon0) -> dict:
    """Largos, pendientes, tramos y obras de una ruta (lista de celdas)."""
    gy, gx = forma_terreno
    pasos, acum, cruces = [], 0.0, []
    puntos = []
    for (f0, c0), (f1, c1) in zip(ruta, ruta[1:]):
        largo = math.hypot((f1 - f0) * dy, (c1 - c0) * dx)
        pct = abs(z[f1, c1] - z[f0, c0]) / largo * 100
        tipo = "llana" if pct <= PENDIENTE_LLANA_MAX_PCT else "moderada" if pct <= PENDIENTE_MODERADA_MAX_PCT else "zigzag"
        m = set()
        for nombre in ("anegable", "arbolado", "cultivo", "agua", "evitar"):
            if marcas[nombre][f1, c1]:
                m.add(nombre)
        if pct >= CUNETA_MIN_PCT:
            m.add("cuneta")
        if arcilla_pct is not None and arcilla_pct > ARCILLA_RIPIO_PCT:
            m.add("ripio_arcilla")
        terreno_pct = math.hypot(gx[f1, c1], gy[f1, c1]) * 100
        if terreno_pct >= LADERA_MIN_PCT:
            # direccion hacia la que cae la ladera (este, norte); sombra: cae hacia el polo
            este, norte = -gx[f1, c1], gy[f1, c1]      # las filas crecen hacia el sur: dz/dnorte = -gy
            hacia_polo = -norte if lat < 0 else norte
            ang = math.degrees(math.acos(max(-1.0, min(1.0, hacia_polo / math.hypot(este, norte))))) if (este or norte) else 90.0
            if ang <= SOMBRA_GRADOS:
                m.add("ladera_sombra")
        pasos.append({"largo": largo, "pct": pct, "tipo": tipo, "marcas": m, "acum": acum})
        acum += largo
    for c in ruta:
        lon, la = xy(transform, c[0], c[1])
        puntos.append((float(lon), float(la)))
    plano = [((lo - lon0) * 111_320 * math.cos(math.radians(lat0)), (la - lat0) * 110_540) for lo, la in puntos]
    for a, b in zip(plano, plano[1:]):
        for ln in lineas_m:
            p = _cruce(a, b, ln["a"], ln["b"])
            if p and all(math.hypot(p[0] - q[0], p[1] - q[1]) > DEDUP_CRUCE_M for q, _ in cruces):
                cruces.append((p, ln["celdas"]))
    inv = lambda p: [round(lon0 + p[0] / (111_320 * math.cos(math.radians(lat0))), 6), round(lat0 + p[1] / 110_540, 6)]
    largo_total = sum(p["largo"] for p in pasos)
    extra_zigzag = sum(p["largo"] * (p["pct"] / PENDIENTE_MODERADA_MAX_PCT - 1) for p in pasos if p["tipo"] == "zigzag")
    por = lambda marca: sum(p["largo"] for p in pasos if marca in p["marcas"])
    return {"longitud_m": round(largo_total), "longitud_con_zigzag_m": round(largo_total + extra_zigzag),
            "desnivel_m": round(float(abs(z[ruta[-1]] - z[ruta[0]])), 1),
            "geometria": {"type": "LineString", "coordinates": [[round(lo, 6), round(la, 6)] for lo, la in puntos]},
            "tramos": _tramos(pasos),
            "obras": {"alcantarillas": [{"punto": inv(p), "celdas_aguas_arriba": n} for p, n in cruces],
                      "cuneta_m": round(por("cuneta")),
                      "ripio_m": round(por("ripio_arcilla")),
                      "ripio_m3": round(por("ripio_arcilla") * ANCHO_CAMINO_M * ESPESOR_RIPIO_M),
                      "zigzag_m": round(sum(p["largo"] for p in pasos if p["tipo"] == "zigzag")),
                      "ladera_sombra_m": round(por("ladera_sombra"))},
            "cruza": {k: round(por(k)) for k in ("anegable", "arbolado", "cultivo", "agua", "evitar") if por(k) > 0}}


def planificar(*, z: np.ndarray, dentro: np.ndarray, transform, lat: float, hectareas: float, puntos: list[dict],
               hand: np.ndarray | None = None, clase: np.ndarray | None = None, evitar: np.ndarray | None = None,
               arcilla_pct: float | None = None, lluvia_mensual_mm: list[float] | None = None,
               lineas: list[dict] | None = None) -> dict:
    """Red de caminos entre `puntos` ([{nombre, tipo, lon, lat}], exactamente un 'acceso'). Todas las grillas tienen la forma de
    `z` (el DEM) y `dentro` marca las celdas del predio. Une los puntos con el arbol de menor costo total desde el acceso."""
    if int(dentro.sum()) < CELDAS_MIN:
        return {"disponible": False, "motivo": "predio_muy_chico", "celdas": int(dentro.sum()), "minimo": CELDAS_MIN}
    dx, dy = _metros_por_celda(transform, lat)
    zs = suavizar(np.where(dentro, z, np.nan), dentro)
    dentro = dentro & np.isfinite(zs)
    gy, gx = np.gradient(np.nan_to_num(zs, nan=float(np.nanmean(zs))), dy, dx)
    mult, marcas = multiplicadores(z.shape, hand, clase, evitar)
    celdas = {}
    for p in puntos:
        f, c = rowcol(transform, p["lon"], p["lat"])
        f, c = int(f), int(c)
        cerca = _vecina_dentro(dentro, f, c, dx, dy)
        if cerca is None or cerca[1] > SNAP_MAX_M:
            return {"disponible": False, "motivo": "punto_fuera_del_predio", "punto": p["nombre"]}
        celdas[p["nombre"]] = cerca[0]
    nombres = [p["nombre"] for p in puntos]
    acceso = next(p["nombre"] for p in puntos if p["tipo"] == "acceso")
    # costos entre todos los pares (Dijkstra desde cada punto)
    prevs, costos = {}, {}
    for n in nombres:
        d, pr = _dijkstra(zs, dentro, mult, dx, dy, celdas[n], {celdas[m] for m in nombres})
        prevs[n], costos[n] = pr, d
    # arbol de menor costo desde el acceso (Prim)
    en_arbol, aristas = {acceso}, []
    while len(en_arbol) < len(nombres):
        mejor = min(((costos[a].get(celdas[b], math.inf), a, b) for a in en_arbol for b in nombres if b not in en_arbol))
        if mejor[0] == math.inf:
            return {"disponible": False, "motivo": "sin_ruta", "punto": mejor[2]}
        aristas.append(mejor[1:])
        en_arbol.add(mejor[2])
    lon0, lat0 = (float(v) for v in xy(transform, *np.argwhere(dentro).mean(axis=0)))
    lineas_m = [{"a": ((l["desde"][0] - lon0) * 111_320 * math.cos(math.radians(lat0)), (l["desde"][1] - lat0) * 110_540),
                 "b": ((l["hasta"][0] - lon0) * 111_320 * math.cos(math.radians(lat0)), (l["hasta"][1] - lat0) * 110_540),
                 "celdas": l.get("celdas")} for l in (lineas or [])]
    rutas = []
    for a, b in aristas:
        ruta = _camino(prevs[a], celdas[a], celdas[b])
        if len(ruta) < 2:
            continue
        r = _analizar_ruta(ruta, zs, dx, dy, transform, lat, marcas, (gy, gx), arcilla_pct, lineas_m, lat0, lon0)
        r.update({"desde": a, "hasta": b, "costo": round(costos[a][celdas[b]])})
        r["confianza"] = "baja" if hectareas < HA_MIN_CONFIABLE else "media"
        r["verificar_en_terreno"] = _verificar(r)
        rutas.append(r)
    total = sum(r["longitud_m"] for r in rutas)
    bosque_m = sum(r["cruza"].get("arbolado", 0) for r in rutas)
    return {"disponible": True, "resolucion_m": round((dx + dy) / 2), "rutas": rutas, "longitud_total_m": total,
            "ripio_m3": sum(r["obras"]["ripio_m3"] for r in rutas),
            "alcantarillas": sum(len(r["obras"]["alcantarillas"]) for r in rutas),
            "meses": meses_sin_paso(lluvia_mensual_mm, arcilla_pct),
            "bosque": {"cruza_arbolado_m": bosque_m, "cobertura_leida": clase is not None, "cita": LEY_20283_ART_5,
                       "definicion": BOSQUE_DEFINICION},
            "supuestos": ["dem_glo30_suavizado_3x3", "pendiente_de_celda_a_celda_a_30_m", "textura_de_suelo_unica_del_predio"],
            "reglas": {"llana_hasta_pct": PENDIENTE_LLANA_MAX_PCT, "moderada_hasta_pct": PENDIENTE_MODERADA_MAX_PCT,
                       "tramo_corto_m": TRAMO_CORTO_M, "hand_anegable_m": HAND_ANEGABLE_M}}


def _verificar(r: dict) -> list[str]:
    v = ["replanteo_con_gps_y_nivel_la_pendiente_a_30_m_es_aproximada", "capacidad_de_soporte_del_suelo"]
    if r["obras"]["alcantarillas"]:
        v.append("cruces_de_agua_diametro_de_alcantarilla_con_el_caudal_real")
    if r["obras"]["zigzag_m"]:
        v.append("trazado_en_zigzag_curvas_y_radio_de_giro_del_vehiculo")
    if "arbolado" in r["cruza"]:
        v.append("si_el_arbolado_es_bosque_nativo_plan_de_manejo_aprobado_antes_de_cortar")
    if "anegable" in r["cruza"]:
        v.append("cruce_de_zona_baja_anegable_alternativa_o_terraplen")
    if any("tramo_largo_en_8_12" in t["marcas"] for t in r["tramos"]):
        v.append("tramo_largo_con_pendiente_entre_8_y_12_por_ciento")
    if r["obras"]["ladera_sombra_m"]:
        v.append("hielo_y_humedad_en_laderas_de_sombra_en_invierno")
    return v
