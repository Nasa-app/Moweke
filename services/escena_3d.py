"""
Escena 3D del predio para la vista "Sol, viento y sombras": el relieve, la altura de los arboles y el viento de cada mes,
en metros locales alrededor del predio, listos para dibujar. El navegador calcula el sol, las sombras y el abrigo de las
cortinas con estos datos (frontend/src/lib/escena3d.ts), asi las barras de hora y fecha responden sin volver al servidor.

Funcion pura: recibe lo que ya leen services/cliente_dem.py (Copernicus GLO-30), services/cliente_canopy.py (Meta/WRI) y
services/cliente_power.py (viento diario de NASA POWER). Coordenadas locales: x hacia el este y y hacia el norte, en metros,
con origen en el centro del predio. Las grillas van fila por fila desde el SUR (fila 0) hacia el norte.

Lo que no es:
  - GLO-30 es un modelo de superficie: incluye las copas. Se le resta la altura media del dosel de cada celda de 30 m
    para no contar dos veces los arboles; el suelo bajo un bosque queda con error de unos metros.
  - El viento es el regional de la celda de POWER (unos 50 km), por mes: no ve como lo desvian los cerros ni los arboles.
  - Los arboles de menos de 3 m no se dibujan (el error del dosel es de ese orden).
"""
from __future__ import annotations

import math

import numpy as np

from services import infra_vigilancia
from services.cliente_canopy import R_TIERRA

MARGEN_M = 200.0              # relieve y arboles de alrededor: hacen sombra y abrigan dentro del predio
CELDAS_RELIEVE_MAX = 96       # por lado; el DEM es de 30 m, mas fino no agrega informacion
PASO_RELIEVE_MIN_M = 10.0
CELDAS_DOSEL_MAX = 220        # por lado; mas celdas hace pesada la escena en un telefono
CELDA_DOSEL_MIN_M = 6.0
ALTURA_ARBOL_MIN_M = 3.0
VENTANA_DSM_M = 30.0          # tamano de la celda del DEM: lo que se resta del dosel para pasar de superficie a suelo
DIAS_VIENTO_MES_MIN = 15
M_POR_GRADO_LAT = 110_540.0
M_POR_GRADO_LON_ECUADOR = 111_320.0
LIMITES = ["el_relieve_es_de_30_m_un_desnivel_mas_chico_que_eso_no_se_ve",
           "el_dosel_es_de_una_imagen_de_hace_anos_y_no_muestra_arboles_de_menos_de_3_m",
           "el_viento_es_el_regional_por_mes_no_el_desvio_local_entre_cerros_y_arboles",
           "la_sombra_es_de_cielo_despejado"]


def a_local(lon, lat, lon0: float, lat0: float):
    """(x, y) en metros desde (lon0, lat0): este y norte."""
    k = M_POR_GRADO_LON_ECUADOR * math.cos(math.radians(lat0))
    return (np.asarray(lon, float) - lon0) * k, (np.asarray(lat, float) - lat0) * M_POR_GRADO_LAT


def a_lonlat(x, y, lon0: float, lat0: float):
    k = M_POR_GRADO_LON_ECUADOR * math.cos(math.radians(lat0))
    return lon0 + np.asarray(x, float) / k, lat0 + np.asarray(y, float) / M_POR_GRADO_LAT


def caja_lonlat(anillo: list[list[float]], margen_m: float = MARGEN_M) -> tuple[float, float, float, float, float, float]:
    """(lon_min, lat_min, lon_max, lat_max, lon0, lat0) de la caja del predio con margen; (lon0, lat0) es su centro."""
    lons, lats = [c[0] for c in anillo], [c[1] for c in anillo]
    lon0, lat0 = (min(lons) + max(lons)) / 2, (min(lats) + max(lats)) / 2
    dlat = margen_m / M_POR_GRADO_LAT
    dlon = margen_m / (M_POR_GRADO_LON_ECUADOR * math.cos(math.radians(lat0)))
    return min(lons) - dlon, min(lats) - dlat, max(lons) + dlon, max(lats) + dlat, lon0, lat0


def _grilla(ancho: float, alto: float, paso_min: float, celdas_max: int) -> tuple[int, int, float]:
    paso = max(paso_min, max(ancho, alto) / celdas_max)
    return max(2, int(math.ceil(ancho / paso)) + 1), max(2, int(math.ceil(alto / paso)) + 1), paso


def _muestrear(raster: np.ndarray, transform, xs: np.ndarray, ys: np.ndarray, bilineal: bool) -> np.ndarray:
    """Valor del raster en las coordenadas (en su CRS). NaN fuera de el."""
    inv = ~transform
    cols, filas = inv @ (xs, ys)
    cols, filas = np.asarray(cols) - 0.5, np.asarray(filas) - 0.5
    alto, ancho = raster.shape
    salida = np.full(cols.shape, np.nan)
    if not bilineal:
        c, f = np.rint(cols).astype(int), np.rint(filas).astype(int)
        ok = (c >= 0) & (c < ancho) & (f >= 0) & (f < alto)
        salida[ok] = raster[f[ok], c[ok]]
        return salida
    c0, f0 = np.floor(cols).astype(int), np.floor(filas).astype(int)
    ok = (c0 >= 0) & (c0 + 1 < ancho) & (f0 >= 0) & (f0 + 1 < alto)
    c0, f0, tc, tf = c0[ok], f0[ok], cols[ok] - c0[ok], filas[ok] - f0[ok]
    salida[ok] = (raster[f0, c0] * (1 - tc) * (1 - tf) + raster[f0, c0 + 1] * tc * (1 - tf)
                  + raster[f0 + 1, c0] * (1 - tc) * tf + raster[f0 + 1, c0 + 1] * tc * tf)
    return salida


def _media_movil(m: np.ndarray, n: int) -> np.ndarray:
    """Media en una ventana de (2n+1) celdas, con el borde repetido."""
    if n <= 0:
        return m
    p = np.pad(m, n, mode="edge")
    s = np.cumsum(np.cumsum(p, axis=0), axis=1)
    s = np.pad(s, ((1, 0), (1, 0)))
    k = 2 * n + 1
    return (s[k:, k:] - s[:-k, k:] - s[k:, :-k] + s[:-k, :-k]) / (k * k)


def a_mercator_vec(lon, lat):
    """a_mercator para arreglos."""
    lon, lat = np.asarray(lon, float), np.asarray(lat, float)
    return R_TIERRA * np.radians(lon), R_TIERRA * np.log(np.tan(np.pi / 4 + np.radians(lat) / 2))


def viento_mensual(fechas, dirs, vels) -> list[dict | None]:
    """Viento dominante de cada mes (enero = 0): sector de 16 de donde sopla mas seguido, direccion media y velocidad media.
    `dirs` en grados desde donde sopla. None en un mes con menos de 15 dias con dato."""
    meses = np.array([f.month for f in fechas])
    salida: list[dict | None] = []
    for mes in range(1, 13):
        en = meses == mes
        v = infra_vigilancia.viento_dominante(np.asarray(dirs, float)[en], np.asarray(vels, float)[en],
                                              dias_min=DIAS_VIENTO_MES_MIN) if en.any() else None
        salida.append(None if v is None else {k: v[k] for k in ("desde_grados", "sector", "frecuencia_pct", "velocidad_media_ms", "dias")})
    return salida


def armar(*, anillo: list[list[float]], relieve: list[dict], dosel: dict | None, viento_por_mes: list[dict | None] | None) -> dict:
    """La escena del predio. `anillo`: perimetro en [lon, lat]. `relieve`: salida de cliente_dem.leer_relieve. `dosel`: salida
    de cliente_canopy.leer_alturas (o None: sin arboles). Sin relieve no hay escena."""
    lon_min, lat_min, lon_max, lat_max, lon0, lat0 = caja_lonlat(anillo)
    x_min, y_min = a_local(lon_min, lat_min, lon0, lat0)
    x_max, y_max = a_local(lon_max, lat_max, lon0, lat0)
    x_min, y_min, x_max, y_max = float(x_min), float(y_min), float(x_max), float(y_max)

    # Dosel: maximo de cada celda (una hilera angosta no se pierde) en una grilla local.
    arboles = None
    suelo_menos = None
    if dosel is not None:
        nx_d, ny_d, celda = _grilla(x_max - x_min, y_max - y_min, CELDA_DOSEL_MIN_M, CELDAS_DOSEL_MAX)
        sub = max(1, int(round(celda / max(dosel["celda_m"], 0.5))))         # sub-muestras por lado en cada celda
        offs = (np.arange(sub) + 0.5) / sub - 0.5
        jj, ii = np.meshgrid(np.arange(ny_d), np.arange(nx_d), indexing="ij")
        alturas = np.zeros((ny_d, nx_d))
        for oy in offs:
            for ox in offs:
                lon, lat = a_lonlat(x_min + (ii + ox) * celda, y_min + (jj + oy) * celda, lon0, lat0)
                mx, my = a_mercator_vec(lon, lat)
                alturas = np.fmax(alturas, _muestrear(dosel["altura"].astype(float), dosel["transform"], mx, my, bilineal=False))
        alturas = np.nan_to_num(alturas)
        alturas[alturas < ALTURA_ARBOL_MIN_M] = 0
        arboles = {"nx": nx_d, "ny": ny_d, "x0": round(x_min, 1), "y0": round(y_min, 1), "celda_m": round(celda, 2),
                   "alturas": [int(round(a)) for a in alturas.ravel()]}
        # Altura media del dosel en 30 m: lo que GLO-30 agrega sobre el suelo.
        suelo_menos = (_media_movil(alturas, max(0, int(round(VENTANA_DSM_M / celda / 2)))), x_min, y_min, celda)

    nx, ny, paso = _grilla(x_max - x_min, y_max - y_min, PASO_RELIEVE_MIN_M, CELDAS_RELIEVE_MAX)
    jj, ii = np.meshgrid(np.arange(ny), np.arange(nx), indexing="ij")
    xs, ys = x_min + ii * paso, y_min + jj * paso
    lon, lat = a_lonlat(xs, ys, lon0, lat0)
    alt = np.full(xs.shape, np.nan)
    for baldosa in relieve:
        v = _muestrear(baldosa["altitud"], baldosa["transform"], lon, lat, bilineal=True)
        alt = np.where(np.isnan(alt), v, alt)
    if np.isnan(alt).all():
        return {"disponible": False, "motivo": "sin_relieve"}
    alt = np.where(np.isnan(alt), np.nanmin(alt), alt)
    if suelo_menos is not None:
        media, x0d, y0d, celda = suelo_menos
        cd = np.clip(np.rint((xs - x0d) / celda).astype(int), 0, media.shape[1] - 1)
        fd = np.clip(np.rint((ys - y0d) / celda).astype(int), 0, media.shape[0] - 1)
        alt = alt - media[fd, cd]
    base = float(np.floor(round(float(alt.min()), 3)))

    px, py = a_local([c[0] for c in anillo], [c[1] for c in anillo], lon0, lat0)
    return {"disponible": True, "origen": {"lon": round(lon0, 6), "lat": round(lat0, 6)},
            "relieve": {"nx": nx, "ny": ny, "x0": round(x_min, 1), "y0": round(y_min, 1), "paso_m": round(paso, 2),
                        "base_msnm": base, "alturas": [round(float(a) - base, 1) for a in alt.ravel()]},
            "arboles": arboles,
            "perimetro": [[round(float(a), 1), round(float(b), 1)] for a, b in zip(px, py)],
            "viento_mensual": viento_por_mes,
            "limites": LIMITES}

