"""cliente_cmip6: la celda del predio, el cambio mes a mes sobre el clima medido y los indicadores de xclim."""
import os
import sys

import numpy as np
import pandas as pd
import pytest
import xarray as xr

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "services"))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from services import cliente_cmip6 as c6  # noqa: E402
from services import multianual as ma  # noqa: E402


def archivo_prueba(delta_tmax=1.0, factor_lluvia=0.9):
    """Una grilla de 3x3 celdas de 0,25 grados en Chiloe con tres modelos; la celda de la esquina es mar (NaN)."""
    lat, lon = np.array([-42.75, -42.5, -42.25]), np.array([-74.0, -73.75, -73.5])
    forma = (3, 2, 12, 3, 3)
    escala = np.array([0.5, 1.0, 1.5])[:, None, None, None, None]        # los modelos calientan distinto
    dtmax = np.full(forma, delta_tmax) * escala
    dtmin = np.full(forma, delta_tmax / 2) * escala
    fll = np.full(forma, factor_lluvia)
    for a in (dtmax, dtmin, fll):
        a[:, :, :, 0, 0] = np.nan
    dims = ("modelo", "escenario", "mes", "lat", "lon")
    return xr.Dataset({"delta_tmin": (dims, dtmin), "delta_tmax": (dims, dtmax), "factor_lluvia": (dims, fll)},
                      coords={"modelo": ["A", "B", "C"], "escenario": ["ssp245", "ssp585"], "mes": np.arange(1, 13),
                              "lat": lat, "lon": lon},
                      attrs={"periodo_base": "1995-2014", "periodo_futuro": "2031-2050"})


@pytest.fixture
def datos(monkeypatch):
    ds = archivo_prueba()
    monkeypatch.setattr(c6, "_datos", lambda: ds)
    return ds


def anio(a, tmin=4.0, tmax=14.0, lluvia=3.0):
    idx = pd.date_range(f"{a}-01-01", f"{a}-12-31", freq="D")
    return pd.DataFrame({"tmin": tmin, "tmax": tmax, "lluvia": lluvia}, index=idx)


def test_el_cambio_es_la_mediana_de_los_modelos_con_su_rango(datos):
    c = c6.cambio_en_punto(-42.5, -73.75, "ssp245")
    assert c["mensual"]["delta_tmax"].tolist() == [1.0] * 12 and c["mensual"]["factor_lluvia"].iloc[0] == pytest.approx(0.9)
    r = c["resumen"]
    assert r["temp_c"] == 0.75 and r["temp_c_rango"] == [0.38, 1.12]      # (tmin + tmax) / 2 de cada modelo
    assert r["lluvia_pct"] == -10.0 and r["modelos"] == ["A", "B", "C"]


def test_un_predio_que_cae_en_una_celda_de_mar_usa_la_de_tierra_mas_cercana(datos):
    c = c6.cambio_en_punto(-42.76, -74.01, "ssp585")
    assert c is not None and (c["resumen"]["celda"]["lat"], c["resumen"]["celda"]["lon"]) != (-42.75, -74.0)


def test_fuera_de_chile_o_sin_archivo_no_hay_cambio(datos, monkeypatch):
    assert c6.cambio_en_punto(40.4, -3.7, "ssp245") is None
    assert c6.cambio_en_punto(-42.5, -73.75, "ssp126") is None
    monkeypatch.setattr(c6, "_datos", lambda: None)
    assert c6.cambio_en_punto(-42.5, -73.75, "ssp245") is None


def test_un_ano_reciente_recibe_solo_el_tramo_que_le_falta():
    assert c6.fraccion_hasta(2004, 2040) == pytest.approx(1.0)
    assert c6.fraccion_hasta(2022, 2040) == pytest.approx(0.5)
    assert c6.fraccion_hasta(2045, 2040) == 0.0


def test_aplicar_suma_la_temperatura_y_multiplica_la_lluvia_por_mes():
    mensual = pd.DataFrame({"delta_tmin": 0.5, "delta_tmax": np.arange(1, 13, dtype=float), "factor_lluvia": 0.8},
                           index=range(1, 13))
    out = c6.aplicar(anio(2020), mensual, 0.5)
    assert out.loc["2020-01-15", "tmax"] == 14.5 and out.loc["2020-12-15", "tmax"] == 20.0
    assert out.loc["2020-06-01", "tmin"] == 4.25 and out.loc["2020-06-01", "lluvia"] == pytest.approx(2.7)


def test_los_indicadores_cuentan_heladas_calor_rachas_secas_y_grados_dia():
    df = anio(2021)
    df.loc["2021-07-01":"2021-07-10", "tmin"] = -2.0          # 10 heladas
    df.loc["2021-01-01":"2021-01-05", "tmax"] = 28.0          # 5 dias de calor
    df.loc["2021-02-01":"2021-02-20", "lluvia"] = 0.0         # 20 dias secos seguidos
    ind = c6.indicadores([df])
    assert ind["dias_helada"] == 10 and ind["dias_calor"] == 5 and ind["racha_seca_max_dias"] == 20
    assert ind["grados_dia"] > 0 and ind["anios"] == 1
    assert c6.indicadores([]) is None


def test_el_ranking_con_cmip6_usa_el_cambio_de_los_modelos_y_trae_indicadores(datos):
    from catalogo_prueba import correr, repo_prueba, sitio_de
    historia = {a: anio(a, tmin=4.0 + 0.02 * (a - 1991), tmax=14.0 + 0.02 * (a - 1991)) for a in range(1991, 2026)}
    cmip6 = c6.cambio_en_punto(-42.5, -73.75, "ssp585")
    _, obs = correr(ma.ranking_multianual(sitio_de("chiloe"), repo_prueba(), historia, None, None))
    _, mod = correr(ma.ranking_multianual(sitio_de("chiloe"), repo_prueba(), historia, None, None, cmip6=cmip6))
    assert obs["escenario"] == "observado" and "cmip6" not in obs
    assert mod["escenario"] == "cmip6" and mod["cmip6"]["escenario"] == "ssp585"
    rec, proy = mod["indicadores"]["reciente"], mod["indicadores"]["proyectado"]
    assert proy["grados_dia"] > rec["grados_dia"]                        # mas calor, mas grados-dia


@pytest.mark.skipif(not os.path.exists(c6.ARCHIVO), reason="sin database/cmip6_chile.nc")
def test_el_archivo_real_calienta_chiloe_y_mas_con_emisiones_altas():
    c6._datos.cache_clear()
    media, alta = (c6.cambio_en_punto(-42.48, -73.76, e)["resumen"] for e in ("ssp245", "ssp585"))
    assert 0 < media["temp_c"] < alta["temp_c"] < 2 and len(media["modelos"]) == 5
    assert media["periodo_base"] == "1995-2014" and media["periodo_futuro"] == "2031-2050"
