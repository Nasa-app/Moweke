"""
Cliente MET Norway (api.met.no, Locationforecast 2.0) -- el pronostico del predio, sin clave. Es la unica
fuente del proyecto que mira hacia adelante: POWER llega hasta hace ~3 dias y CR2MET hasta hace ~9.

Condiciones (docs.api.met.no/doc/TermsOfService): datos CC BY 4.0, uso comercial permitido con atribucion
("MET Norway"). Piden un User-Agent que identifique la aplicacion con un sitio o correo de contacto (sin el,
responden 403), menos de 20 consultas por segundo y no repetir una consulta antes de su `Expires`. Las
coordenadas van con 4 decimales como maximo. El proyecto consulta una vez al dia por predio y guarda en
memoria lo de las zonas, asi que queda muy por debajo.

Lo que entrega y lo que no, comparado con el Open-Meteo que reemplaza:
  - Unos 9 a 10 dias hacia adelante (no 16). Hora a hora los primeros ~2,5 dias y despues cada 6 horas: el
    indice de calor y el viento del ganado, que necesitan horas, salen solo para esos primeros dias.
  - Ningun dia pasado: la serie empieza en la hora actual. Los dias de hoy hacia atras quedan con lo que
    guardaron las consultas anteriores (ver ingesta_predio._pronostico).
  - Sin radiacion ni humedad del suelo.
  - Las horas vienen en UTC. El dia se arma en la hora local del predio (zona_horaria.zona_de).
"""
from __future__ import annotations

from datetime import datetime

import pandas as pd
import requests

from services.zona_horaria import zona_de

URL_BASE = "https://api.met.no/weatherapi/locationforecast/2.0/complete"
# Nombre de la aplicacion y su sitio, como piden las condiciones: sin datos de ninguna persona.
USER_AGENT = "moweke/1.0 (+https://github.com/nasa-app/moweke)"

HORAS_MINIMAS_DIA = 18   # un dia con menos horas cubiertas (hoy a media tarde, el ultimo del horizonte) da minimas y maximas a medias
KMH_POR_MS = 3.6

# Simbolo de MET Norway (sin el sufijo _day/_night/_polartwilight) -> codigo WMO como el que daba Open-Meteo, que es lo
# que guarda la capa y lo que dibuja el frontend (frontend/src/lib/tiempo.ts).
SIMBOLO_A_WMO = {
    "clearsky": 0, "fair": 1, "partlycloudy": 2, "cloudy": 3, "fog": 45,
    "lightrain": 61, "rain": 63, "heavyrain": 65,
    "lightrainshowers": 80, "rainshowers": 81, "heavyrainshowers": 82,
    "lightsleet": 66, "sleet": 67, "heavysleet": 67,
    "lightsleetshowers": 66, "sleetshowers": 67, "heavysleetshowers": 67,
    "lightsnow": 71, "snow": 73, "heavysnow": 75,
    "lightsnowshowers": 85, "snowshowers": 85, "heavysnowshowers": 86,
}
WMO_TORMENTA = 95


HORAS_MINIMAS_GANADO = 20


def resumen_horario(horario: dict | None) -> pd.DataFrame:
    """Del dato por hora, una fila por dia con lo que el ganado necesita y el dato diario no da: `thi_max` (el indice
    temperatura-humedad mas alto del dia, con la humedad de esa hora y no la media del dia), `viento_medio_kmh` y
    `viento_max_kmh`. Un dia con menos de 20 horas validas queda sin valor: mejor un hueco que un numero a medias."""
    columnas = ["thi_max", "viento_medio_kmh", "viento_max_kmh"]
    if not horario or not horario.get("time"):
        return pd.DataFrame(columns=columnas, dtype=float)
    h = pd.DataFrame({"temp": pd.Series(horario["temperature_2m"], dtype=float),
                      "rh": pd.Series(horario["relative_humidity_2m"], dtype=float),
                      "viento": pd.Series(horario["wind_speed_10m"], dtype=float)})
    h.index = pd.to_datetime(horario["time"])
    t_f = h["temp"] * 1.8 + 32.0
    h["thi"] = t_f - 0.55 * (1.0 - h["rh"] / 100.0) * (t_f - 58.0)
    por_dia = h.groupby(h.index.normalize())
    validas = por_dia["thi"].count()
    out = pd.DataFrame({"thi_max": por_dia["thi"].max(), "viento_medio_kmh": por_dia["viento"].mean(),
                        "viento_max_kmh": por_dia["viento"].max()})
    out.loc[validas < HORAS_MINIMAS_GANADO, columnas] = float("nan")
    return out.round(1)


def codigo_wmo(simbolo: str | None) -> int | None:
    """'lightrainshowers_day' -> 80. Cualquier simbolo con tormenta ('...andthunder') -> 95. Desconocido -> None."""
    if not simbolo:
        return None
    base = simbolo.split("_")[0]
    if "thunder" in base:
        return WMO_TORMENTA
    return SIMBOLO_A_WMO.get(base)


def consultar(lat: float, lon: float, timeout: int = 20) -> dict:
    """La respuesta cruda de Locationforecast para el punto."""
    r = requests.get(URL_BASE, params={"lat": round(lat, 4), "lon": round(lon, 4)},
                     headers={"User-Agent": USER_AGENT}, timeout=timeout)
    r.raise_for_status()
    return r.json()


def _pasos(crudo: dict, lon: float) -> pd.DataFrame:
    """Un renglon por paso de la serie, en hora local: cuantas horas cubre (`horas`, 1 en el tramo horario y hasta 6
    despues), temperatura, minima y maxima del paso, lluvia del paso, humedad, viento (km/h) y codigo WMO."""
    zona = zona_de(lon)
    serie = crudo["properties"]["timeseries"]
    filas = []
    for i, paso in enumerate(serie):
        datos = paso["data"]
        ahora = datos["instant"]["details"]
        hora = datetime.fromisoformat(paso["time"].replace("Z", "+00:00"))
        siguiente = datetime.fromisoformat(serie[i + 1]["time"].replace("Z", "+00:00")) if i + 1 < len(serie) else None
        if "next_1_hours" in datos:
            bloque, horas = datos["next_1_hours"], 1.0
        elif "next_6_hours" in datos:
            # El paso real hasta el siguiente renglon puede ser de 3 o 6 horas: la lluvia de 6 horas se reparte en
            # proporcion para no contarla dos veces donde los bloques se pisan.
            bloque = datos["next_6_hours"]
            horas = 6.0 if siguiente is None else min(6.0, (siguiente - hora).total_seconds() / 3600)
        else:
            continue
        detalle = bloque.get("details", {})
        temp = ahora.get("air_temperature")
        lluvia = detalle.get("precipitation_amount")
        filas.append({
            "hora": pd.Timestamp(hora.astimezone(zona)).tz_localize(None), "horas": horas, "temp": temp,
            "tmin": detalle.get("air_temperature_min", temp), "tmax": detalle.get("air_temperature_max", temp),
            "lluvia": None if lluvia is None else lluvia * (horas / 6.0 if horas > 1.0 else 1.0),
            "rh": ahora.get("relative_humidity"),
            "viento": None if ahora.get("wind_speed") is None else ahora["wind_speed"] * KMH_POR_MS,
            "codigo": codigo_wmo(bloque.get("summary", {}).get("symbol_code")),
        })
    return pd.DataFrame(filas, columns=["hora", "horas", "temp", "tmin", "tmax", "lluvia", "rh", "viento", "codigo"])


def diario(crudo: dict, lon: float, horas_minimas: float = HORAS_MINIMAS_DIA) -> pd.DataFrame:
    """Un dia local por fila, con las columnas que el resto del proyecto espera de un pronostico: tmin, tmax, lluvia,
    rh (media), codigo_tiempo (el mas severo del dia, como el codigo diario de Open-Meteo), thi_max,
    viento_medio_kmh, viento_max_kmh (solo dias con 20 horas o mas de dato horario) y `horas` (cuantas horas del dia
    cubre la serie). Los dias con menos de `horas_minimas` quedan fuera."""
    p = _pasos(crudo, lon)
    columnas = ["tmin", "tmax", "lluvia", "rh", "codigo_tiempo", "thi_max", "viento_medio_kmh", "viento_max_kmh", "horas"]
    if p.empty:
        return pd.DataFrame(columns=columnas, dtype=float)
    p = p.set_index("hora")
    dia = p.groupby(p.index.normalize())
    out = pd.DataFrame({
        "tmin": dia["tmin"].min(), "tmax": dia["tmax"].max(), "lluvia": dia["lluvia"].sum(min_count=1),
        "rh": dia["rh"].mean(), "codigo_tiempo": dia["codigo"].max(), "horas": dia["horas"].sum(),
    })
    horario = p[p["horas"] == 1.0]
    ganado = resumen_horario({"time": [h.isoformat() for h in horario.index],
                              "temperature_2m": horario["temp"].tolist(), "relative_humidity_2m": horario["rh"].tolist(),
                              "wind_speed_10m": horario["viento"].tolist()})
    out = out.join(ganado)
    out = out[out["horas"] >= horas_minimas]
    out[["tmin", "tmax", "lluvia", "rh"]] = out[["tmin", "tmax", "lluvia", "rh"]].round(1)
    return out.reindex(columns=columnas).astype(float)


def ahora(crudo: dict) -> dict:
    """El tiempo del primer paso de la serie (la hora en curso): temperatura (C), humedad (%), viento (km/h) y
    codigo WMO de la proxima hora."""
    primero = crudo["properties"]["timeseries"][0]["data"]
    d = primero["instant"]["details"]
    bloque = primero.get("next_1_hours") or primero.get("next_6_hours") or {}
    return {"temperatura_c": d.get("air_temperature"), "humedad_relativa": d.get("relative_humidity"),
            "viento_kmh": None if d.get("wind_speed") is None else round(d["wind_speed"] * KMH_POR_MS, 1),
            "codigo_tiempo": codigo_wmo(bloque.get("summary", {}).get("symbol_code"))}
