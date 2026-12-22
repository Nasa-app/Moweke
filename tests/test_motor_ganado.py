"""Ganado: consumo, agua, calor, frio y esquila de un lote contra el clima del predio. Los parametros se leen de
database/seed_ganado.sql, asi que los tests tambien vigilan que la siembra de reglas sea consistente."""
import json
import os
import re

import pandas as pd
import pytest

import motor_ganado as mg

SEMILLA = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "database", "seed_ganado.sql")
FILA_REGLA = re.compile(r"\('(\w+)',\s*'(\{[^']*\})',\s*(?:'[^']*'|NULL),\s*'([CUI])',\s*'([^']*)'", re.DOTALL)


def reglas_semilla() -> dict:
    texto = open(SEMILLA, encoding="utf-8").read()
    return {m.group(1): {"valor": json.loads(m.group(2)), "confianza": m.group(3), "fuente": m.group(4)}
            for m in FILA_REGLA.finditer(texto)}


REGLAS = reglas_semilla()
HOY = pd.Timestamp("2026-07-12")        # invierno en el hemisferio sur
LAT_SUR = -42.5


def clima(filas: list[dict], inicio=HOY) -> pd.DataFrame:
    df = pd.DataFrame(filas)
    df.index = pd.date_range(inicio, periods=len(filas), freq="D")
    if "horizonte" not in df.columns:
        df["horizonte"] = "pronostico"
    return df


def lote(especie="bovino", categoria="lactante", n=10, peso=500.0, esquila=None):
    return {"especie": especie, "categoria": categoria, "n_animales": n, "peso_prom_kg": peso, "fecha_esquila": esquila}


def test_la_siembra_de_reglas_trae_todas_las_claves_con_confianza_y_fuente():
    assert len(REGLAS) == 19
    for clave, r in REGLAS.items():
        assert r["confianza"] in "CUI" and r["fuente"], clave


def test_thi_con_los_valores_del_paquete():
    assert mg.thi(25, 50) == pytest.approx(71.775)
    assert mg.thi(30, 60) == pytest.approx(79.84)


def test_la_temperatura_efectiva_resta_un_grado_f_por_milla_de_viento():
    assert mg.temperatura_efectiva_c(2.0, 16.09344, 1.0) == pytest.approx(2.0 - 10 * 5 / 9, abs=1e-3)
    assert mg.temperatura_efectiva_c(2.0, 0.0, 1.0) == 2.0


def test_la_estacion_depende_del_hemisferio():
    assert mg.estacion("2026-07-15", -42) == "invierno"
    assert mg.estacion("2026-07-15", 40) == "verano"
    assert mg.estacion("2026-01-10", -42) == "verano"
    assert mg.estacion("2026-04-10", -42) == "otono"
    assert mg.estacion("2026-10-01", -42) == "primavera"
    assert mg.estacion("2026-10-01", 40) == "otono"


def test_consumo_de_materia_seca_es_un_rango_para_bovinos_y_un_valor_para_ovejas():
    c = mg.consumo_ms(lote(n=40, peso=500), REGLAS)
    assert (c["min"], c["max"]) == (400.0, 600.0) and c["confianza"] == "C"
    o = mg.consumo_ms(lote("ovino", "lactancia", n=100, peso=70), REGLAS)
    assert (o["min"], o["max"]) == (196.0, 196.0) and o["confianza"] == "U"


def test_agua_de_bovinos_solo_con_maxima_de_32_o_mas():
    assert mg.agua_l_dia(lote(n=10, peso=500), 33.0, REGLAS)["max"] == 850
    assert mg.agua_l_dia(lote("bovino", "seca_o_toro", n=10, peso=500), 33.0, REGLAS)["max"] == 400
    assert mg.agua_l_dia(lote(), 30.0, REGLAS) is None
    assert mg.agua_l_dia(lote(), None, REGLAS) is None
    assert mg.agua_l_dia(lote(), float("nan"), REGLAS) is None


def test_agua_de_ovinos_es_un_rango_por_categoria_y_no_hay_para_mantencion():
    a = mg.agua_l_dia(lote("ovino", "lactancia", n=100, peso=70), 15.0, REGLAS)
    assert (a["min"], a["max"]) == (760, 1140)
    assert mg.agua_l_dia(lote("ovino", "mantencion", n=100, peso=70), 15.0, REGLAS) is None


def test_calor_en_bovinos_por_niveles_de_thi():
    c = clima([{"thi_max": 79.9, "tmax": 29, "tmin": 12}, {"thi_max": 85, "tmax": 31, "tmin": 14},
               {"thi_max": 91, "tmax": 35, "tmin": 15}])
    r = mg.evaluar_lote(lote(), c, HOY, LAT_SUR, REGLAS)
    por_fecha = {a["primer_dia"]: a for a in r["alertas"] if a["tipo"] == "calor"}
    assert [por_fecha[d]["severidad"] for d in ("2026-07-12", "2026-07-13", "2026-07-14")] == ["atencion", "alta", "critica"]
    assert r["alertas"][0]["severidad"] == "critica"      # ordenadas de mayor a menor severidad


def test_dias_seguidos_con_la_misma_severidad_son_una_alerta():
    c = clima([{"thi_max": 75, "tmax": 28, "tmin": 12}, {"thi_max": 77, "tmax": 29, "tmin": 12},
               {"thi_max": 76, "tmax": 28, "tmin": 12}, {"thi_max": 60, "tmax": 20, "tmin": 10}])
    alertas = mg.evaluar_lote(lote(), c, HOY, LAT_SUR, REGLAS)["alertas"]
    calor = [a for a in alertas if a["tipo"] == "calor"]
    assert len(calor) == 1
    assert (calor[0]["primer_dia"], calor[0]["ultimo_dia"], calor[0]["valor"]) == ("2026-07-12", "2026-07-14", 77.0)


def test_una_noche_calida_alerta_aunque_el_thi_sea_bajo():
    c = clima([{"thi_max": 60, "tmax": 25, "tmin": 22}])
    a = mg.evaluar_lote(lote(), c, HOY, LAT_SUR, REGLAS)["alertas"]
    assert a[0]["severidad"] == "atencion" and a[0]["datos"]["motivo"] == "noche_calida"


def test_sin_thi_horario_se_aproxima_con_el_diario_y_se_dice():
    c = clima([{"tmax": 30, "rh": 60, "tmin": 12}])
    a = mg.evaluar_lote(lote(), c, HOY, LAT_SUR, REGLAS)["alertas"][0]
    assert a["datos"]["thi_fuente"] == "diario_aproximado" and a["valor"] == pytest.approx(79.8)
    assert a["severidad"] == "atencion"


def test_calor_en_ovinos_por_la_maxima():
    c = clima([{"tmax": 24, "tmin": 10}, {"tmax": 26, "tmin": 10}, {"tmax": 31, "tmin": 10}])
    a = mg.evaluar_lote(lote("ovino", "mantencion"), c, HOY, LAT_SUR, REGLAS)["alertas"]
    assert [(x["primer_dia"], x["severidad"]) for x in a] == [("2026-07-14", "alta"), ("2026-07-13", "atencion")]


def test_frio_en_bovinos_con_pelaje_seco_es_un_aviso_menor():
    # media del dia 3,5 C; con 10 mph de viento se siente a -2,06 C; el limite seco de invierno es 0 C: 1,8 % por C
    c = clima([{"tmin": 1, "tmax": 6, "lluvia": 0, "viento_medio_kmh": 16.09344}])
    a = mg.evaluar_lote(lote(), c, HOY, LAT_SUR, REGLAS)["alertas"]
    assert len(a) == 1 and a[0]["tipo"] == "frio" and a[0]["severidad"] == "info"
    assert a[0]["valor"] == pytest.approx(3.7, abs=0.05) and a[0]["datos"]["pelaje_mojado"] is False


def test_frio_con_lluvia_pide_mas_energia_y_hereda_la_confianza_mas_baja():
    c = clima([{"tmin": 3, "tmax": 8, "lluvia": 5, "viento_medio_kmh": 16.09344}])
    a = mg.evaluar_lote(lote(), c, HOY, LAT_SUR, REGLAS)["alertas"][0]
    # media 5,5 C, se siente a -0,06 C; limite mojado 15 C: 15,06 C bajo el limite a 3,6 % por C
    assert a["severidad"] == "alta" and a["valor"] == pytest.approx(54.2, abs=0.1)
    assert a["datos"]["lct_c"] == 15 and a["confianza"] == "U" and a["datos"]["cc_minima"] == 5
    assert a["datos"]["temperatura_media_c"] == 5.5


def test_un_tramo_de_frio_trae_el_valor_de_cada_dia_y_no_solo_el_peor():
    dias = clima([{"tmin": 0, "tmax": 6, "lluvia": 10.0, "viento_medio_kmh": 20.0},
                  {"tmin": 1, "tmax": 7, "lluvia": 10.0, "viento_medio_kmh": 20.0}])
    a = [x for x in mg.evaluar_lote(lote(), dias, HOY, LAT_SUR, REGLAS)["alertas"] if x["tipo"] == "frio"]
    valores = [v for x in a for v in x["valores"]]
    assert len(valores) == 2 and valores[0] > valores[1]
    assert all(x["valor"] == max(x["valores"]) for x in a)


def test_sin_frio_no_hay_alerta():
    c = clima([{"tmin": 3, "tmax": 8, "lluvia": 0, "viento_medio_kmh": 0}])
    assert mg.evaluar_lote(lote(), c, HOY, LAT_SUR, REGLAS)["alertas"] == []


def test_post_esquila_alerta_dentro_de_los_14_dias_si_hace_frio_llueve_o_hay_viento():
    o = lote("ovino", "mantencion", esquila="2026-07-10")
    c = clima([{"tmin": 5, "tmax": 12, "lluvia": 0, "viento_max_kmh": 10},
               {"tmin": 12, "tmax": 18, "lluvia": 0, "viento_max_kmh": 10},
               {"tmin": 12, "tmax": 18, "lluvia": 6, "viento_max_kmh": 45}])
    a = [x for x in mg.evaluar_lote(o, c, HOY, LAT_SUR, REGLAS)["alertas"] if x["tipo"] == "post_esquila"]
    assert [(x["primer_dia"], x["datos"]["motivos"]) for x in a] == [("2026-07-12", ["frio"]),
                                                                       ("2026-07-14", ["lluvia", "viento"])]
    assert a[0]["valor"] == 40.0 and a[0]["confianza"] == "I"


def test_pasados_los_14_dias_de_la_esquila_ya_no_alerta():
    o = lote("ovino", "mantencion", esquila="2026-06-20")
    c = clima([{"tmin": 2, "tmax": 8, "lluvia": 10, "viento_max_kmh": 50}])
    assert [x for x in mg.evaluar_lote(o, c, HOY, LAT_SUR, REGLAS)["alertas"] if x["tipo"] == "post_esquila"] == []


def test_solo_se_mira_de_hoy_hacia_adelante():
    c = clima([{"thi_max": 95, "tmax": 38, "tmin": 22}, {"thi_max": 60, "tmax": 20, "tmin": 10}], inicio=HOY - pd.Timedelta(days=1))
    assert [a for a in mg.evaluar_lote(lote(), c, HOY, LAT_SUR, REGLAS)["alertas"] if a["tipo"] == "calor"] == []


def test_lo_que_no_tiene_parametro_queda_en_sin_parametro_y_no_se_inventa():
    c = clima([{"tmin": 10, "tmax": 20, "lluvia": 0}])
    bovino = mg.evaluar_lote(lote(), c, HOY, LAT_SUR, REGLAS)
    assert bovino["agua_l_dia"] is None and "agua_bovino_bajo_umbral" in bovino["sin_parametro"]
    oveja = mg.evaluar_lote(lote("ovino", "mantencion"), c, HOY, LAT_SUR, REGLAS)
    assert "agua_ovino_mantencion" in oveja["sin_parametro"] and "frio_ovino" in oveja["sin_parametro"]


def test_sin_reglas_no_hay_numeros_ni_alertas():
    c = clima([{"thi_max": 95, "tmax": 38, "tmin": 22, "lluvia": 0}])
    r = mg.evaluar_lote(lote(), c, HOY, LAT_SUR, {})
    assert r["consumo_ms_kg_dia"] is None and r["agua_l_dia"] is None and r["alertas"] == []
    assert "consumo_ms" in r["sin_parametro"]


def test_los_dias_sin_dato_no_alertan():
    c = clima([{"thi_max": float("nan"), "tmax": float("nan"), "tmin": float("nan"), "lluvia": float("nan")}])
    assert mg.evaluar_lote(lote(), c, HOY, LAT_SUR, REGLAS)["alertas"] == []


def test_el_frio_se_mide_con_la_temperatura_media_y_no_con_la_minima():
    # minima de 9 C en un dia de verano con maxima de 18 C y pelaje mojado: media 13,5 C, solo 5,4 % extra (aviso menor)
    c = clima([{"tmin": 9, "tmax": 18, "lluvia": 5, "viento_medio_kmh": 0}])
    a = mg.evaluar_lote(lote(), c, HOY, LAT_SUR, REGLAS)["alertas"][0]
    assert a["severidad"] == "info" and a["valor"] == pytest.approx(5.4, abs=0.05)


@pytest.mark.parametrize("tmin,tmax,severidad,extra", [(6, 14, "info", 18.0), (4, 12, "atencion", 25.2), (0, 8, "atencion", 39.6), (-2, 6, "alta", 46.8)])
def test_los_niveles_de_severidad_del_frio_siguen_la_energia_extra(tmin, tmax, severidad, extra):
    # pelaje mojado (limite 15 C), sin viento: la energia extra es 3,6 % por cada grado bajo 15 de la media del dia
    c = clima([{"tmin": tmin, "tmax": tmax, "lluvia": 5, "viento_medio_kmh": 0}])
    a = mg.evaluar_lote(lote(), c, HOY, LAT_SUR, REGLAS)["alertas"][0]
    assert a["severidad"] == severidad and a["valor"] == pytest.approx(extra, abs=0.1)
