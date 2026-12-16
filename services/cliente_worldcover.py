"""
Cliente ESA WorldCover v200 (2021) -- cobertura del suelo a 10 m: arbolado, matorral, pastizal, cultivo, agua, etc.

Fuente: el mosaico publico de ESA en AWS Open Data (un GeoTIFF optimizado para la nube por cada cuadro de 3 x 3 grados,
nombrado por su esquina suroeste). Se lee solo la ventana del predio por peticiones HTTP de rango: sin cuenta ni clave.

VERIFICADO POR EJECUCION (16-dic-2026): el cuadro S45W075 respondio en EPSG:4326, uint8, pixel de 1/12.000 de grado
(~9 m); una ventana de 400 m sobre Chiloe devolvio clases 10, 30 y 60 en 2,4 s.

Que mide: la clase dominante de cada pixel segun clasificacion de imagenes de 2021. NO distingue bosque nativo de
plantacion exotica, ni mide la cobertura de copa, ni el ancho o la superficie del bosque: la clase 10 (arbolado) no
equivale a "bosque" en el sentido legal. Es un indicio para revisar en terreno, no un catastro.
"""
from __future__ import annotations

import math

import rasterio
from rasterio.errors import RasterioIOError
from rasterio.windows import Window, from_bounds

URL_BASE = "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map"
_ENTORNO = {"GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR", "CPL_VSIL_CURL_ALLOWED_EXTENSIONS": ".tif",
            "AWS_NO_SIGN_REQUEST": "YES", "GDAL_HTTP_TIMEOUT": "60", "GDAL_HTTP_MAX_RETRY": "2"}
LADO_CUADRO_GRADOS = 3

ARBOLADO, MATORRAL, PASTIZAL, CULTIVO, URBANO, SUELO_DESNUDO, NIEVE, AGUA, HUMEDAL, MANGLAR, MUSGO = (
    10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 100)


def _url_cuadro(lat_sw: int, lon_sw: int) -> str:
    ns = "N" if lat_sw >= 0 else "S"
    eo = "E" if lon_sw >= 0 else "W"
    return f"{URL_BASE}/ESA_WorldCover_10m_2021_v200_{ns}{abs(lat_sw):02d}{eo}{abs(lon_sw):03d}_Map.tif"


def leer_cobertura(lon_min: float, lat_min: float, lon_max: float, lat_max: float) -> list[dict]:
    """La clase de cobertura de la caja pedida (WGS84). Una entrada por cuadro que la caja toque -- casi siempre una:
    {'clase' (uint8), 'transform' (affine de la ventana), 'crs'}. Un cuadro que no existe (mar abierto) se salta."""
    salida = []
    with rasterio.Env(**_ENTORNO):
        for lat_sw in range(math.floor(lat_min / LADO_CUADRO_GRADOS) * LADO_CUADRO_GRADOS,
                            math.floor(lat_max / LADO_CUADRO_GRADOS) * LADO_CUADRO_GRADOS + 1, LADO_CUADRO_GRADOS):
            for lon_sw in range(math.floor(lon_min / LADO_CUADRO_GRADOS) * LADO_CUADRO_GRADOS,
                                math.floor(lon_max / LADO_CUADRO_GRADOS) * LADO_CUADRO_GRADOS + 1, LADO_CUADRO_GRADOS):
                try:
                    ds = rasterio.open("/vsicurl/" + _url_cuadro(lat_sw, lon_sw))
                except RasterioIOError:
                    continue
                with ds:
                    pedida = from_bounds(lon_min, lat_min, lon_max, lat_max, ds.transform)
                    col0, fil0 = max(0, math.floor(pedida.col_off)), max(0, math.floor(pedida.row_off))
                    col1 = min(ds.width, math.ceil(pedida.col_off + pedida.width))
                    fil1 = min(ds.height, math.ceil(pedida.row_off + pedida.height))
                    if col1 <= col0 or fil1 <= fil0:
                        continue
                    ventana = Window(col0, fil0, col1 - col0, fil1 - fil0)
                    salida.append({"clase": ds.read(1, window=ventana), "transform": ds.window_transform(ventana),
                                   "crs": ds.crs})
    return salida
