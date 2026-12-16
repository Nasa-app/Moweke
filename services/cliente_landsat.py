"""
Cliente Landsat 8/9 Collection 2 Level-2, temperatura de la superficie (banda termica lwir11) -- via Microsoft Planetary Computer.

El catalogo STAC y el token de lectura (SAS) de esa coleccion son publicos: no piden cuenta ni clave. La banda termica llega a 30 m
remuestreada desde 100 m (TIRS), en kelvin con escala 0,00341802 y desplazamiento 149 (lo dice el propio STAC).

VERIFICADO POR EJECUCION (16-dic-2026, Maule, 4 km2): 10 escenas de ene-mar 2026 con menos de 20 % de nubes; las despejadas dieron una
temperatura mediana de 27 a 32 C a las 14:34 UTC (11:34 hora local) con un rango de 24 a 39 C dentro del predio; la escena nublada
del 23-mar quedo con 20 pixeles validos de 4.650 despues de la mascara. Cada escena tardo unos 5 s.

Que mide y que no: la temperatura de la SUPERFICIE al paso del satelite (no del aire, ni del agua del suelo), una sola hora del dia. Un
suelo humedo o con vegetacion activa suele verse mas frio, pero tambien el bosque, la sombra de ladera y el suelo claro: sirve como
indicio de apoyo, nunca como prueba de napa.
"""
from __future__ import annotations

import numpy as np
import rasterio
import requests
from rasterio.warp import transform_bounds
from rasterio.windows import from_bounds

URL_STAC = "https://planetarycomputer.microsoft.com/api/stac/v1/search"
URL_TOKEN = "https://planetarycomputer.microsoft.com/api/sas/v1/token/landsat-c2-l2"
ESCALA_K, DESPLAZAMIENTO_K = 0.00341802, 149.0
BITS_MALOS = 0b111111           # QA_PIXEL: relleno, nube dilatada, cirro, nube, sombra de nube, nieve
LST_RANGO_C = (-30.0, 80.0)
ALMACEN = "https://landsateuwest.blob.core.windows.net/"   # el token de lectura solo se manda a este host


def buscar_escenas(bbox: list[float], desde: str, hasta: str, nubes_max: int = 30, n: int = 8) -> list[dict]:
    """Las `n` escenas mas recientes de Landsat 8/9 sobre la caja (lon_min, lat_min, lon_max, lat_max) entre las dos fechas ISO."""
    r = requests.post(URL_STAC, json={
        "collections": ["landsat-c2-l2"], "bbox": bbox, "datetime": f"{desde}/{hasta}", "limit": 40,
        "query": {"eo:cloud_cover": {"lt": nubes_max}, "platform": {"in": ["landsat-8", "landsat-9"]}},
        "sortby": [{"field": "datetime", "direction": "desc"}]}, timeout=60)
    r.raise_for_status()
    salida, vistas = [], set()
    for f in r.json().get("features", []):
        a = f["assets"]
        if "lwir11" not in a or "qa_pixel" not in a or f["id"] in vistas:
            continue
        if not (a["lwir11"]["href"].startswith(ALMACEN) and a["qa_pixel"]["href"].startswith(ALMACEN)):
            continue
        vistas.add(f["id"])
        salida.append({"id": f["id"], "fecha": f["properties"]["datetime"][:10], "plataforma": f["properties"]["platform"],
                       "nubes": round(f["properties"]["eo:cloud_cover"]), "lst": a["lwir11"]["href"], "qa": a["qa_pixel"]["href"]})
    return salida[:n]


def token() -> str:
    r = requests.get(URL_TOKEN, timeout=30)
    r.raise_for_status()
    return r.json()["token"]


def leer_lst(escena: dict, sas: str, bbox: list[float]) -> dict | None:
    """Temperatura de la superficie (C) de la caja, NaN donde hay nube, sombra, nieve o no hay dato. Devuelve
    {'lst' (float32), 'transform', 'crs', 'validos_pct'} o None si la caja no cae dentro de la escena."""
    with rasterio.open(f"{escena['lst']}?{sas}") as ds, rasterio.open(f"{escena['qa']}?{sas}") as qs:
        limites = transform_bounds("EPSG:4326", ds.crs, *bbox)
        ventana = from_bounds(*limites, ds.transform).round_offsets().round_lengths()
        ventana = ventana.intersection(rasterio.windows.Window(0, 0, ds.width, ds.height)) if hasattr(ventana, "intersection") else ventana
        if ventana.width < 1 or ventana.height < 1:
            return None
        dn = ds.read(1, window=ventana).astype("float64")
        qa = qs.read(1, window=ventana)
        transform = ds.window_transform(ventana)
        crs = ds.crs
    lst = dn * ESCALA_K + DESPLAZAMIENTO_K - 273.15
    bueno = (dn > 0) & ((qa & BITS_MALOS) == 0) & (lst > LST_RANGO_C[0]) & (lst < LST_RANGO_C[1])
    lst = np.where(bueno, lst, np.nan).astype("float32")
    return {"lst": lst, "transform": transform, "crs": crs, "validos_pct": round(100 * float(bueno.mean()))}
