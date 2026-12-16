"""
Cliente Meta / WRI Canopy Height (alturas del dosel, 1 m) -- altura de la vegetacion en metros, estimada desde imagenes de
Maxar con un modelo entrenado contra LiDAR de GEDI. Fuente: Tolan et al. 2023, "Very high resolution canopy height maps
from RGB imagery using self-supervised vision transformer and convolutional decoder trained on aerial lidar", Remote Sensing
of Environment; datos abiertos en AWS (bucket dataforgood-fb-data), licencia CC BY 4.0.

VERIFICADO POR EJECUCION (16-dic-2026): el cuadro de quadkey 212010131 (Chiloe) responde sin credenciales, en EPSG:3857, uint8
(metros enteros), pixel de 1,194 m en Mercator = 0,88 m en el suelo a 42 S; una ventana de 1 km2 tardo 8,8 s y dio alturas
de 0 a 22 m.

Que mide y que no: es la altura del DOSEL (todo lo que sobresale: arboles, matorral alto, edificios), con error de varios metros
y una imagen de fecha distinta segun el sitio (2018-2020 en gran parte del pais): un arbol talado o plantado despues no sale. No
mide porosidad, ni especie, ni sanidad. Un valor 0 es "sin dosel alto", no "sin vegetacion".
"""
from __future__ import annotations

import math

import numpy as np
import rasterio
from rasterio.errors import RasterioIOError
from rasterio.windows import Window, from_bounds

URL_BASE = "https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm"
NIVEL_QUADKEY = 9
R_TIERRA = 6378137.0
_ENTORNO = {"GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR", "CPL_VSIL_CURL_ALLOWED_EXTENSIONS": ".tif",
            "AWS_NO_SIGN_REQUEST": "YES", "GDAL_HTTP_TIMEOUT": "90", "GDAL_HTTP_MAX_RETRY": "2"}
CELDA_OBJETIVO_M = 3.0
PIXELES_MAX = 40_000_000


def quadkey(lat: float, lon: float, nivel: int = NIVEL_QUADKEY) -> str:
    x = (lon + 180) / 360
    s = math.sin(math.radians(lat))
    y = 0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)
    n = 2 ** nivel
    tx, ty = min(n - 1, int(x * n)), min(n - 1, int(y * n))
    clave = ""
    for i in range(nivel, 0, -1):
        m = 1 << (i - 1)
        clave += str((1 if tx & m else 0) + (2 if ty & m else 0))
    return clave


def a_mercator(lon: float, lat: float) -> tuple[float, float]:
    return R_TIERRA * math.radians(lon), R_TIERRA * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def de_mercator(x: float, y: float) -> tuple[float, float]:
    return math.degrees(x / R_TIERRA), math.degrees(math.atan(math.sinh(y / R_TIERRA)))


def leer_alturas(lon_min: float, lat_min: float, lon_max: float, lat_max: float) -> dict | None:
    """Alturas del dosel (m) de la caja (WGS84), en una grilla Mercator con celdas de ~3 m (el maximo de cada bloque de pixeles,
    para no perder cortinas de una hilera). Devuelve {'altura' (m, float32), 'transform' (EPSG:3857), 'celda_m' (lado en el suelo),
    'lat' (centro)} o None si no hay cuadro (mar abierto). Una caja que cruza dos cuadros usa el del centro: las cajas de un predio
    (a lo mas unos 4 km) casi nunca los cruzan, y si pasa, el borde queda sin dato (0)."""
    lat_c, lon_c = (lat_min + lat_max) / 2, (lon_min + lon_max) / 2
    url = f"{URL_BASE}/{quadkey(lat_c, lon_c)}.tif"
    x0, y0 = a_mercator(lon_min, lat_min)
    x1, y1 = a_mercator(lon_max, lat_max)
    with rasterio.Env(**_ENTORNO):
        try:
            ds = rasterio.open("/vsicurl/" + url)
        except RasterioIOError:
            return None
        with ds:
            ventana = from_bounds(x0, y0, x1, y1, ds.transform)
            col0, fil0 = max(0, math.floor(ventana.col_off)), max(0, math.floor(ventana.row_off))
            col1 = min(ds.width, math.ceil(ventana.col_off + ventana.width))
            fil1 = min(ds.height, math.ceil(ventana.row_off + ventana.height))
            if col1 <= col0 or fil1 <= fil0:
                return None
            ventana = Window(col0, fil0, col1 - col0, fil1 - fil0)
            suelo = abs(ds.res[0]) * math.cos(math.radians(lat_c))
            k = max(1, round(CELDA_OBJETIVO_M / suelo))
            if ventana.width * ventana.height > PIXELES_MAX:
                raise ValueError("ventana demasiado grande")
            crudo = ds.read(1, window=ventana)
            transform = ds.window_transform(ventana) * rasterio.Affine.scale(k, k)
    alto, ancho = crudo.shape[0] // k, crudo.shape[1] // k
    if alto == 0 or ancho == 0:
        return None
    datos = crudo[:alto * k, :ancho * k].reshape(alto, k, ancho, k).max(axis=(1, 3))
    return {"altura": datos.astype("float32"), "transform": transform, "celda_m": abs(transform.a) * math.cos(math.radians(lat_c)),
            "lat": lat_c}
