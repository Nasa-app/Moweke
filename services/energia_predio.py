"""
Mapa de energia del predio para la vista 3D: donde da mas el sol en el ano, donde caben los paneles que pide el plan de
energia (services/infra_energia.py) y donde un molino pequeno quedaria mas expuesto al viento.

Funcion pura sobre la escena de services/escena_3d.py (relieve y dosel en metros locales). Todo es un anteproyecto:
  - Sol: fraccion de la radiacion directa de cielo despejado que llega a cada punto en el ano, descontando la sombra de cerros
    y arboles (un dia por mes, cada hora). No cuenta nubes: dice donde se pierde sol por sombra, no cuanto sol hay.
  - Paneles: el bloque mas soleado del predio, sin arboles y con poca pendiente, del tamano que pide el plan (filas
    separadas para no hacerse sombra en invierno). Hacia el ecuador e inclinados como la latitud.
  - Molinos: puntos altos respecto de su entorno y la regla de la AWEA/RenewableUK para turbinas chicas: el rotor 9 m por
    sobre todo lo que haya en 150 m. El viento a esa altura se estima desde el de 10 m con una ley potencial (alfa 0,2,
    campo con arboles dispersos): es el viento regional de POWER, no una medicion en el sitio.
"""
from __future__ import annotations

import math

import numpy as np

from services.infra_arboles import posicion_solar

CELDA_SOL_MIN_M = 12.0             # el mapa de sol va mas grueso que el dosel: 140 posiciones del sol por celda
ELEVACION_MIN_GRADOS = 5.0
HORAS = tuple(range(5, 22))
ALTURA_ARBOL_MIN_M = 3.0
PENDIENTE_PANELES_MAX_PCT = 15.0
OCUPACION_SUELO = 0.5              # m2 de panel por m2 de suelo: filas separadas para no sombrearse en invierno
M2_PANEL_POR_KWP = 5.5             # el mismo de infra_energia
KWP_POR_DEFECTO = 3.0              # casa rural sin plan de energia
RENDIMIENTO_SISTEMA_FV = 0.75
DIAS_MES = (31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)
RADIO_DESPEJE_M = 150.0
DESPEJE_ROTOR_M = 9.0
TORRE_MIN_M = 12.0
TORRE_MAX_M = 30.0
RADIO_EXPOSICION_M = 300.0
SEPARACION_MOLINOS_M = 100.0
MOLINOS_MAX = 2
ALFA_CORTE = 0.2
VIENTO_POCO_MS = 4.0               # bajo esto una turbina chica casi no produce
VIENTO_BUENO_MS = 5.0
LIMITES = ["el_sol_es_de_cielo_despejado_no_cuenta_nubes",
           "los_paneles_se_calculan_con_la_radiacion_horizontal_del_plan_de_energia",
           "el_viento_a_la_altura_del_rotor_es_una_estimacion_desde_el_viento_regional_a_10_m",
           "antes_de_instalar_un_molino_medir_el_viento_en_el_sitio_al_menos_un_ano"]


def _gruesa(arboles: dict, relieve_en: callable) -> tuple[np.ndarray, np.ndarray, float, int]:
    """Dosel (maximo) y suelo (medio) en celdas de ~12 m. Devuelve (h, suelo, celda_m, factor)."""
    h = np.array(arboles["alturas"], float).reshape(arboles["ny"], arboles["nx"])
    f = max(1, int(round(CELDA_SOL_MIN_M / arboles["celda_m"])))
    ny, nx = h.shape[0] // f, h.shape[1] // f
    hg = h[:ny * f, :nx * f].reshape(ny, f, nx, f).max(axis=(1, 3))
    celda = arboles["celda_m"] * f
    jj, ii = np.meshgrid(np.arange(ny), np.arange(nx), indexing="ij")
    suelo = relieve_en(arboles["x0"] + (ii + 0.5) * celda, arboles["y0"] + (jj + 0.5) * celda)
    return hg, suelo, celda, f


def altura_relieve(relieve: dict):
    """Funcion (x, y) -> altura del suelo, bilineal, sobre la grilla del relieve de la escena."""
    a = np.array(relieve["alturas"], float).reshape(relieve["ny"], relieve["nx"])

    def en(x, y):
        fx = np.clip((np.asarray(x) - relieve["x0"]) / relieve["paso_m"], 0, relieve["nx"] - 1.0001)
        fy = np.clip((np.asarray(y) - relieve["y0"]) / relieve["paso_m"], 0, relieve["ny"] - 1.0001)
        i, j = np.floor(fx).astype(int), np.floor(fy).astype(int)
        tx, ty = fx - i, fy - j
        return (a[j, i] * (1 - tx) * (1 - ty) + a[j, i + 1] * tx * (1 - ty) + a[j + 1, i] * (1 - tx) * ty
                + a[j + 1, i + 1] * tx * ty)
    return en


def al_sol(suelo: np.ndarray, h: np.ndarray, celda: float, azimut: float, elevacion: float) -> np.ndarray:
    """True donde el sol llega directo: el rayo hacia el sol no topa con cerro ni arbol. Filas desde el sur."""
    ny, nx = suelo.shape
    tope = suelo + h
    libre = h < ALTURA_ARBOL_MIN_M
    if elevacion <= 0:
        return np.zeros_like(libre)
    tan = math.tan(math.radians(elevacion))
    di, dj = math.sin(math.radians(azimut)), math.cos(math.radians(azimut))
    jj, ii = np.indices((ny, nx))
    dmax = min(int(math.ceil((tope.max() - suelo.min()) / (tan * celda))), int(math.hypot(nx, ny)) + 1)
    for d in range(1, dmax + 1):
        i2, j2 = np.rint(ii + di * d).astype(int), np.rint(jj + dj * d).astype(int)
        dentro = (i2 >= 0) & (i2 < nx) & (j2 >= 0) & (j2 < ny)
        if not dentro.any():
            break
        obst = np.zeros_like(libre)
        obst[dentro] = tope[j2[dentro], i2[dentro]] > suelo[dentro] + d * celda * tan
        libre &= ~obst
    return libre


def fraccion_sol(suelo: np.ndarray, h: np.ndarray, celda: float, lat: float, lon: float) -> np.ndarray:
    """Fraccion (0 a 1) de la radiacion directa de cielo despejado del ano que llega a cada celda: el dia 15 de cada mes,
    cada hora solar, pesando cada hora por el seno de la elevacion del sol."""
    total = np.zeros(suelo.shape)
    peso = 0.0
    for mes in range(1, 13):
        for hora in HORAS:
            s = posicion_solar(lat, lon, mes, 15, float(hora), lon / 15.0)     # hora solar: el desfase es la longitud
            if s["elevacion"] < ELEVACION_MIN_GRADOS:
                continue
            w = math.sin(math.radians(s["elevacion"])) * DIAS_MES[mes - 1]
            total += w * al_sol(suelo, h, celda, s["azimut"], s["elevacion"])
            peso += w
    return total / peso if peso else total


def _ventana(m: np.ndarray, k: int, fn) -> np.ndarray:
    """fn (np.minimum o np.add) sobre cada ventana de k x k celdas; resultado indexado por la esquina suroeste."""
    ny, nx = m.shape[0] - k + 1, m.shape[1] - k + 1
    if ny <= 0 or nx <= 0:
        return np.zeros((0, 0))
    out = m[:ny, :nx].astype(float).copy()
    for a in range(k):
        for b in range(k):
            if a or b:
                out = fn(out, m[a:a + ny, b:b + nx])
    return out


def _maximo_en_radio(m: np.ndarray, r: int) -> np.ndarray:
    p = np.pad(m, r, mode="edge")
    out = m.copy()
    for a in range(-r, r + 1):
        for b in range(-r, r + 1):
            if a * a + b * b <= r * r:
                out = np.maximum(out, p[r + a:r + a + m.shape[0], r + b:r + b + m.shape[1]])
    return out


def _media_en_radio(m: np.ndarray, r: int) -> np.ndarray:
    p = np.pad(m, r, mode="edge")
    s = np.pad(np.cumsum(np.cumsum(p, 0), 1), ((1, 0), (1, 0)))
    k = 2 * r + 1
    return (s[k:, k:] - s[:-k, k:] - s[k:, :-k] + s[:-k, :-k]) / (k * k)


def _en_poligono(x: np.ndarray, y: np.ndarray, anillo) -> np.ndarray:
    dentro = np.zeros(x.shape, bool)
    for (x1, y1), (x2, y2) in zip(anillo, anillo[1:] + anillo[:1]):
        cruza = (y1 > y) != (y2 > y)
        with np.errstate(divide="ignore", invalid="ignore"):
            xc = (x2 - x1) * (y - y1) / (y2 - y1) + x1
        dentro ^= cruza & (x < xc)
    return dentro


def paneles(sol: np.ndarray, apto: np.ndarray, celda: float, x0: float, y0: float, kwp: float, kwh_por_kwp_ano: float | None,
            lat: float) -> dict:
    """El bloque cuadrado mas soleado donde caben los paneles. Sin bloque entero apto: el mas soleado aunque no quepa."""
    area_panel = kwp * M2_PANEL_POR_KWP
    lado = math.sqrt(area_panel / OCUPACION_SUELO)
    k = max(1, int(math.ceil(lado / celda)))
    if not apto.any():
        return {"disponible": False, "motivo": "sin_suelo_apto"}
    todo_apto = _ventana(apto.astype(float), k, np.minimum)
    suma = _ventana(np.where(apto, sol, 0.0), k, np.add)
    if suma.size == 0:
        return {"disponible": False, "motivo": "predio_chico"}
    cabe = todo_apto >= 1
    # A igual sol, el bloque mas cerca del centro del predio (y de la casa, que suele estar adentro): no en un rincon.
    jj, ii = np.indices(suma.shape)
    cj, ci = np.argwhere(apto).mean(axis=0) - (k - 1) / 2
    cercania = np.hypot(jj - cj, ii - ci) / max(suma.shape) * 0.01 * k * k
    puntaje = (np.where(cabe, suma, suma - 1e6) if cabe.any() else suma) - cercania
    j, i = np.unravel_index(int(np.argmax(puntaje)), puntaje.shape)
    bloque_sol = float(suma[j, i] / (k * k)) if cabe.any() else float(sol[j:j + k, i:i + k][apto[j:j + k, i:i + k]].mean())
    r = {"disponible": True, "kwp": round(kwp, 2), "area_paneles_m2": round(area_panel, 1),
         "centro": [round(float(x0 + (i + k / 2) * celda), 1), round(float(y0 + (j + k / 2) * celda), 1)], "lado_m": round(lado, 1),
         "mirando_a": "norte" if lat < 0 else "sur", "inclinacion_grados": round(min(abs(lat), 60.0)),
         "sol_pct": round(100 * bloque_sol), "cabe_entero": bool(cabe.any())}
    if kwh_por_kwp_ano:
        r["kwh_ano"] = round(kwp * kwh_por_kwp_ano * bloque_sol)
    return r


def molinos(suelo: np.ndarray, h: np.ndarray, apto: np.ndarray, celda: float, x0: float, y0: float,
            viento_mensual: list | None) -> dict:
    """Hasta dos sitios altos y despejados para molinos chicos, con la torre que pide la regla de los 9 m en 150 m."""
    if not viento_mensual or not any(viento_mensual):
        return {"disponible": False, "motivo": "sin_viento"}
    tope = suelo + np.where(h >= ALTURA_ARBOL_MIN_M, h, 0.0)
    obst = _maximo_en_radio(tope, max(1, int(round(RADIO_DESPEJE_M / celda)))) - suelo
    torre = np.maximum(TORRE_MIN_M, obst + DESPEJE_ROTOR_M)
    exposicion = suelo - _media_en_radio(suelo, max(1, int(round(RADIO_EXPOSICION_M / celda))))
    puntaje = np.where(apto & (torre <= TORRE_MAX_M), exposicion - 0.5 * (torre - TORRE_MIN_M), -np.inf)
    v10 = float(np.mean([m["velocidad_media_ms"] for m in viento_mensual if m]))
    sitios = []
    for idx in np.argsort(puntaje, axis=None)[::-1]:
        j, i = np.unravel_index(int(idx), puntaje.shape)
        if not np.isfinite(puntaje[j, i]) or len(sitios) == MOLINOS_MAX:
            break
        x, y = float(x0 + (i + 0.5) * celda), float(y0 + (j + 0.5) * celda)
        if any(math.hypot(x - s["punto"][0], y - s["punto"][1]) < SEPARACION_MOLINOS_M for s in sitios):
            continue
        t = float(math.ceil(torre[j, i]))
        vb = v10 * (t / 10.0) ** ALFA_CORTE
        sitios.append({"punto": [round(x, 1), round(y, 1)], "torre_m": t, "sobre_el_entorno_m": round(float(exposicion[j, i]), 1),
                       "viento_rotor_ms": round(vb, 1)})
    if not sitios:
        return {"disponible": False, "motivo": "sin_sitio_despejado"}
    mejor = max(s["viento_rotor_ms"] for s in sitios)
    veredicto = "poco_viento" if mejor < VIENTO_POCO_MS else "justo" if mejor < VIENTO_BUENO_MS else "bueno"
    return {"disponible": True, "sitios": sitios, "viento_10m_ms": round(v10, 1), "veredicto": veredicto}


def planificar(*, escena: dict, lat: float, lon: float, kwp: float | None, kwh_por_kwp_ano: float | None) -> dict:
    """Mapa de sol, bloque de paneles y sitios de molino de la escena. Sin arboles en la escena se toma dosel 0."""
    r, a = escena["relieve"], escena.get("arboles")
    if a is None:
        celda = max(r["paso_m"], CELDA_SOL_MIN_M)
        nx, ny = int((r["nx"] - 1) * r["paso_m"] / celda), int((r["ny"] - 1) * r["paso_m"] / celda)
        a = {"nx": nx, "ny": ny, "x0": r["x0"], "y0": r["y0"], "celda_m": celda, "alturas": [0] * (nx * ny)}
    en = altura_relieve(r)
    h, suelo, celda, _ = _gruesa(a, en)
    x0, y0 = a["x0"], a["y0"]
    sol = fraccion_sol(suelo, h, celda, lat, lon)
    jj, ii = np.indices(h.shape)
    xs, ys = x0 + (ii + 0.5) * celda, y0 + (jj + 0.5) * celda
    predio = _en_poligono(xs, ys, [tuple(p) for p in escena["perimetro"][:-1]])
    gy, gx = np.gradient(suelo, celda)
    pendiente = 100 * np.hypot(gx, gy)
    sin_arbol = (h < ALTURA_ARBOL_MIN_M) & (_maximo_en_radio(h, 1) < ALTURA_ARBOL_MIN_M)
    apto_paneles = predio & sin_arbol & (pendiente <= PENDIENTE_PANELES_MAX_PCT)
    sol_predio = sol[predio & (h < ALTURA_ARBOL_MIN_M)]
    return {"disponible": True,
            "sol": {"nx": int(h.shape[1]), "ny": int(h.shape[0]), "x0": x0, "y0": y0, "celda_m": round(celda, 2),
                    "pct": [int(round(100 * v)) for v in sol.ravel()],
                    "pct_medio_predio": int(round(100 * float(sol_predio.mean()))) if sol_predio.size else None},
            "paneles": paneles(sol, apto_paneles, celda, x0, y0, kwp or KWP_POR_DEFECTO, kwh_por_kwp_ano, lat)
            | {"kwp_origen": "plan_de_energia" if kwp else "por_defecto"},
            "molinos": molinos(suelo, h, predio & sin_arbol, celda, x0, y0, escena.get("viento_mensual")),
            "limites": LIMITES}


def kwh_por_kwp_ano(ghi_mensual: list | None) -> float | None:
    """Lo mismo que infra_energia: kWh al ano por kWp sobre la horizontal."""
    if not ghi_mensual or len(ghi_mensual) != 12 or not all(isinstance(g, (int, float)) and g > 0 for g in ghi_mensual):
        return None
    return sum(g * d * RENDIMIENTO_SISTEMA_FV for g, d in zip(ghi_mensual, DIAS_MES))
