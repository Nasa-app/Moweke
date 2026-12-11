"""
Cliente Open-Meteo v0.1 -- pronostico diario a 16 dias mas los ultimos dias ya
transcurridos, REST sin clave. Es la unica fuente del proyecto que mira hacia adelante:
POWER llega hasta hace ~3 dias y CR2MET hasta hace ~9 (medido el 14-nov-2026).

VERIFICADO POR EJECUCION contra Castro (-42.48, -73.76): 21 dias (5 pasados + 16 de
pronostico), sin nulos, mismas columnas y unidades que cliente_power.consultar_power()
(tmin/tmax en C, lluvia en mm, rh en %, radiacion en MJ/m2/dia) -- el motor consume
cualquiera de las dos sin cambios.

Tres advertencias reales:
  - NO es una fuente NASA ni una observacion: es salida de modelos numericos. Los dias
    "pasados" que devuelve son el analisis del modelo, no una medicion de estacion.
  - El uso gratuito es solo no comercial (condiciones de open-meteo.com); un despliegue
    comercial necesita su plan de pago.
  - Responde para la celda del modelo mas cercana, no para el punto exacto: en la prueba
    devolvio la celda (-42.4956, -73.7206) con elevacion 0 m para un punto a 76 msnm.
"""
from __future__ import annotations

import pandas as pd
import requests

URL_BASE = "https://api.open-meteo.com/v1/forecast"

MAPEO_COLUMNAS = {
    "temperature_2m_min": "tmin", "temperature_2m_max": "tmax", "precipitation_sum": "lluvia",
    "relative_humidity_2m_mean": "rh", "shortwave_radiation_sum": "radiacion",
    "weather_code": "codigo_tiempo",   # codigo WMO del dia: 0 despejado ... 3 cubierto, 6x lluvia, 7x nieve, 9x tormenta
}

# Dato por hora de la misma consulta: sirve para el ganado (indice de calor a la hora mas calida y viento del dia).
MAPEO_HORARIO = {"temperature_2m": "temp", "relative_humidity_2m": "rh", "wind_speed_10m": "viento"}
HORAS_MINIMAS_POR_DIA = 20

DIAS_PRONOSTICO_MAX = 16  # tope real de la API
DIAS_PASADOS_MAX = 92     # idem, para `past_days` (probado en vivo: devuelve los 92)


def consultar_pronostico(lat: float, lon: float, dias: int = DIAS_PRONOSTICO_MAX, dias_pasados: int = 5,
                          timeout: int = 20) -> pd.DataFrame:
    """Un dia por fila, desde `dias_pasados` atras hasta `dias` adelante (hoy incluido),
    en la zona horaria local del punto. Los valores que la API no tenga quedan en NaN."""
    params = {
        "latitude": lat, "longitude": lon, "daily": ",".join(MAPEO_COLUMNAS),
        "forecast_days": dias, "past_days": dias_pasados, "timezone": "auto",
    }
    params["hourly"] = ",".join(MAPEO_HORARIO)
    r = requests.get(URL_BASE, params=params, timeout=timeout)
    r.raise_for_status()
    datos = r.json()
    diario = datos["daily"]
    df = pd.DataFrame({nombre: pd.Series(diario[col], dtype=float) for col, nombre in MAPEO_COLUMNAS.items()})
    df.index = pd.to_datetime(diario["time"])
    return df.join(resumen_horario(datos.get("hourly")))


def resumen_horario(horario: dict | None) -> pd.DataFrame:
    """Del dato por hora, una fila por dia con lo que el ganado necesita y el dato diario no da: `thi_max` (el indice
    temperatura-humedad mas alto del dia, con la humedad de esa hora y no la media del dia), `viento_medio_kmh` y
    `viento_max_kmh`. Un dia con menos de 20 horas validas queda sin valor: mejor un hueco que un numero a medias."""
    columnas = ["thi_max", "viento_medio_kmh", "viento_max_kmh"]
    if not horario or not horario.get("time"):
        return pd.DataFrame(columns=columnas, dtype=float)
    h = pd.DataFrame({nombre: pd.Series(horario.get(col), dtype=float) for col, nombre in MAPEO_HORARIO.items()})
    h.index = pd.to_datetime(horario["time"])
    t_f = h["temp"] * 1.8 + 32.0
    h["thi"] = t_f - 0.55 * (1.0 - h["rh"] / 100.0) * (t_f - 58.0)
    por_dia = h.groupby(h.index.normalize())
    validas = por_dia["thi"].count()
    out = pd.DataFrame({"thi_max": por_dia["thi"].max(), "viento_medio_kmh": por_dia["viento"].mean(),
                        "viento_max_kmh": por_dia["viento"].max()})
    out.loc[validas < HORAS_MINIMAS_POR_DIA, ["thi_max", "viento_medio_kmh", "viento_max_kmh"]] = float("nan")
    return out.round(1)


URL_HISTORIA = "https://archive-api.open-meteo.com/v1/archive"
COLUMNAS_HISTORIA = {"temperature_2m_min": "tmin", "temperature_2m_max": "tmax", "precipitation_sum": "lluvia",
                     "et0_fao_evapotranspiration": "et0_pm", "shortwave_radiation_sum": "radiacion"}


def consultar_historia(lat: float, lon: float, inicio: str, fin: str, timeout: int = 90) -> pd.DataFrame:
    """Clima diario historico de la celda de reanalisis (ERA5) mas cercana, de `inicio` a `fin`
    ('YYYY-MM-DD'): tmin y tmax (C), lluvia (mm), ET0 de Penman-Monteith FAO-56 (mm) y radiacion
    (MJ/m2/dia). VERIFICADO el 15-nov-2026: 35 anos (12.784 dias) de un predio de Chiloe en 13 s, sin
    huecos. Es modelo, no medicion: la celda es de ~10 km y su sesgo contra el CR2MET del predio se
    corrige despues (ingesta_predio._clima_historico). Mismas condiciones de uso que el pronostico:
    gratis solo para uso no comercial; los datos son CC BY 4.0 (ERA5, Copernicus) y piden atribucion.
    El archivo llega con unos dias de atraso."""
    params = {"latitude": lat, "longitude": lon, "start_date": inicio, "end_date": fin,
              "daily": ",".join(COLUMNAS_HISTORIA), "timezone": "auto"}
    r = requests.get(URL_HISTORIA, params=params, timeout=timeout)
    r.raise_for_status()
    diario = r.json()["daily"]
    df = pd.DataFrame({nombre: pd.Series(diario[col], dtype=float) for col, nombre in COLUMNAS_HISTORIA.items()})
    df.index = pd.to_datetime(diario["time"])
    return df


def consultar_hoy(lat: float, lon: float, dias: int = 7, timeout: int = 20) -> dict:
    """Lo que se ve de una zona sin registro: el tiempo de ahora (temperatura, humedad, viento, codigo WMO) y el
    resumen diario de hoy y los proximos dias (minima, maxima, lluvia, codigo). Respuesta cruda de la API."""
    params = {
        "latitude": lat, "longitude": lon, "forecast_days": dias, "timezone": "auto", "wind_speed_unit": "kmh",
        "current": "temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code",
        "daily": "temperature_2m_min,precipitation_sum,weather_code",
    }
    r = requests.get(URL_BASE, params=params, timeout=timeout)
    r.raise_for_status()
    return r.json()
