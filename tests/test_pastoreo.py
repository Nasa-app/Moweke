"""Pastoreo rotativo: UA, segmentos, NDVI -> pasto, tasa, potreros y avisos del techo v1. Reglas de la semilla."""
import pandas as pd
import pytest

import motor_pastoreo as mp
from test_motor_ganado import REGLAS

HOY = pd.Timestamp("2026-10-20")


def test_unidades_animal():
    ua = mp.unidades_animal({"vaca": 10, "vaquilla_novillo": 5, "ternero": 5, "oveja": 20}, REGLAS)
    assert ua["ua"] == pytest.approx(10 + 3.5 + 2 + 3)
    assert ua["cabezas"] == 40
    with pytest.raises(ValueError):
        mp.unidades_animal({"cabra": 3}, REGLAS)


def test_consumo_por_peso_de_ua():
    assert mp.consumo_ua_kg(REGLAS) == {"min": 9.0, "max": 13.5}     # 450 kg x 2-3 %


def test_segmento():
    assert mp.segmento(5, REGLAS) == {"segmento": "autoconsumo", "ocupacion_dias": [3, 7]}
    assert mp.segmento(5.1, REGLAS)["segmento"] == "comercial"


def test_curva_ndvi():
    assert mp.pasto_por_ndvi(0.7, REGLAS) == pytest.approx(2500)
    assert mp.pasto_por_ndvi(0.5, REGLAS) == pytest.approx(1500)
    assert mp.pasto_por_ndvi(0.1, REGLAS) == 0.0


def test_tasa_por_satelite_y_ajuste_ks():
    serie = [{"fecha": HOY - pd.Timedelta(days=20), "ndvi": 0.55}, {"fecha": HOY - pd.Timedelta(days=5), "ndvi": 0.70}]
    t = mp.tasa_crecimiento(serie, HOY, 12.0, 1.0, 0.5, REGLAS)
    assert t["metodo"] == "satelite"
    assert t["tasa"] == pytest.approx((2500 - 1750) / 15 * 0.5, abs=0.1)


def test_tasa_cae_al_modelo_si_baja_el_ndvi():
    serie = [{"fecha": HOY - pd.Timedelta(days=20), "ndvi": 0.7}, {"fecha": HOY - pd.Timedelta(days=5), "ndvi": 0.5}]
    t = mp.tasa_crecimiento(serie, HOY, 10.0, 1.0, 1.0, REGLAS)
    assert t["metodo"] == "modelo_clima" and t["tasa"] == pytest.approx(30.0)


def test_radar_rellena_solo_sin_optico():
    base = HOY - pd.Timedelta(days=60)
    opticos = [{"fecha": base + pd.Timedelta(days=10 * i), "ndvi": 0.4 + 0.05 * i} for i in range(5)]
    radar = [{"fecha": o["fecha"], "vv": -15 + 2 * i} for i, o in enumerate(opticos)]
    radar.append({"fecha": base + pd.Timedelta(days=55), "vv": -5.0})
    serie = mp.serie_ndvi(opticos, radar)
    rellenos = [p for p in serie if p["fuente"] == "radar"]
    assert len(rellenos) == 1 and rellenos[0]["ndvi"] == pytest.approx(0.65, abs=0.01)


def test_plan_autoconsumo():
    p = mp.plan_pastoreo({"vaca": 3, "ternero": 2}, 4.0, 2500, 25.0, REGLAS)
    assert p["ua"]["ua"] == 3.8 and p["segmento"] == "autoconsumo" and p["descanso_dias"] == 40
    # 3,8 UA x 13,5 kg x 5 d / 1000 kg = 0,26 ha < 0,5: se usa 0,5 ha y se alarga la ocupacion
    assert p["area_potrero_ha"] == {"min": 0.5, "max": 0.5}
    assert p["ocupacion_elegida_dias"] == 9 and p["n_potreros"] == 6
    assert [a["tipo"] for a in p["avisos"]] == ["potrero_bajo_minimo"]
    assert p["agua_bebida"] == {"min_l_dia": 137, "max_l_dia": 291, "con_tmax_c": 32}   # 3,8 UA x 450 kg: 8 y 17 L por 100 kg


def test_plan_superficie_insuficiente_y_techo():
    p = mp.plan_pastoreo({"vaca": 70}, 20.0, None, None, REGLAS)
    tipos = {a["tipo"] for a in p["avisos"]}
    assert p["segmento"] == "comercial" and p["descanso_metodo"] == "defecto"
    assert {"superficie_insuficiente", "dividir_rebano"} <= tipos


def test_plan_sin_pasto_utilizable():
    p = mp.plan_pastoreo({"vaca": 2}, 2.0, 1200, None, REGLAS)
    assert p["area_potrero_ha"] is None and p["avisos"][0]["tipo"] == "sin_pasto_utilizable"


def test_agua_de_bebida_sale_de_la_misma_regla_que_ganado():
    assert "agua_bebida_ua" not in REGLAS
    una = mp.agua_bebida(1.0, REGLAS)
    assert una == {"min_l_dia": 36, "max_l_dia": 76, "con_tmax_c": 32}    # 450 kg: 8 y 17 L por 100 kg, de agua_bovino_l_100kg
    assert mp.agua_bebida(0, REGLAS)["max_l_dia"] == 0
    cambiada = {**REGLAS, "agua_bovino_l_100kg": {**REGLAS["agua_bovino_l_100kg"],
                                                   "valor": {"tmax_umbral_c": 30, "crecimiento": 20, "lactante": 18, "seca_o_toro": 10}}}
    assert mp.agua_bebida(2.0, cambiada) == {"min_l_dia": 90, "max_l_dia": 180, "con_tmax_c": 30}
