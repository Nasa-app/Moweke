"""Planificar infraestructura, energia: motor puro."""
import pytest

import infra_energia as ie

# Sur de Chile: mucho sol en verano, poco en invierno (kWh/m2/dia, enero a diciembre)
GHI = [6.5, 5.6, 4.2, 2.6, 1.6, 1.2, 1.4, 2.2, 3.4, 4.7, 5.9, 6.4]


def test_kwh_por_kwp_mes():
    r = ie.fotovoltaica(GHI, consumo_casa_kwh_mes=120)
    assert r["kwh_por_kwp_mes"][0] == pytest.approx(6.5 * 31 * 0.75, abs=0.1)
    assert r["kwh_por_kwp_ano"] == round(sum(g * d * 0.75 for g, d in zip(GHI, ie.DIAS_MES)))


def test_aislada_se_dimensiona_por_el_peor_mes():
    r = ie.fotovoltaica(GHI, consumo_casa_kwh_mes=120)
    assert r["casa"]["kwp"] == pytest.approx(4.0 / (1.2 * 0.75), abs=0.01)
    assert r["bateria_util_kwh"] == pytest.approx(4.0 * 0.6 / (0.8 * 0.9), abs=0.05)


def test_conectada_usa_el_ano_y_no_lleva_bateria():
    aislada = ie.fotovoltaica(GHI, consumo_casa_kwh_mes=120)
    con = ie.fotovoltaica(GHI, consumo_casa_kwh_mes=120, conectada=True)
    assert con["casa"]["kwp"] < aislada["casa"]["kwp"] and con["bateria_util_kwh"] is None
    assert sum(con["casa"]["generacion_kwh_mes"]) == pytest.approx(120 * 12, rel=0.02)


def test_bombeo_comparte_paneles_y_pide_el_mes_exigente():
    r = ie.fotovoltaica(GHI, consumo_casa_kwh_mes=120, kwp_bombeo=2.0, meses_bombeo=(0, 1, 2), conectada=False)
    # el invierno (sin bombeo) sigue mandando porque la casa pide mas kWp con poco sol
    assert r["mes_exigente"] == 6 and r["kwp_total"] == pytest.approx(r["casa"]["kwp"], abs=0.01)
    corto = ie.fotovoltaica(GHI, consumo_casa_kwh_mes=10, kwp_bombeo=5.0, meses_bombeo=(0, 1, 2))
    assert corto["kwp_total"] > 5.0 and corto["mes_exigente"] == 3   # marzo: bombeo + casa con menos sol


def test_sin_radiacion():
    assert ie.fotovoltaica(None, consumo_casa_kwh_mes=100)["motivo"] == "sin_radiacion"
    assert ie.fotovoltaica([1.0] * 11, consumo_casa_kwh_mes=100)["disponible"] is False
    assert ie.fotovoltaica([0.0] * 12, consumo_casa_kwh_mes=100)["disponible"] is False
    assert ie.termica(None, 4)["disponible"] is False


def test_termica():
    t = ie.termica(GHI, 4)
    assert t["litros_dia"] == 160 and t["energia_kwh_dia"] == pytest.approx(160 * 33 * 4.186 / 3600, abs=0.01)
    assert t["mes_minimo_sol"] == 6
    assert t["area_colector_m2"] == pytest.approx(t["energia_kwh_dia"] * 0.6 / (1.2 * 0.5), abs=0.1)
    assert t["aporte_kwh_mes"][0] <= t["energia_kwh_dia"] * 31 + 1       # nunca mas de lo que se consume


def test_planificar_estima_consumo_y_baja_confianza():
    r = ie.planificar(ghi_mensual=GHI, lat=-42.5, personas=4, fuente_radiacion="NASA POWER")
    assert r["supuestos"]["consumo_casa"].startswith("estimado") and r["fotovoltaica"]["casa"]["consumo_kwh_mes"] == 240
    assert r["confianza"] == "baja"
    assert "sombras_sobre_el_techo_o_el_suelo_en_invierno" in r["verificar_en_terreno"]


def test_planificar_declarado_con_bombeo_hemisferio_sur():
    r = ie.planificar(ghi_mensual=GHI, lat=-42.5, personas=4, consumo_casa_kwh_mes=200, kwp_bombeo=1.5)
    assert r["confianza"] == "media" and r["fotovoltaica"]["bombeo"]["meses"] == [11, 12, 1, 2, 3]
    assert "altura_y_caudal_reales_de_la_bomba" in r["verificar_en_terreno"]


def test_planificar_sin_radiacion():
    assert ie.planificar(ghi_mensual=None, lat=0, personas=2)["disponible"] is False
