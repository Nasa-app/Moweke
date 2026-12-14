"""Riego por surcos: dimension, horas por grupo y programa por dia habil."""
import pytest

import surcos as su


def test_dimensionar():
    d = su.dimensionar(5000, 10, largo_m=100, distancia_m=0.7)
    assert d["n_surcos"] == 72 and d["surcos_a_la_vez"] == 10 and d["grupos"] == 8


def test_criddle_limita_y_canal_chico():
    d = su.dimensionar(5000, 0.5, largo_m=100, caudal_surco_l_s=2.0, pendiente_pct=1.0)
    assert d["caudal_surco_l_s"] == 0.63 and d["surcos_a_la_vez"] == 1
    assert {a["tipo"] for a in d["avisos"]} == {"canal_menor_que_un_surco", "caudal_limitado_por_pendiente"}


def test_horas_por_grupo():
    # 40 mm x 100 m x 0,7 m = 2800 L a 1 L/s
    assert su.horas_por_grupo(40, 100, 0.7, 1.0) == pytest.approx(2800 / 3600)


def test_programar_salta_domingo():
    p = su.programar("2026-12-19", grupos=8, horas_grupo=2.0, horas_dia=8, dias_semana=6)   # sabado
    assert p["grupos_por_dia"] == 4
    assert [d["fecha"] for d in p["dias"]] == ["2026-12-19", "2026-12-21"]
    assert p["dias"][1]["grupos"] == [5, 8] and p["dias"][1]["horas"] == 8.0


def test_programa_semanal_y_no_alcanza():
    dim = su.dimensionar(5000, 2, largo_m=100, distancia_m=0.7)          # 72 surcos, 2 a la vez, 36 grupos
    r = su.programa_semanal([{"fecha": "2026-12-14", "bruta_mm": 45}, {"fecha": "2026-12-16", "bruta_mm": 45}],
                            dim, horas_dia=8, dias_semana=6)
    assert r["programas"][0]["no_alcanza"] is True and r["programas"][1]["no_alcanza"] is False
    assert r["semanas"][0]["semana"] == "2026-12-14"
