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


def _serie(valores, inicio="2026-12-14"):          # lunes
    import pandas as pd
    return pd.Series(valores, index=pd.date_range(inicio, periods=len(valores), freq="D"), dtype=float)


def test_rotacion_reparte_grupos_y_salta_domingo():
    dim = su.dimensionar(5000, 6, largo_m=100, distancia_m=0.7)          # 72 surcos, 6 a la vez, 12 grupos
    r = su.rotacion(_serie([5.0] * 7), _serie([0.0] * 7), dr0_mm=30, taw_mm=90, raw_mm=31.5, dim=dim,
                    horas_dia=8, dias_semana=6, eficiencia=0.75, superficie_m2=5000)
    dias = r["semanas"][0]["dias"]
    assert dias[0]["grupos"] and all(d["horas"] <= 8.0 for d in dias)
    assert dias[6]["habil"] is False and dias[6]["grupos"] == []
    regados = [g for d in dias for g in d["grupos"]]
    assert regados[:12] == list(range(1, 13))                            # pasa por todos, en orden


def test_rotacion_salta_por_lluvia_y_desagua():
    dim = su.dimensionar(5000, 6, largo_m=100, distancia_m=0.7)
    r = su.rotacion(_serie([4.0, 4.0]), _serie([60.0, 0.0]), dr0_mm=20, taw_mm=90, raw_mm=31.5, dim=dim,
                    horas_dia=8, dias_semana=6, eficiencia=0.75, superficie_m2=5000)
    d0 = r["semanas"][0]["dias"][0]
    assert d0["grupos"] == [] and len(d0["saltados"]) == 12             # llovio: todos se saltan
    assert d0["exceso_mm"] == 40 and d0["exceso_m3"] == 200
    assert d0["horas_desague"] == round(200 / (6 * 3.6), 1)


def test_rotacion_avisa_grupo_que_sufre():
    dim = su.dimensionar(5000, 0.5, largo_m=100, distancia_m=0.7)       # canal chico: 1 surco a la vez
    r = su.rotacion(_serie([6.0] * 10), _serie([0.0] * 10), dr0_mm=25, taw_mm=90, raw_mm=31.5, dim=dim,
                    horas_dia=8, dias_semana=6, eficiencia=0.75, superficie_m2=5000)
    assert r["avisos_rotacion"] and r["avisos_rotacion"][0]["tipo"] == "grupo_sufre"
