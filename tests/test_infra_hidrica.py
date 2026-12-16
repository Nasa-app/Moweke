"""Planificar infraestructura, sistema hidrico: motor puro, sin base de datos."""
import numpy as np
import pandas as pd
import pytest

import infra_hidrica as ih

DEMANDA = {"disponible": True, "anios": 10, "ano_parecido_al_seco": 2019, "margen_volumen": 0.25,
           "normal": {"neta_mm": 300.0, "volumen_acumular_m3": 450.0, "dias": 150.0},
           "seco": {"neta_mm": 400.0, "volumen_acumular_m3": 600.0, "dias": 150.0}}
RELIEVE = {"disponible": True, "confiable": True, "desnivel_m": 30.0, "alto": {"altitud_m": 130.0},
           "bajo": {"altitud_m": 100.0}}


def plan(**extra):
    base = dict(demanda=DEMANDA, hectareas=2.0, superficie_m2=10_000, relieve=RELIEVE, pendiente_pct=5.0,
                arcilla_pct=30.0, arena_pct=30.0, ghi_kwh_m2_dia=6.0)
    return ih.planificar(**{**base, **extra})


def test_pendiente_alta_descarta_surco_y_aspersion():
    ok, fuera = ih.metodos_posibles(25.0, 30, 30)
    assert ok == ["goteo"] and {f["metodo"]: f["motivo"] for f in fuera} == {
        "aspersion": "pendiente_alta", "surco": "pendiente_alta"}


def test_suelo_arenoso_descarta_surco():
    ok, fuera = ih.metodos_posibles(1.0, 5, 85)
    assert "surco" not in ok and fuera == [{"metodo": "surco", "motivo": "suelo_arenoso"}]


def test_pendiente_desconocida_no_descarta():
    ok, _ = ih.metodos_posibles(None, None, None)
    assert ok == ["goteo", "aspersion", "surco"]


def test_ningun_metodo_posible():
    r = plan(pendiente_pct=40.0)
    assert r["disponible"] is False and r["motivo"] == "ningun_metodo"


def test_sin_demanda_no_calcula():
    assert plan(demanda={"disponible": False, "motivo": "pocos_anios"})["motivo"] == "pocos_anios"


def test_devuelve_hasta_tres_ordenadas():
    r = plan()
    c = r["combinaciones"]
    assert 1 <= len(c) <= 3
    claves = [(-x["cobertura_ano_seco_pct"], x["trabajo"]) for x in c]
    assert claves == sorted(claves)


def test_goteo_demanda_menos_agua_que_surco():
    r = plan(pendiente_pct=1.0)
    por_metodo = {}
    for x in ih.metodos_posibles(1.0, 30, 30)[0]:
        e = {"goteo": 0.9, "aspersion": 0.75, "surco": 0.55}[x]
        por_metodo[x] = 400 * 10_000 / 1000 / e
    assert por_metodo["goteo"] < por_metodo["surco"]
    assert all(x["demanda_m3"]["seco"] > x["demanda_m3"]["normal"] for x in r["combinaciones"])


def test_gravedad_no_alcanza_para_aspersion_en_predio_de_poco_desnivel():
    relieve = {**RELIEVE, "desnivel_m": 20.0}                  # carga 10 m < 30 m del aspersor
    r = plan(relieve=relieve, pendiente_pct=2.0)
    combos = {(x["metodo_riego"], x["fuente_presion"]) for x in r["combinaciones"]}
    assert ("aspersion", "gravedad") not in combos


def test_sin_relieve_confiable_solo_bombeo_y_baja_confianza():
    r = plan(relieve={"disponible": True, "confiable": False, "desnivel_m": 3.0, "alto": {"altitud_m": 10.0}})
    assert all(x["fuente_presion"] == "bombeo_solar" for x in r["combinaciones"])
    assert all(x["confianza"] != "alta" for x in r["combinaciones"])
    assert "desnivel_del_predio_el_dem_de_30_m_no_alcanza" in r["combinaciones"][0]["verificar_en_terreno"]


def test_cobertura_sube_con_aporte():
    sin = plan()["combinaciones"][0]["cobertura_ano_seco_pct"]
    con = plan(aporte_m3_dia=20.0)["combinaciones"][0]["cobertura_ano_seco_pct"]
    assert con >= sin and con <= 100.0


def test_estanque_que_no_cabe_se_limita_y_dice_cuanto_falta():
    e = ih.estanque(1_000_000, hectareas=1.0)
    assert e["cabe"] is False and e["falta_m3"] > 0 and e["volumen_util_m3"] < 1_000_000


def test_estanque_que_cabe():
    e = ih.estanque(500, hectareas=5.0)
    assert e["cabe"] and e["volumen_util_m3"] == 500 and e["falta_m3"] == 0
    h = ih.ESTANQUE_PROFUNDIDAD_UTIL_M
    v = h / 3 * (e["fondo_lado_m"] ** 2 + e["espejo_lado_m"] ** 2 + e["fondo_lado_m"] * e["espejo_lado_m"])
    assert v == pytest.approx(500, rel=0.02)


def test_bombeo_solar_formula():
    # 100 m3 a 10 m + 0 de presion: 100*11,5*9,81/3600/0,5 = 6,27 kWh; / (5 * 0,75) = 1,67 kWp
    b = ih.bombeo_solar(100, 10, 5.0)
    assert b["energia_bomba_kwh_dia"] == pytest.approx(6.27, abs=0.01) and b["kwp"] == pytest.approx(1.67, abs=0.01)
    assert ih.bombeo_solar(100, 10, None)["disponible"] is False


def test_bebederos_cubren_250_m():
    assert ih.bebederos(30, 60, 10)["n_minimo"] == 1
    b = ih.bebederos(30, 60, 50)
    assert b["n_minimo"] == 3 and b["litros_dia"] == 1800 and b["distancia_max_m"] == 250.0


def test_zonas_anegables():
    assert ih.zonas_anegables({"clase": None})["disponible"] is False
    z = ih.zonas_anegables({"clase": "muy_cerca", "parte_muy_cerca": 0.2, "hand_minimo_m": 0.4})
    assert z["evitar_estanque_y_bodega"] and z["umbral_m"] == 2.0


def test_clima_extremo():
    rng = np.random.default_rng(0)
    h = {a: pd.DataFrame({"tmin": rng.normal(2, 4, 365), "tmax": rng.normal(20, 8, 365)},
                         index=pd.date_range(f"{a}-01-01", periods=365)) for a in range(2010, 2020)}
    r = ih.clima_extremo(h)
    assert r["disponible"] and r["proteger_helada"] and r["dias_helada"]["maximo"] >= r["dias_helada"]["mediana"]
    assert ih.clima_extremo(dict(list(h.items())[:3]))["disponible"] is False


def test_ganado_estanque_cubre_el_estiaje():
    r = ih.planificar_ganado(ua=30, litros_ua_dia=60, hectareas=10, relieve=RELIEVE, ghi_kwh_m2_dia=6.0)
    assert r["disponible"] and r["demanda"]["litros_dia"] == 1800 and r["demanda"]["estiaje_m3"] == 216
    assert r["combinaciones"][0]["cobertura_ano_seco_pct"] == 100.0
    assert r["bebederos"]["n_minimo"] == 1


def test_ganado_sin_relieve_confiable_va_con_bomba():
    r = ih.planificar_ganado(ua=30, litros_ua_dia=60, hectareas=10, relieve=None, ghi_kwh_m2_dia=6.0)
    assert [c["fuente_presion"] for c in r["combinaciones"]] == ["bombeo_solar"]
    assert r["combinaciones"][0]["confianza"] != "alta"


def test_ganado_sin_animales():
    assert ih.planificar_ganado(ua=0, litros_ua_dia=60, hectareas=1, relieve=None, ghi_kwh_m2_dia=5)["motivo"] == "sin_ganado"


def test_horas_sol_pico_por_hemisferio():
    ghi = [7.0, 6.0, 5.0, 3.0, 2.0, 1.5, 1.5, 2.5, 4.0, 5.0, 6.0, 7.0]
    assert ih.horas_sol_pico(ghi, -42.5) == pytest.approx(6.67, abs=0.01)
    assert ih.horas_sol_pico(ghi, 40.0) == pytest.approx(1.83, abs=0.01)
    assert ih.horas_sol_pico(None, -42.5) is None


def test_la_confianza_nunca_es_alta_y_dice_de_que_supuestos_depende():
    r = plan()
    for c in r["combinaciones"]:
        assert c["confianza"] in ("media", "baja")
        assert "estanque_lleno_al_inicio_del_estiaje" in c["confianza_limitada_por"]
        assert "fuente_que_llena_el_estanque_sin_declarar" in c["confianza_limitada_por"]
    con_fuente = plan(aporte_m3_dia=5.0)
    assert all("fuente_que_llena_el_estanque_sin_declarar" not in c["confianza_limitada_por"] for c in con_fuente["combinaciones"])
    gravedad = [c for c in r["combinaciones"] if c["fuente_presion"] == "gravedad"]
    assert gravedad and all("carga_de_gravedad_supuesta_la_mitad_del_desnivel" in c["confianza_limitada_por"] for c in gravedad)
    g = ih.planificar_ganado(ua=20, litros_ua_dia=76, hectareas=20, relieve=RELIEVE, ghi_kwh_m2_dia=5.0)
    assert all(c["confianza"] != "alta" and c["confianza_limitada_por"] for c in g["combinaciones"])
