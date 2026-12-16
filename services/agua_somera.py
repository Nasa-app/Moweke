"""
Donde conviene buscar agua somera primero: un mapa de 3 niveles sobre la grilla del predio.

Ningun satelite ve el agua subterranea. Esto cruza tres indicios indirectos por celda y los ordena:
  - HAND (ASF/NASA sobre Copernicus GLO-30): metros sobre el cauce al que drena. Cerca del cauce la napa suele estar
    mas arriba.
  - Posicion en el relieve (GLO-30): que tan baja queda la celda dentro del predio y cuantas celdas le entregan su
    agua (D8 sobre las celdas de la grilla). Los bajos juntan agua.
  - Verdor de fin de verano (Sentinel-2, febrero y marzo en el hemisferio sur): una celda que sigue mas verde que el
    resto del predio cuando casi no llueve toma agua de abajo, no de la lluvia. Es el unico indicio que separa una napa
    real del agua de invierno.

Filtro de nadi: un bajo que en verano NO esta mas verde que el resto junta agua de lluvia en invierno (en Chiloe, sobre
el fierrillo de los nadis) pero no muestra agua permanente. No sube de "segunda opcion" y se marca.

Sin verdor de verano no hay evidencia de agua permanente: ninguna celda llega a "buscar primero".

Bajo HA_MIN_CONFIABLE (el mismo corte del sistema hidrico) la grilla de 30 m no separa sectores: se entrega un solo
nivel para todo el predio.

Es una orientacion para buscar en terreno, nunca un "aqui hay agua". La confirmacion es la lista de chequeo y, antes
de pagar un pozo, un sondeo electrico vertical.
"""
from __future__ import annotations

import math
from statistics import median

HA_MIN_CONFIABLE = 2.0

# HAND (m) -> puntaje. Criterio de lectura, no un umbral hidrogeologico.
HAND_PUNTAJE = ((2.0, 1.0), (5.0, 0.6), (10.0, 0.3))

PESO_HAND, PESO_RELIEVE, PESO_VERDOR = 0.35, 0.30, 0.35
NIVEL_PRIMERO, NIVEL_SEGUNDO = 0.6, 0.35
VERDOR_SIGMAS_PLENO = 2.0       # una celda 2 desviaciones robustas sobre la mediana del predio suma el verdor completo
CELDAS_MIN_VERDOR = 0.5         # parte de las celdas con verdor de verano para usarlo
BAJO_FUERTE = 0.6               # una celda con relieve o HAND sobre esto es un "bajo" (candidata a nadi)

NIVELES = ("primero", "segundo", "poco")


def _puntaje_hand(hand_m: float | None) -> float | None:
    if hand_m is None:
        return None
    for tope, puntaje in HAND_PUNTAJE:
        if hand_m <= tope:
            return puntaje
    return 0.0


def _acumulacion(altitud: dict[tuple[int, int], float]) -> dict[tuple[int, int], int]:
    """Cuantas celdas drenan por cada una (incluida ella), con D8 sobre los indices de la grilla."""
    destino = {}
    for (i, j), z in altitud.items():
        mejor, dest = 0.0, None
        for di in (-1, 0, 1):
            for dj in (-1, 0, 1):
                vecina = (i + di, j + dj)
                if vecina == (i, j) or vecina not in altitud:
                    continue
                pend = (z - altitud[vecina]) / math.hypot(di, dj)
                if pend > mejor:
                    mejor, dest = pend, vecina
        destino[(i, j)] = dest
    acum = {k: 1 for k in altitud}
    for k in sorted(altitud, key=lambda k: -altitud[k]):
        if destino[k] is not None:
            acum[destino[k]] += acum[k]
    return acum


def _puntaje_relieve(altitud: dict[tuple[int, int], float]) -> dict[tuple[int, int], float]:
    """Mitad que tan baja queda la celda en el predio, mitad cuanta agua le llega (log de la acumulacion)."""
    if len(altitud) < 2:
        return {k: 0.5 for k in altitud}
    orden = sorted(altitud, key=lambda k: altitud[k])
    n = len(orden)
    bajo = {k: 1 - pos / (n - 1) for pos, k in enumerate(orden)}
    acum = _acumulacion(altitud)
    tope = math.log(max(acum.values())) or 1.0
    return {k: round(0.5 * bajo[k] + 0.5 * math.log(acum[k]) / tope, 3) for k in altitud}


def _puntaje_verdor(verano: dict[tuple[int, int], float]) -> dict[tuple[int, int], float]:
    """Cuanto mas verde que el resto del predio queda la celda a fin de verano: 0 en la mediana o bajo ella, 1 a
    VERDOR_SIGMAS_PLENO desviaciones robustas (MAD) sobre ella."""
    valores = list(verano.values())
    centro = median(valores)
    mad = median(abs(v - centro) for v in valores) * 1.4826 or 0.02   # predio parejo: 0,02 de NDVI como escala minima
    return {k: round(max(0.0, min(1.0, (v - centro) / mad / VERDOR_SIGMAS_PLENO)), 3) for k, v in verano.items()}


def _nivel(puntaje: float, con_verdor: bool, nadi: bool) -> str:
    if puntaje >= NIVEL_PRIMERO and con_verdor and not nadi:
        return "primero"
    return "segundo" if puntaje >= NIVEL_SEGUNDO else "poco"


def evaluar(celdas: list[dict], hectareas: float) -> dict:
    """celdas: [{'i', 'j', 'altitud_m', 'hand_m', 'ndvi_verano'}] (None donde falta el dato). Devuelve el nivel de cada
    celda, el del predio y que indicios se usaron."""
    altitud = {(c["i"], c["j"]): c["altitud_m"] for c in celdas if c.get("altitud_m") is not None}
    if not altitud:
        return {"disponible": False, "motivo": "sin_relieve"}
    verano = {(c["i"], c["j"]): c["ndvi_verano"] for c in celdas if c.get("ndvi_verano") is not None}
    con_verdor = len(verano) >= CELDAS_MIN_VERDOR * len(altitud)
    relieve = _puntaje_relieve(altitud)
    verdor = _puntaje_verdor(verano) if con_verdor else {}
    hand = {(c["i"], c["j"]): _puntaje_hand(c.get("hand_m")) for c in celdas}

    salida = []
    for c in celdas:
        k = (c["i"], c["j"])
        if k not in altitud:
            continue
        partes = [(PESO_RELIEVE, relieve[k])]
        if hand.get(k) is not None:
            partes.append((PESO_HAND, hand[k]))
        if con_verdor and k in verdor:
            partes.append((PESO_VERDOR, verdor[k]))
        puntaje = sum(p * v for p, v in partes) / sum(p for p, _ in partes)
        bajo = max(relieve[k], hand.get(k) or 0.0) >= BAJO_FUERTE
        nadi = con_verdor and k in verdor and bajo and verdor[k] == 0.0
        salida.append({"i": c["i"], "j": c["j"], "nivel": _nivel(puntaje, con_verdor and k in verdor, nadi),
                       "puntaje": round(puntaje, 3), "nadi": nadi,
                       "indicios": {"hand": hand.get(k), "relieve": relieve[k], "verdor": verdor.get(k)}})

    conteo = {n: sum(1 for s in salida if s["nivel"] == n) for n in NIVELES}
    mejor = next(n for n in NIVELES if conteo[n] or n == "poco")
    por_celda = hectareas >= HA_MIN_CONFIABLE
    return {"disponible": True, "por_celda": por_celda, "motivo": None if por_celda else "predio_chico",
            "nivel_predio": mejor, "conteo": conteo, "con_verdor_verano": con_verdor,
            "con_hand": any(v is not None for v in hand.values()),
            "celdas_nadi": sum(1 for s in salida if s["nadi"]),
            "celdas": salida if por_celda else []}
