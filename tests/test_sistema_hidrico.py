import math

import numpy as np
from rasterio.transform import from_origin

import services.sistema_hidrico as sh
from tests.test_trazado_canal import LAT0, LON0, PX, cuadrado


def baldosa_valle(n=40):
    """Valle en V que corre de norte a sur por el centro del predio (columna 5 + 5 del borde) y cae al sur."""
    t = from_origin(LON0 - 5 * PX, LAT0 + (n - 5) * PX, PX, PX)
    filas, cols = np.mgrid[0:n, 0:n]
    centro = 10
    z = 50 + 2.0 * np.abs(cols - centro) + 0.8 * (n - filas)
    return [{"altitud": z.astype(float), "transform": t}]


def test_valle_tiene_linea_central_y_extremos():
    r = sh.analizar(baldosa_valle(), cuadrado(300), 9.0)
    assert r["disponible"] and r["confiable"]
    cols_linea = {round((t["desde"][0] - LON0) / PX - 0.5) + 5 for t in r["lineas"] if t["celdas"] > 10}
    assert cols_linea == {10}                        # el agua de muchas celdas va por el fondo del valle
    assert r["bajo"]["punto"][1] < r["alto"]["punto"][1]   # el bajo queda al sur
    assert max(t["celdas"] for t in r["lineas"]) > 20


def test_sin_celdas():
    lejos = {"type": "Polygon", "coordinates": [[[0, 0], [0.001, 0], [0.001, 0.001], [0, 0]]]}
    assert sh.analizar(baldosa_valle(), lejos, 1.0) == {"disponible": False, "motivo": "sin_dem"}
