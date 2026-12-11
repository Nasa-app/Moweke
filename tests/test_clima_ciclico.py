import sys

import pandas as pd

sys.path.insert(0, "services")
from services.catalogo_especies import _clima_ciclico  # noqa: E402


def _anio(a, tmax, lluvia=1.0):
    idx = pd.date_range(f"{a}-01-01", f"{a}-12-31", freq="D")
    return pd.DataFrame({"tmin": 5.0, "tmax": tmax, "lluvia": lluvia, "rh": 60.0}, index=idx)


def test_con_el_ano_siguiente_real_el_verano_del_ciclo_es_el_que_viene_y_no_el_que_paso():
    c = _clima_ciclico(_anio(2024, 20.0), _anio(2025, 35.0))
    assert c.loc["2025-02-01", "tmax"] == 35.0


def test_sin_ano_siguiente_se_repite_el_mismo_ano():
    c = _clima_ciclico(_anio(2024, 20.0))
    assert c.loc["2025-02-01", "tmax"] == 20.0


def test_un_ano_siguiente_incompleto_no_se_usa():
    corto = _anio(2025, 35.0).loc[:"2025-03-31"]
    assert _clima_ciclico(_anio(2024, 20.0), corto).loc["2025-02-01", "tmax"] == 20.0


def test_la_lluvia_de_un_hueco_corto_no_se_inventa():
    df = _anio(2024, 20.0, lluvia=0.0)
    df.loc["2024-05-01", "lluvia"] = 20.0
    df.loc["2024-05-02":"2024-05-04", "lluvia"] = float("nan")
    c = _clima_ciclico(df)
    assert list(c.loc["2024-05-01":"2024-05-05", "lluvia"]) == [20.0, 0.0, 0.0, 0.0, 0.0]


def test_un_hueco_de_mas_de_3_dias_devuelve_none():
    df = _anio(2024, 20.0)
    df.loc["2024-05-01":"2024-05-05", "tmin"] = float("nan")
    assert _clima_ciclico(df) is None
