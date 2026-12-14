"""
Trazado del canal de desague segun la pendiente del predio.

El canal va por el borde bajo del predio, cruzando la pendiente, y sale por su punto mas bajo. Hacia donde cae el
terreno sale de un plano ajustado (minimos cuadrados) a las celdas del DEM Copernicus de 30 m dentro del poligono
(services/cliente_dem.py). El plano promedia el ruido de celda a celda, pero solo es confiable si el desnivel que
predice a lo ancho del predio supera el error vertical del DEM: en predios chicos o planos se le pide al productor
que marque el punto bajo en el mapa.
"""
from __future__ import annotations

import math

import numpy as np
from rasterio.features import geometry_mask
from rasterio.transform import xy

HA_MIN_DEM = 2.0            # bajo esto una celda de 30 m cubre demasiado del predio
ERROR_DEM_M = 2.0           # error vertical tipico del GLO-30 en terreno abierto
CELDAS_MIN = 9
FRENTE_MIN = 0.5            # un borde mira hacia abajo si cos(normal, bajada) >= 0,5 (60 grados)
PENDIENTE_CANAL_MIN_PCT = 0.2
PENDIENTE_CANAL_DEFECTO_PCT = 0.3
RUMBOS = ["norte", "noreste", "este", "sureste", "sur", "suroeste", "oeste", "noroeste"]


def _a_metros(lon: np.ndarray, lat: np.ndarray, lon0: float, lat0: float) -> tuple[np.ndarray, np.ndarray]:
    return (lon - lon0) * 111_320 * math.cos(math.radians(lat0)), (lat - lat0) * 110_540


def _anillo(poligono: dict) -> np.ndarray:
    coords = poligono["coordinates"][0] if poligono["type"] == "Polygon" else poligono["coordinates"][0][0]
    a = np.array(coords, float)
    return a[:-1] if np.allclose(a[0], a[-1]) else a


def rumbo(este: float, norte: float) -> str:
    grados = (math.degrees(math.atan2(este, norte)) + 360) % 360
    return RUMBOS[int((grados + 22.5) // 45) % 8]


def plano(baldosas: list[dict], poligono: dict, hectareas: float) -> dict:
    """Pendiente media del terreno (%) y direccion de bajada (vector unitario este, norte) de las celdas del predio."""
    anillo = _anillo(poligono)
    lon0, lat0 = anillo[:, 0].mean(), anillo[:, 1].mean()
    xs, ys, zs = [], [], []
    for b in baldosas:
        z = b["altitud"]
        dentro = ~geometry_mask([poligono], out_shape=z.shape, transform=b["transform"], all_touched=True)
        filas, cols = np.nonzero(dentro & np.isfinite(z) & (z > -100))
        if not len(filas):
            continue
        lon, lat = xy(b["transform"], filas, cols)
        x, y = _a_metros(np.asarray(lon), np.asarray(lat), lon0, lat0)
        xs.append(x); ys.append(y); zs.append(z[filas, cols])
    if not xs or sum(len(x) for x in xs) < 3:
        return {"confiable": False, "motivo": "sin_dem"}
    x, y, z = np.concatenate(xs), np.concatenate(ys), np.concatenate(zs)
    a = np.column_stack([np.ones_like(x), x, y])
    (c0, gx, gy), *_ = np.linalg.lstsq(a, z, rcond=None)
    pendiente = math.hypot(gx, gy)
    ax, ay = _a_metros(anillo[:, 0], anillo[:, 1], lon0, lat0)
    if pendiente > 0:
        bx, by = -gx / pendiente, -gy / pendiente
        largo_bajada = float((ax * bx + ay * by).max() - (ax * bx + ay * by).min())
    else:
        bx, by, largo_bajada = 0.0, 0.0, 0.0
    desnivel = pendiente * largo_bajada
    motivo = ("predio_chico" if hectareas < HA_MIN_DEM else "pocas_celdas" if len(z) < CELDAS_MIN
              else "muy_plano" if desnivel < ERROR_DEM_M else None)
    return {"confiable": motivo is None, "motivo": motivo, "pendiente_pct": round(float(100 * pendiente), 2),
            "bajada": [round(float(bx), 4), round(float(by), 4)], "rumbo": rumbo(bx, by) if pendiente > 0 else None,
            "desnivel_m": round(float(desnivel), 1), "celdas": int(len(z))}


def trazar(poligono: dict, bajada: tuple[float, float], pendiente_pct: float | None = None) -> dict:
    """Bordes del poligono que miran hacia la bajada: por ahi va el canal. La salida es su extremo mas bajo y la
    pendiente del canal es la del terreno a lo largo de esos bordes (minimo 0,2 %; sin dato, 0,3 %)."""
    anillo = _anillo(poligono)
    lon0, lat0 = anillo[:, 0].mean(), anillo[:, 1].mean()
    x, y = _a_metros(anillo[:, 0], anillo[:, 1], lon0, lat0)
    bx, by = bajada
    n = len(anillo)
    area2 = float(np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y))   # >0: antihorario
    bordes = []
    for i in range(n):
        j = (i + 1) % n
        dx, dy = x[j] - x[i], y[j] - y[i]
        largo = math.hypot(dx, dy)
        if largo == 0:
            continue
        nx, ny = (dy, -dx) if area2 > 0 else (-dy, dx)      # normal hacia afuera
        bordes.append((i, j, largo, (nx * bx + ny * by) / largo, (dx * bx + dy * by) / largo))
    bajos = [b for b in bordes if b[3] >= FRENTE_MIN] or [max(bordes, key=lambda b: b[3])]
    # Cadena contigua mas larga de bordes bajos, en el orden del anillo.
    indices = {b[0] for b in bajos}
    inicio = next((i for i in sorted(indices) if (i - 1) % n not in indices), min(indices))
    cadena, i = [], inicio
    while i in indices and len(cadena) < n:
        cadena.append(next(b for b in bordes if b[0] == i))
        i = (i + 1) % n
    vertices = [cadena[0][0]] + [b[1] for b in cadena]
    largo = sum(b[2] for b in cadena)
    proy = [x[v] * bx + y[v] * by for v in vertices]
    salida = vertices[int(np.argmax(proy))]
    caida_a_lo_largo = abs(proy[-1] - proy[0]) / largo if largo else 0.0
    if pendiente_pct is None:
        canal = PENDIENTE_CANAL_DEFECTO_PCT
    else:
        canal = max(PENDIENTE_CANAL_MIN_PCT, round(pendiente_pct * caida_a_lo_largo, 2))
    return {"trazado": [[round(float(anillo[v][0]), 6), round(float(anillo[v][1]), 6)] for v in vertices],
            "salida": [round(float(anillo[salida][0]), 6), round(float(anillo[salida][1]), 6)],
            "largo_m": round(largo), "pendiente_canal_pct": canal}


def bajada_desde_punto(poligono: dict, lon: float, lat: float) -> tuple[float, float]:
    """El productor marco el punto bajo: el terreno cae del centro del predio hacia ese punto."""
    anillo = _anillo(poligono)
    lon0, lat0 = anillo[:, 0].mean(), anillo[:, 1].mean()
    x, y = _a_metros(np.array([lon]), np.array([lat]), lon0, lat0)
    d = math.hypot(float(x[0]), float(y[0]))
    if d == 0:
        raise ValueError("el punto bajo no puede ser el centro del predio")
    return float(x[0]) / d, float(y[0]) / d
