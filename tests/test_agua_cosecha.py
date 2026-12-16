"""Agua por cosecha y calendario semanal de riego."""
import numpy as np
import pandas as pd
import pytest

import agua_cosecha as ac
from riego import calendario_semanal


def test_riego_diario_repone_al_pasar_raw():
    r = ac.riego_diario(np.full(10, 5.0), np.zeros(10), taw=60, raw=20)
    assert list(np.nonzero(r["riego_mm"])[0]) == [4, 9]
    assert r["riego_mm"].sum() == pytest.approx(50)


def test_lluvia_que_sobra_no_cuenta():
    r = ac.riego_diario(np.array([5.0, 5.0, 5.0]), np.array([0.0, 30.0, 0.0]), taw=60, raw=20)
    assert r["lluvia_efectiva_mm"] == pytest.approx(5.0)


def test_rippl():
    assert ac.volumen_a_acumular(np.array([10, 10, 0, 10]), 0.0, margen=0) == 30
    assert ac.volumen_a_acumular(np.array([10, 10, 0, 10]), 5.0, margen=0) == 10


def test_necesidad_temporada():
    idx = pd.date_range("2025-10-01", periods=100, freq="D")
    t = ac.necesidad_temporada(pd.Series(5.0, index=idx), pd.Series(0.0, index=idx), idx[0], idx[-1],
                               taw=60, raw=20, eficiencia=0.5, superficie_m2=1000, bebida_m3_dia=0.1)
    assert t["neta_mm"] == 500 and t["bruta_mm"] == 1000 and t["bruta_m3"] == 1000
    assert t["volumen_acumular_m3"] == pytest.approx((1000 + 10) * 1.25, abs=1)
    assert t["acumular_l_m2"] == pytest.approx(1262.5, abs=1)   # 1262,5 m3 / 1000 m2
    with pytest.raises(ValueError):
        ac.necesidad_temporada(pd.Series(5.0, index=idx), pd.Series(0.0, index=idx), idx[0], idx[-1],
                               60, 20, 0, 1000)


def test_resumen_normal_y_seco():
    temporadas = {2015 + i: {"etc_mm": 600, "lluvia_efectiva_mm": 100, "neta_mm": 300 + 50 * i, "bruta_mm": 0,
                             "bruta_m3": 0, "volumen_acumular_m3": 0, "acumular_l_m2": 0, "n_riegos": 10} for i in range(6)}
    r = ac.resumen_anios(temporadas)
    assert r["normal"]["neta_mm"] == 425 and r["seco"]["neta_mm"] == 500 and r["ano_parecido_al_seco"] == 2019
    assert ac.resumen_anios(dict(list(temporadas.items())[:3]))["disponible"] is False


def test_calendario_semanal():
    idx = pd.date_range("2026-12-07", periods=21, freq="D")         # lunes
    hor = pd.Series(["observado"] * 7 + ["pronostico"] * 10 + ["estimado"] * 4, index=idx)
    agua = pd.Series(1.0, index=idx)
    cal = calendario_semanal(pd.Series(5.0, index=idx), pd.Series(0.0, index=idx), hor, agua, 60, 20,
                             idx[7], eficiencia=0.8)
    assert cal["disponible"] and cal["fin"] == idx[16].date().isoformat()
    assert [s["semana"] for s in cal["semanas"]] == ["2026-12-14", "2026-12-21"]
    assert cal["semanas"][0]["riegos"][0] == {"fecha": "2026-12-18", "neta_mm": 25, "bruta_mm": 31}


def test_temporadas_historicas_con_el_motor():
    from datetime import date

    import catalogo_especies as ce
    import main
    from catalogo_prueba import LAT, clima_prueba, correr, repo_prueba
    from motor_estres import ParametrosAgua

    c = correr(ce.construir_cultivo("papa_t", None, repo_prueba(curada=True)))
    params = ParametrosAgua(zr_m=0.5, p=0.35, kc_ini=0.5, kc_med=1.15, kc_fin=0.75, ky=1.1)
    base = clima_prueba()
    base = base[["tmin", "tmax", "lluvia"]].iloc[:365]
    historia = {}
    for i, anio in enumerate(range(2015, 2022)):
        d = base.copy()
        d.index = pd.date_range(f"{anio}-01-01", periods=len(d), freq="D")
        d["lluvia"] = d["lluvia"] * (0.5 + 0.1 * i)
        historia[anio] = d
    t = main._temporadas_historicas(historia, date(2025, 10, 1), LAT, c, params, 150.0, None, None,
                                    0.75, 5000.0, 0.0, 0.0)
    assert len(t) >= 5
    r = ac.resumen_anios(t)
    assert r["disponible"] and r["seco"]["neta_mm"] >= r["normal"]["neta_mm"]


def test_estanque_capacidad_y_falta():
    assert ac.capacidad_estanque_m3(10, 5, profundidad_m=2) == 100
    assert ac.capacidad_estanque_m3(diametro_m=2, profundidad_m=1) == pytest.approx(3.1416, abs=1e-3)
    demanda = np.array([30.0, 30.0, 30.0, 30.0])
    b = ac.balance_estanque(demanda, 100)
    assert b == {"falta_m3": 20.0, "dias_con_falta": 1, "primer_dia_falta": 3}
    assert ac.balance_estanque(demanda, 100, aporte_m3_dia=7)["falta_m3"] == 0
    assert ac.aporte_necesario_m3_dia(demanda, 100) == pytest.approx(20 / 3, abs=0.02)   # lleno el 1er dia: no suma
    assert ac.aporte_necesario_m3_dia(demanda, 200) == 0.0


def test_necesidad_con_estanque():
    idx = pd.date_range("2025-10-01", periods=100, freq="D")
    t = ac.necesidad_temporada(pd.Series(5.0, index=idx), pd.Series(0.0, index=idx), idx[0], idx[-1],
                               taw=60, raw=20, eficiencia=1.0, superficie_m2=1000, capacidad_m3=200)
    assert t["falta_m3"] == pytest.approx(300) and t["aporte_necesario_m3_dia"] > 0
