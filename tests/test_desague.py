"""Canal de desague: lluvia de diseno, caudal, seccion por Manning y excesos del pronostico."""
import numpy as np
import pandas as pd
import pytest

import desague as de


def historia(maximos):
    out = {}
    for i, m in enumerate(maximos):
        idx = pd.date_range(f"{2000 + i}-01-01", periods=365, freq="D")
        lluvia = np.zeros(365)
        lluvia[100] = m
        out[2000 + i] = pd.DataFrame({"tmin": 5.0, "tmax": 15.0, "lluvia": lluvia}, index=idx)
    return out


def test_gumbel_t10():
    x = np.array([40, 50, 60, 70, 80], float)
    assert de.gumbel(x, 10) == pytest.approx(60 + 1.3046 * np.std(x, ddof=1), abs=0.05)


def test_lluvia_diseno_calcula_con_los_anios_que_haya_y_avisa_si_son_pocos():
    r = de.lluvia_diseno(historia([40, 45, 50, 55, 60, 65, 70, 75, 80, 85]))
    assert r["disponible"] and r["mm"] == pytest.approx(82.2, abs=0.2) and r["ano_maximo"] == 2009
    assert r["confianza"] == "normal" and r["anios_recomendados"] == 10
    pocos = de.lluvia_diseno(historia([40, 55, 70, 85, 100]))
    assert pocos["disponible"] and pocos["anios"] == 5 and pocos["confianza"] == "baja" and pocos["mm"] > 0
    assert de.lluvia_diseno(historia([50, 60]))["disponible"]


def test_sin_dos_anios_no_se_puede_calcular():
    for h in ({}, historia([50])):
        r = de.lluvia_diseno(h)
        assert r["disponible"] is False and r["minimo"] == 2 and r["anios"] == len(h)


def test_el_canal_se_disena_con_pocos_anios():
    r = de.disenar(historia([40, 55, 70, 85, 100]), 50_000)
    assert r["lluvia_diseno"]["confianza"] == "baja" and r["caudal_l_s"] > 0 and r["seccion"]["fondo_m"] > 0
    assert r["coef_escorrentia"] == de.COEF_ESCORRENTIA and r["manning_n"] == de.MANNING_N_TIERRA   # los supuestos viajan con el calculo


def test_caudal_y_seccion_cumplen_manning():
    q = de.caudal_l_s(80, 50_000)                         # 5 ha, 80 mm
    assert q == pytest.approx(0.6 * 80 * 50_000 / 86400)
    s = de.seccion(q, 0.3)
    b, y = s["fondo_m"], s["altura_agua_m"]
    assert de._manning(b, y, 1.0, 0.003, 0.03) * 1000 == pytest.approx(q, rel=0.03)
    assert s["profundidad_m"] >= y + 0.1


def test_avisos_velocidad_y_techo():
    assert de.seccion(5, 0.05)["avisos"][0]["tipo"] == "se_embanca"
    assert de.seccion(2000, 5)["avisos"][0]["tipo"] == "erosiona"
    r = de.disenar(historia([40, 45, 50, 55, 60, 65, 70, 75, 80, 85]), 60 * 10000, largo_m=100)
    assert {"tipo": "dividir_sectores", "ha_max": 50} in r["avisos"] and r["excavacion_m3"] > 0


def test_proximos_excesos():
    ex = pd.Series([0.0, 12.0], index=pd.date_range("2026-12-18", periods=2))
    r = de.proximos_excesos(ex, 5000, 10)
    assert r == [{"fecha": "2026-12-19", "exceso_mm": 12.0, "m3": 60, "horas": round(60 / 36, 1)}]
