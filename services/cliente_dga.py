"""
Cliente DGA (Direccion General de Aguas, MOP) -- servicios ArcGIS REST publicos de rest-sit.mop.gob.cl, sin clave.

VERIFICADO POR EJECUCION (16-dic-2026):
  - Red_Hidrometrica, capa 0: 860 estaciones 'Control de Nivel', de ellas 758 con LUGAR = 'pozo' y 6 'noria': son los pozos de observacion
    del nivel de la napa de la DGA. NO son el catastro de pozos de los particulares ni de derechos de agua: ese servicio no esta publicado
    en el directorio REST del MOP (solo hay uno de derechos para Tarapaca).
  - Areas_de_Restriccion_y_Zonas_de_Prohibicion, capa 0: poligonos de sectores hidrogeologicos (SHAC) con TIPO_LIMIT. Un punto en Copiapo
    devolvio 'Zona de Prohibicion' (resolucion DGA 193); uno en el Maule y uno en Chiloe devolvieron 'Abierto'.
La ultima actualizacion de cada capa esta en su campo FECHA_ACTUALIZACION: las areas pueden haber cambiado despues.
"""
from __future__ import annotations

import json
import math
from datetime import datetime, timezone

import requests

URL_DGA = "https://rest-sit.mop.gob.cl/arcgis/rest/services/DGA"
URL_ESTACIONES = f"{URL_DGA}/Red_Hidrometrica/MapServer/0/query"
URL_RESTRICCION = f"{URL_DGA}/Areas_de_Restriccion_y_Zonas_de_Prohibicion/MapServer/0/query"
VERTICES_MAX = 120
ESTACIONES_MAX = 10


def _consultar(url: str, datos: dict, timeout: int = 60) -> list[dict]:
    r = requests.post(url, data={**datos, "f": "json", "returnGeometry": "false"}, timeout=timeout)
    r.raise_for_status()
    j = r.json()
    if "error" in j:
        raise RuntimeError(f"DGA respondio un error: {j['error'].get('message', '')[:80]}")
    return [f["attributes"] for f in j.get("features", [])]


def _km(lat1, lon1, lat2, lon2) -> float:
    a = math.sin(math.radians(lat2 - lat1) / 2) ** 2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 6371.0 * 2 * math.asin(math.sqrt(a))


def _fecha(ms) -> str | None:
    if ms is None:
        return None
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).date().isoformat()


def pozos_de_control(lon: float, lat: float, radio_km: float = 15.0) -> list[dict]:
    """Pozos y norias de la red de control de nivel de la DGA a menos de `radio_km`, del mas cercano al mas lejano."""
    dlat = radio_km / 111.0
    dlon = radio_km / (111.0 * max(0.2, math.cos(math.radians(lat))))
    caja = {"xmin": lon - dlon, "ymin": lat - dlat, "xmax": lon + dlon, "ymax": lat + dlat, "spatialReference": {"wkid": 4326}}
    filas = _consultar(URL_ESTACIONES, {
        "where": "TIPO_ESTACION = 'Control de Nivel'", "geometry": json.dumps(caja), "geometryType": "esriGeometryEnvelope",
        "inSR": 4326, "spatialRel": "esriSpatialRelIntersects",
        "outFields": "NOM_ESTACION,LUGAR,VIGENCIA,NOM_CUEN,ALTITUD,LATITUD,LONGITUD,FECHA_ACTUALIZACION"})
    salida = []
    for f in filas:
        if f.get("LATITUD") is None or f.get("LONGITUD") is None:
            continue
        distancia = _km(lat, lon, f["LATITUD"], f["LONGITUD"])
        if distancia > radio_km:
            continue
        salida.append({"nombre": f["NOM_ESTACION"], "tipo": f.get("LUGAR"), "vigente": f.get("VIGENCIA") == "Vigentes",
                       "cuenca": f.get("NOM_CUEN"), "altitud_m": f.get("ALTITUD") or None,
                       "distancia_km": round(distancia, 1), "punto": [f["LONGITUD"], f["LATITUD"]],
                       "actualizada": _fecha(f.get("FECHA_ACTUALIZACION"))})
    salida.sort(key=lambda s: s["distancia_km"])
    return salida[:ESTACIONES_MAX]


def sectores_hidrogeologicos(anillo: list[list[float]]) -> list[dict]:
    """Sectores hidrogeologicos (SHAC) que toca el predio y su estado: 'Abierto', area de restriccion o zona de prohibicion."""
    paso = max(1, -(-len(anillo) // VERTICES_MAX))
    anillo = anillo[::paso]
    if anillo[0] != anillo[-1]:
        anillo = anillo + [anillo[0]]
    filas = _consultar(URL_RESTRICCION, {
        "geometry": json.dumps({"rings": [anillo], "spatialReference": {"wkid": 4326}}), "geometryType": "esriGeometryPolygon",
        "inSR": 4326, "spatialRel": "esriSpatialRelIntersects",
        "outFields": "NOM_ACUIF,SHAC,TIPO_LIMIT,RES_DGA,F_RES_DGA,FECHA_ACTUALIZACION"})
    salida = []
    for f in filas:
        tipo = (f.get("TIPO_LIMIT") or "").strip()
        salida.append({"acuifero": f.get("NOM_ACUIF"), "sector": f.get("SHAC"), "estado": tipo,
                       "restringido": bool(tipo) and tipo.lower() != "abierto",
                       "resolucion": f.get("RES_DGA") or None, "fecha_resolucion": _fecha(f.get("F_RES_DGA")),
                       "capa_actualizada": _fecha(f.get("FECHA_ACTUALIZACION"))})
    return salida
