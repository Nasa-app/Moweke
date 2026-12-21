"""Las comunas de Chiloe y el tiempo de cada una, para la pantalla que se ve sin tener predio.

El punto es el pueblo cabecera de la comuna (coordenadas revisadas el 15-nov-2026),
no un deslinde. El cliente solo elige una comuna de esta lista: nunca manda coordenadas, asi que el servidor no consulta
puntos arbitrarios. Las consultas se guardan en memoria unos minutos para no repetirlas por cada visita."""
from __future__ import annotations

import time

from services import cliente_metno

COMUNAS: dict[str, tuple[float, float]] = {
    "Ancud": (-41.8707, -73.8162),
    "Castro": (-42.4721, -73.7732),
    "Chonchi": (-42.6239, -73.775),
    "Curaco de Vélez": (-42.4389, -73.6012),
    "Dalcahue": (-42.3785, -73.6501),
    "Puqueldón": (-42.6, -73.6746),
    "Queilén": (-42.889, -73.4742),
    "Quellón": (-43.1182, -73.6166),
    "Quemchi": (-42.1439, -73.4751),
    "Quinchao": (-42.4709, -73.4914),
}

VIGENCIA_S = 30 * 60
HELADA_MAX_C = 0.0   # una minima de 0 °C o menos en el pronostico se avisa como helada posible

_cache: dict[str, tuple[float, dict]] = {}


DIAS_HELADA = 7


def resumir(crudo: dict, lon: float) -> dict:
    """De la respuesta de MET Norway al resumen de la zona: el tiempo de ahora, la lluvia que queda en el dia y la
    primera helada pronosticada en los proximos DIAS_HELADA dias (hoy incluido, aunque ya haya pasado parte)."""
    diario = cliente_metno.diario(crudo, lon, horas_minimas=1).iloc[:DIAS_HELADA]
    primera_helada = next((f.date().isoformat() for f, m in diario["tmin"].items() if m == m and m <= HELADA_MAX_C), None)
    hoy = diario.index[0]
    lluvia = diario.at[hoy, "lluvia"]
    return {"hoy": hoy.date().isoformat(), **cliente_metno.ahora(crudo),
            "lluvia_hoy_mm": None if lluvia != lluvia else float(lluvia), "primera_helada": primera_helada}


def clima_de_zona(nombre: str, ahora: float | None = None) -> dict:
    """El resumen de la comuna `nombre` (KeyError si no esta en la lista). Reusa el ultimo dentro de VIGENCIA_S."""
    ahora = time.time() if ahora is None else ahora
    guardado = _cache.get(nombre)
    if guardado and ahora - guardado[0] < VIGENCIA_S:
        return guardado[1]
    lat, lon = COMUNAS[nombre]
    resumen = resumir(cliente_metno.consultar(lat, lon), lon)
    _cache[nombre] = (ahora, resumen)
    return resumen


MAX_PUNTOS_EN_MEMORIA = 500


def clima_en_punto(lat: float, lon: float, ahora: float | None = None) -> dict:
    """El resumen del tiempo en cualquier punto del mundo. Las coordenadas se redondean a 0,1 grado (unos 11 km): el
    pronostico no cambia a esa escala, el servidor no guarda ni consulta la ubicacion exacta, y los vecinos comparten
    la misma consulta en memoria."""
    ahora = time.time() if ahora is None else ahora
    lat, lon = round(lat, 1), round(lon, 1)
    clave = f"{lat},{lon}"
    guardado = _cache.get(clave)
    if guardado and ahora - guardado[0] < VIGENCIA_S:
        return guardado[1]
    resumen = resumir(cliente_metno.consultar(lat, lon), lon)
    if len(_cache) >= MAX_PUNTOS_EN_MEMORIA:
        _cache.pop(next(iter(_cache)))
    _cache[clave] = (ahora, resumen)
    return resumen
