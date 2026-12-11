import pandas as pd

from services.repositorio_clima import _cerrar_huecos


def _serie(lluvia, tmin=None):
    idx = pd.date_range("2026-03-01", periods=len(lluvia), freq="D")
    n = len(lluvia)
    return pd.DataFrame({"tmin": tmin or [5.0] * n, "tmax": [20.0] * n, "lluvia": lluvia, "rh": [60.0] * n,
                         "fuente": ["cr2met"] * n, "horizonte": ["observado"] * n}, index=idx)


def test_la_lluvia_no_se_interpola_entre_dos_dias_con_dato():
    nan = float("nan")
    s = _cerrar_huecos(_serie([20.0, nan, nan, nan, 0.0]))
    assert list(s["lluvia"]) == [20.0, 0.0, 0.0, 0.0, 0.0]
    assert s.attrs["dias_lluvia_sin_dato"] == ["2026-03-02", "2026-03-03", "2026-03-04"]


def test_la_temperatura_si_se_interpola_hasta_3_dias():
    nan = float("nan")
    s = _cerrar_huecos(_serie([1.0] * 5, tmin=[4.0, nan, nan, nan, 8.0]))
    assert list(s["tmin"]) == [4.0, 5.0, 6.0, 7.0, 8.0]


def test_un_hueco_de_temperatura_mayor_a_3_dias_corta_la_serie():
    nan = float("nan")
    s = _cerrar_huecos(_serie([1.0] * 7, tmin=[4.0, nan, nan, nan, nan, 8.0, 8.0]))
    assert len(s) == 1


def test_sin_huecos_de_lluvia_la_lista_queda_vacia():
    s = _cerrar_huecos(_serie([1.0, 2.0, 3.0]))
    assert s.attrs["dias_lluvia_sin_dato"] == []
