"""
Vigilancia del entorno: arma una revision completa de un predio -- lee el DEM, el HAND, la cobertura, el viento, FIRMS y las dos
ventanas de Sentinel-1 y Sentinel-2 --, corre el motor de services/infra_vigilancia.py y guarda lo que salio. Se llama desde el
endpoint (en segundo plano) y desde la tarea semanal. Abre su propia sesion: la del request ya esta cerrada cuando corre.
"""
from __future__ import annotations

import asyncio
import json
import logging
import math
import os
from datetime import date, timedelta

import numpy as np
from rasterio.features import geometry_mask
from rasterio.transform import rowcol, xy
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

import services.cliente_copernicus as cliente_copernicus
import services.cliente_dem as cliente_dem
import services.cliente_hand as cliente_hand
import services.cliente_power as cliente_power
import services.cliente_worldcover as cliente_worldcover
import services.db as db
import services.infra_caminos as infra_caminos
import services.infra_vigilancia as iv
import services.repositorio_clima as repositorio_clima
import services.repositorio_vigilancia as repositorio_vigilancia
from services.zona_horaria import hoy_local

log = logging.getLogger("moweke.vigilancia")

RESOLUCION_M = 10.0
LADO_MAX_PX = 800
M_POR_GRADO_LAT = 110_540.0


def _caja(lon_min, lat_min, lon_max, lat_max, margen_m):
    lat_c = (lat_min + lat_max) / 2
    dlat = margen_m / M_POR_GRADO_LAT
    dlon = margen_m / (111_320 * math.cos(math.radians(lat_c)))
    return [lon_min - dlon, lat_min - dlat, lon_max + dlon, lat_max + dlat]


def _dem_y_cuenca(perimetro: dict, caja_dem: list[float]) -> dict | None:
    """DEM de la caja grande y las celdas que drenan al predio dentro de CUENCA_TOPE_M. Bloqueante: va en un hilo."""
    mejor = None
    for b in cliente_dem.leer_relieve(*caja_dem):
        dentro = geometry_mask([perimetro], out_shape=b["altitud"].shape, transform=b["transform"], all_touched=True)
        dentro = ~dentro & np.isfinite(b["altitud"]) & (b["altitud"] > -100)
        if mejor is None or dentro.sum() > mejor[1].sum():
            mejor = (b, dentro)
    if mejor is None or mejor[1].sum() < 2:
        return None
    b, dentro = mejor
    lat = float(xy(b["transform"], *np.argwhere(dentro).mean(axis=0))[1])
    dx, dy = abs(b["transform"].a) * 111_320 * math.cos(math.radians(lat)), abs(b["transform"].e) * 110_540
    arriba = iv.aguas_arriba(b["altitud"], dentro, dx, dy)
    cerca = iv.distancia_al_predio(dentro, dx, dy) <= iv.CUENCA_TOPE_M
    return {"transform": b["transform"], "cuenca": arriba & cerca, "dentro": dentro, "dx": dx, "dy": dy}


def _leer_entorno(perimetro: dict, caja_dem: list[float], hoy: date, ced: str, secreto: str, lat: float, lon: float) -> dict:
    """Todo lo que se baja de la red para una revision, en un hilo. Lo que es opcional (HAND, cobertura, viento) y falla queda en
    `sin_leer`; lo que no (relieve, Sentinel) deja subir la excepcion y la revision queda en error."""
    dem = _dem_y_cuenca(perimetro, caja_dem)
    if dem is None:
        raise RuntimeError("sin_relieve")
    # la imagen cubre el anillo de 500 m y la cuenca que cae dentro de 3 km, no el cuadrado completo de 3 km
    filas, cols = np.nonzero(dem["cuenca"] | dem["dentro"])
    xs, ys = xy(dem["transform"], [filas.min(), filas.max()], [cols.min(), cols.max()])
    lons, lats = sorted(float(v) for v in xs), sorted(float(v) for v in ys)
    caja = _caja(min(lons), min(lats), max(lons), max(lats), iv.ANILLO_M + 40)
    ancho_m = (caja[2] - caja[0]) * 111_320 * math.cos(math.radians(lat))
    alto_m = (caja[3] - caja[1]) * M_POR_GRADO_LAT
    ancho, alto = min(LADO_MAX_PX, math.ceil(ancho_m / RESOLUCION_M)), min(LADO_MAX_PX, math.ceil(alto_m / RESOLUCION_M))
    despues = (hoy - timedelta(days=iv.DIAS_VENTANA_DESPUES - 1), hoy)
    antes = (despues[0] - timedelta(days=iv.DIAS_VENTANA_ANTES), despues[0] - timedelta(days=1))
    token = cliente_copernicus.obtener_token_oauth(ced, secreto)
    r = {}
    for nombre, (ini, fin) in (("antes", antes), ("despues", despues)):
        r[f"s2_{nombre}"] = cliente_copernicus.raster_ndvi_mediano(token, caja, ini.isoformat(), fin.isoformat(), ancho, alto)
        r[f"s1_{nombre}"] = cliente_copernicus.raster_radar_mediano(token, caja, ini.isoformat(), fin.isoformat(), ancho, alto)
    transform, forma = r["s2_despues"]["transform"], r["s2_despues"]["bandas"].shape[1:]
    sin_leer, hand, clase, viento = [], None, None, None
    try:
        hand = infra_caminos.remuestrear(cliente_hand.leer_hand(*caja), "altitud", transform, forma, vacio=np.nan)
    except Exception:   # servidor del HAND
        sin_leer.append("hand")
    try:
        clase = infra_caminos.remuestrear(cliente_worldcover.leer_cobertura(*caja), "clase", transform, forma, vacio=0)
    except Exception:   # servidor de WorldCover
        sin_leer.append("cobertura")
    try:
        v = cliente_power.consultar_viento(round(lat, 2), round(lon, 2), (hoy - timedelta(days=365)).isoformat(),
                                           (hoy - timedelta(days=2)).isoformat())
        viento = iv.viento_dominante(v["dir"].to_numpy(), v["vel"].to_numpy())
        if viento is None:
            sin_leer.append("viento")
    except Exception:   # POWER
        sin_leer.append("viento")
    cuenca = infra_caminos.remuestrear([{"c": dem["cuenca"].astype(float), "transform": dem["transform"]}], "c", transform, forma, 0) > 0.5
    return {"r": r, "transform": transform, "forma": forma, "hand": hand, "clase": clase, "viento": viento, "cuenca": cuenca,
            "sin_leer": sin_leer, "antes": antes, "despues": despues}


async def _revisar(session: AsyncSession, id_parcela: int, hoy: date) -> dict:
    p = (await session.execute(text("""
        SELECT ST_AsGeoJSON(geometria, 6) AS perimetro, ST_Y(ST_Centroid(geometria)) AS lat, ST_X(ST_Centroid(geometria)) AS lon,
               ST_XMin(geometria) AS x0, ST_YMin(geometria) AS y0, ST_XMax(geometria) AS x1, ST_YMax(geometria) AS y1
        FROM parcela WHERE id = :id AND origen_perimetro = 'dibujado'"""), {"id": id_parcela})).mappings().first()
    if p is None:
        raise RuntimeError("sin_perimetro_dibujado")
    perimetro = json.loads(p["perimetro"])
    caja_dem = _caja(p["x0"], p["y0"], p["x1"], p["y1"], iv.CUENCA_TOPE_M + 100)
    e = await asyncio.to_thread(_leer_entorno, perimetro, caja_dem, hoy, os.environ["COPERNICUS_CLIENT_ID"],
                                os.environ["COPERNICUS_CLIENT_SECRET"], p["lat"], p["lon"])
    t, forma = e["transform"], e["forma"]
    dx, dy = iv._metros(t, p["lat"])
    predio = ~geometry_mask([perimetro], out_shape=forma, transform=t, all_touched=True)
    zona = iv.zonas(predio, dx, dy, t, e["cuenca"], e["viento"])
    s2a, s2d, s1a, s1d = (e["r"][k]["bandas"] for k in ("s2_antes", "s2_despues", "s1_antes", "s1_despues"))
    ventanas = {"antes": [d.isoformat() for d in e["antes"]], "despues": [d.isoformat() for d in e["despues"]]}
    det = await asyncio.to_thread(
        iv.detectar, transform=t, lat=p["lat"], predio=predio, zona=zona, ndvi_antes=s2a[0], n_antes=s2a[1], ndvi_despues=s2d[0],
        n_despues=s2d[1], vv_antes=s1a[0], vh_antes=s1a[1], n_radar_antes=s1a[2], vv_despues=s1d[0], vh_despues=s1d[1],
        n_radar_despues=s1d[2], clase=e["clase"], hand=e["hand"], ventanas=ventanas)
    fuego = iv.aviso_fuego(await repositorio_clima.leer_incendios(session, id_parcela, hoy - timedelta(days=7)), hoy.isoformat())
    avisos = det["avisos"] + fuego
    usados = det["sensores_usados"]
    return {"fecha": hoy.isoformat(), "avisos": avisos, "n_avisos": len(avisos),
            "zonas": {"cuenca": zona["cuenca"], "anillo_m": iv.ANILLO_M, "franja_viento_m": iv.FRANJA_VIENTO_M,
                      "viento": e["viento"], "fuego_km": iv.FUEGO_M / 1000, "area_minima_ha": iv.AREA_MIN_M2 / 1e4,
                      "resolucion_m": round((dx + dy) / 2),
                      # para dibujarlas: cada zona como MultiPolygon en lon/lat, a 30 m
                      "geometrias": {k: iv.contorno(zona[k], t, p["lat"]) for k in ("cuenca_aguas_arriba", "anillo_500m", "franja_viento")}},
            "cobertura": det["cobertura"], "ventanas": ventanas, "sensores_usados": usados,
            "sin_cobertura_suficiente": det["sin_cobertura_suficiente"],
            "fuentes": {"optico": "Sentinel-2 L2A (Copernicus)", "radar": "Sentinel-1 GRD IW (Copernicus)",
                        "relieve": "Copernicus GLO-30", "cobertura": "ESA WorldCover 2021" if e["clase"] is not None else None,
                        "hand": "ASF HAND" if e["hand"] is not None else None, "fuego": "NASA FIRMS (VIIRS)",
                        "viento": "NASA POWER (MERRA-2)" if e["viento"] else None, "sin_leer": e["sin_leer"]},
            "confianza": "media" if len(usados) == 2 and not e["sin_leer"] else "baja", "limites": iv.LIMITES}


async def revisar_predio(id_parcela: int, id_revision: int, hoy: date | None = None) -> None:
    """Tarea en segundo plano: corre la revision y deja el estado en la tabla. Nunca levanta excepcion."""
    async with db.SessionLocal() as session:
        try:
            resultado = await _revisar(session, id_parcela, hoy or hoy_local())
            await repositorio_vigilancia.registrar_avisos(session, id_parcela, resultado["avisos"])
            await repositorio_vigilancia.terminar(session, id_revision, "completa", resultado=resultado)
        except Exception as error:
            await session.rollback()
            log.exception("la revision %s del predio %s fallo", id_revision, id_parcela)
            await repositorio_vigilancia.terminar(session, id_revision, "error", error=f"{type(error).__name__}: {error}")
