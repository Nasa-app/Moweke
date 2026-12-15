"""
Sistema hidrico del predio: por donde corre el agua dentro del poligono, su punto mas alto y el mas bajo.

Sobre las celdas del DEM Copernicus de 30 m que tocan el predio (services/cliente_dem.py): cada celda entrega su agua
a la vecina mas baja de las 8 (D8) y se acumula cuantas celdas drenan por cada una. Las lineas centrales de desague son
los tramos por donde pasa el agua de varias celdas. A 30 m muestra los cursos principales, no cada surco ni hondonada;
en predios chicos o planos el resultado no es confiable y se dice.
"""
from __future__ import annotations

import math

import numpy as np
from rasterio.features import geometry_mask
from rasterio.transform import xy

VECINOS = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]
ACUM_MIN = 3                 # una linea central recibe el agua de al menos 3 celdas
FRACCION_LINEA = 0.04        # ... o del 4 % del predio, lo que sea mayor
HA_MIN_CONFIABLE = 2.0
DESNIVEL_MIN_M = 2.0         # bajo el error vertical del GLO-30 el sentido del flujo es ruido


def analizar(baldosas: list[dict], poligono: dict, hectareas: float) -> dict:
    mejor = None
    for b in baldosas:   # casi siempre una sola baldosa; si el predio cruza dos, se usa la que tiene mas celdas
        z = b["altitud"]
        dentro = ~geometry_mask([poligono], out_shape=z.shape, transform=b["transform"], all_touched=True)
        dentro &= np.isfinite(z) & (z > -100)
        if mejor is None or dentro.sum() > mejor[1].sum():
            mejor = (z, dentro, b["transform"])
    if mejor is None or mejor[1].sum() < 2:
        return {"disponible": False, "motivo": "sin_dem"}
    z, dentro, transform = mejor
    filas, cols = np.nonzero(dentro)
    lat0 = float(xy(transform, filas.mean(), cols.mean())[1])
    dx = abs(transform.a) * 111_320 * math.cos(math.radians(lat0))
    dy = abs(transform.e) * 110_540

    destino: dict[tuple[int, int], tuple[int, int] | None] = {}
    for f, c in zip(filas, cols):
        mejor_pend, dest = 0.0, None
        for df, dc in VECINOS:
            g, h = f + df, c + dc
            if 0 <= g < z.shape[0] and 0 <= h < z.shape[1] and dentro[g, h]:
                pend = (z[f, c] - z[g, h]) / math.hypot(df * dy, dc * dx)
                if pend > mejor_pend:
                    mejor_pend, dest = pend, (int(g), int(h))
        destino[(int(f), int(c))] = dest

    acum = {k: 1 for k in destino}
    for k in sorted(destino, key=lambda k: -z[k]):
        if destino[k] is not None:
            acum[destino[k]] += acum[k]

    def punto(k):
        lon, lat = xy(transform, k[0], k[1])
        return [round(float(lon), 6), round(float(lat), 6)]

    umbral = max(ACUM_MIN, math.ceil(FRACCION_LINEA * len(destino)))
    tramos = [{"desde": punto(k), "hasta": punto(d), "celdas": acum[k]}
              for k, d in destino.items() if d is not None and acum[k] >= umbral]
    alto = max(destino, key=lambda k: z[k])
    bajo = min(destino, key=lambda k: z[k])
    desnivel = float(z[alto] - z[bajo])
    motivo = "predio_chico" if hectareas < HA_MIN_CONFIABLE else "muy_plano" if desnivel < DESNIVEL_MIN_M else None
    return {"disponible": True, "confiable": motivo is None, "motivo": motivo, "celdas": len(destino),
            "alto": {"punto": punto(alto), "altitud_m": round(float(z[alto]), 1)},
            "bajo": {"punto": punto(bajo), "altitud_m": round(float(z[bajo]), 1)},
            "desnivel_m": round(desnivel, 1), "umbral_celdas": umbral, "lineas": tramos}
