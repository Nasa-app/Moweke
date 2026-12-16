"""
Agua subterranea: el mapa de agua somera (PR 3) mas tres indicios nuevos, todos de apoyo.

  - Landsat 8/9 termico (cliente_landsat): la temperatura de la superficie de cada celda en las escenas despejadas del verano, como
    diferencia con la mediana del predio. Una celda mas fria que el resto suele tener suelo humedo o vegetacion activa, pero tambien
    sombra de ladera, bosque o suelo claro: se muestra y se cruza con el mapa, nunca sube ni baja un nivel por si sola.
  - Pozos de control de nivel de la DGA (cliente_dga): los pozos y norias de la red de observacion que hay cerca. NO es el catastro de
    pozos de los particulares (ese servicio no esta publicado), asi que "no hay pozos" no quiere decir que nadie haya perforado.
  - Sector hidrogeologico de la DGA: si el predio cae en un area de restriccion o en una zona de prohibicion declarada.

La geologia de SERNAGEOMIN queda pendiente: sus servidores no respondieron en la verificacion (16-dic-2026). La respuesta lo dice.

Confianza: nunca "alta". Ningun satelite ve la napa y no hay un sondeo ni un pozo propio que la confirme.
"""
from __future__ import annotations

import math
from statistics import median

import numpy as np
from rasterio.warp import transform as warp_transform

ESCENAS_MAX = 4                 # escenas despejadas que se promedian
VALIDOS_MIN_PCT = 70            # parte de la caja del predio sin nube ni sombra para usar una escena
CELDAS_MIN_TERMICO = 6          # con menos celdas la diferencia con la mediana no dice nada
DIFERENCIA_MIN_C = 1.0          # si todo el predio esta a menos de esto, no hay contraste que mostrar
Z_FRIA = -1.0                   # celda "mas fria que el resto": 1 desviacion robusta bajo la mediana
VENTANA_PX = 1                  # radio en pixeles de 30 m alrededor del centro de la celda (3x3 = 90 m ~ los 100 m nativos del termico)
POZOS_RADIO_KM = 15.0
NIVELES = ("primero", "segundo", "poco")


def ventana_verano(hoy) -> tuple[str, str]:
    """El ultimo verano austral con escenas posibles: 1 de enero al 31 de marzo del ano en que ese 31 de marzo ya paso."""
    ano = hoy.year if (hoy.month, hoy.day) > (3, 31) else hoy.year - 1
    return f"{ano}-01-01", f"{ano}-03-31"


def centro(geometria: dict) -> tuple[float, float]:
    anillo = geometria["coordinates"][0] if geometria["type"] == "Polygon" else geometria["coordinates"][0][0]
    lons, lats = [c[0] for c in anillo], [c[1] for c in anillo]
    return (min(lons) + max(lons)) / 2, (min(lats) + max(lats)) / 2


def temperatura_por_celda(escena: dict, centros: dict[tuple[int, int], tuple[float, float]]) -> dict[tuple[int, int], float]:
    """Promedio 3x3 de la temperatura (C) alrededor del centro de cada celda; solo las celdas con al menos 5 de los 9 pixeles
    validos. `escena` es la salida de cliente_landsat.leer_lst."""
    lst, t = escena["lst"], escena["transform"]
    claves = list(centros)
    xs, ys = warp_transform("EPSG:4326", escena["crs"], [centros[k][0] for k in claves], [centros[k][1] for k in claves])
    salida = {}
    for k, x, y in zip(claves, xs, ys):
        col, fila = int((x - t.c) / t.a), int((y - t.f) / t.e)
        if not (0 <= fila < lst.shape[0] and 0 <= col < lst.shape[1]):
            continue
        ventana = lst[max(0, fila - VENTANA_PX):fila + VENTANA_PX + 1, max(0, col - VENTANA_PX):col + VENTANA_PX + 1]
        buenos = ventana[np.isfinite(ventana)]
        if buenos.size >= 5:
            salida[k] = float(buenos.mean())
    return salida


def anomalia_termica(por_escena: list[dict[tuple[int, int], float]]) -> dict:
    """Diferencia de cada celda con la mediana del predio, en C, y la mediana de esa diferencia entre escenas (asi un dia caluroso y
    uno fresco pesan igual). Devuelve {'celdas': {(i, j): {'dif_c', 'z', 'fria'}}, 'rango_c'} o {'celdas': {}, 'motivo'}."""
    anomalias = []
    for escena in por_escena:
        if len(escena) >= CELDAS_MIN_TERMICO:
            m = median(escena.values())
            anomalias.append({k: v - m for k, v in escena.items()})
    if not anomalias:
        return {"celdas": {}, "motivo": "pocas_celdas"}
    claves = set.intersection(*[set(a) for a in anomalias]) if len(anomalias) > 1 else set(anomalias[0])
    if len(claves) < CELDAS_MIN_TERMICO:
        return {"celdas": {}, "motivo": "pocas_celdas"}
    dif = {k: float(median(a[k] for a in anomalias)) for k in claves}
    valores = np.array(list(dif.values()))
    rango = float(np.percentile(valores, 95) - np.percentile(valores, 5))
    if rango < DIFERENCIA_MIN_C:
        return {"celdas": {}, "motivo": "sin_contraste", "rango_c": round(rango, 1)}
    mad = float(np.median(np.abs(valores - np.median(valores)))) * 1.4826 or 1e-6
    return {"celdas": {k: {"dif_c": round(v, 1), "z": round((v - float(np.median(valores))) / mad, 2),
                           "fria": (v - float(np.median(valores))) / mad <= Z_FRIA} for k, v in dif.items()},
            "rango_c": round(rango, 1)}


def evaluar(somera: dict, termico: dict | None, escenas: list[dict], pozos: list[dict] | None, sectores: list[dict] | None,
            hectareas: float) -> dict:
    """Cruza el mapa de agua somera (`agua_somera.evaluar`, con sus `celdas`) con el indicio termico, los pozos y los sectores de la
    DGA. `termico` None o vacio: no hubo escena despejada. `pozos` / `sectores` None: la DGA no respondio."""
    if not somera.get("disponible"):
        return {"disponible": False, "motivo": somera.get("motivo", "sin_relieve")}
    celdas_t = (termico or {}).get("celdas", {})
    celdas = []
    for c in somera.get("celdas", []):
        t = celdas_t.get((c["i"], c["j"]))
        celdas.append({**c, "termico": t})
    coinciden = [c for c in celdas if c["nivel"] == "primero" and c["termico"] and c["termico"]["fria"]]
    frias_sin_otro = [c for c in celdas if c["nivel"] == "poco" and c["termico"] and c["termico"]["fria"]]

    avisos = []
    if somera.get("celdas_nadi"):
        avisos.append("nadi")
    if not somera.get("con_verdor_verano"):
        avisos.append("sin_verdor_verano")
    if not celdas_t:
        avisos.append("sin_termico")

    restringidos = [s for s in (sectores or []) if s["restringido"]]
    sector = {"disponible": sectores is not None, "sectores": sectores or [], "restringido": bool(restringidos)}
    pozos_dga = {"disponible": pozos is not None, "radio_km": POZOS_RADIO_KM, "pozos": pozos or [],
                 "mas_cercano_km": (pozos[0]["distancia_km"] if pozos else None)}

    if somera.get("con_verdor_verano") and somera.get("con_hand") and celdas_t:
        confianza = "media"
    else:
        confianza = "baja"
    verificar = ["Un pozo vecino (el de un vecino o una noria) y la profundidad a la que está el agua en verano: es el dato que ningún satélite da",
                 "Plantas que viven del agua (juncos, sauces, helechos de vega) y vertientes en las celdas de «buscar primero»",
                 "Un sondeo eléctrico vertical antes de pagar una perforación"]
    if sector["restringido"]:
        verificar.insert(0, "El estado del sector hidrogeológico en la DGA: figura con restricción o prohibición y hay que saber qué exige antes de perforar")
    if somera.get("celdas_nadi"):
        verificar.append("Los bajos marcados como ñadi: el agua que se ve en invierno puede ser lluvia sobre fierrillo, no una napa")
    return {
        "disponible": True, "nivel_predio": somera["nivel_predio"], "por_celda": somera["por_celda"], "motivo": somera.get("motivo"),
        "conteo": somera["conteo"], "celdas_nadi": somera.get("celdas_nadi", 0), "avisos": avisos,
        "celdas": celdas if somera["por_celda"] else [],
        "termico": {"disponible": bool(celdas_t), "motivo": None if celdas_t else (termico or {}).get("motivo", "sin_escena_despejada"),
                    "rango_c": (termico or {}).get("rango_c"), "escenas": escenas,
                    "celdas_frias": sum(1 for t in celdas_t.values() if t["fria"]),
                    "coinciden_con_primero": len(coinciden), "frias_en_poco_probable": len(frias_sin_otro)},
        "pozos_dga": pozos_dga, "sector_hidrogeologico": sector,
        "geologia": {"disponible": False, "motivo": "sernageomin_no_responde"},
        "confianza": confianza, "verificar_en_terreno": verificar, "limites": LIMITES,
    }


LIMITES = [
    "Ningún satélite ve la napa: el mapa ordena dónde mirar primero, no dice dónde hay agua ni a qué profundidad.",
    "El térmico de Landsat es la temperatura de la superficie a media mañana en 3 a 4 días de verano, con píxeles de 100 m. Un suelo frío "
    "puede ser humedad, pero también sombra de ladera, bosque o suelo claro: solo apoya al mapa, no cambia ningún nivel.",
    "Los pozos de la DGA son los de su red de observación de niveles, no el catastro de pozos de particulares: que no haya ninguno cerca "
    "no quiere decir que nadie haya perforado en la zona.",
    "El estado del sector hidrogeológico viene de una capa de la DGA; la resolución puede haber cambiado después de su fecha de actualización.",
    "La geología (SERNAGEOMIN) no se pudo consultar: sus servidores no respondieron. Sin ella no se sabe si bajo el predio hay roca, "
    "arcilla o grava que guarde agua.",
]
