"""Open-Meteo por hora: el indice de calor y el viento del dia que necesita el ganado."""
import math

import pandas as pd

import cliente_openmeteo as om


def horas(dia: str, n: int, temp: float, rh: float, viento: float, racha=None):
    t = pd.date_range(dia, periods=n, freq="h")
    v = [viento] * n
    if racha is not None:
        v[-1] = racha
    return {"time": [x.isoformat() for x in t], "temperature_2m": [temp] * n,
            "relative_humidity_2m": [rh] * n, "wind_speed_10m": v}


def unir(*bloques):
    out = {"time": [], "temperature_2m": [], "relative_humidity_2m": [], "wind_speed_10m": []}
    for b in bloques:
        for k in out:
            out[k] += b[k]
    return out


def test_un_dia_completo_da_thi_maximo_y_viento_medio_y_maximo():
    r = om.resumen_horario(horas("2026-07-12", 24, 30.0, 60.0, 12.0, racha=36.0))
    fila = r.loc[pd.Timestamp("2026-07-12")]
    assert fila["thi_max"] == 79.8 and fila["viento_medio_kmh"] == 13.0 and fila["viento_max_kmh"] == 36.0


def test_un_dia_con_pocas_horas_queda_sin_valor():
    r = om.resumen_horario(unir(horas("2026-07-12", 24, 30.0, 60.0, 12.0), horas("2026-07-13", 10, 30.0, 60.0, 12.0)))
    assert r.loc[pd.Timestamp("2026-07-12")].notna().all()
    assert all(math.isnan(v) for v in r.loc[pd.Timestamp("2026-07-13")])


def test_sin_dato_horario_devuelve_una_tabla_vacia_con_las_columnas():
    for vacio in (None, {}, {"time": []}):
        r = om.resumen_horario(vacio)
        assert list(r.columns) == ["thi_max", "viento_medio_kmh", "viento_max_kmh"] and r.empty
