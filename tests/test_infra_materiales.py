"""Planificar infraestructura, materiales y normativa: motor puro."""
import pytest

import infra_materiales as im


@pytest.mark.parametrize("cap,muro,cauce,esperado", [
    (60_000, 3, True, "aprobacion_dga"),            # en cauce: sobre 50.000 m3
    (10_000, 5.5, True, "aprobacion_dga"),          # en cauce: muro sobre 5 m
    (50_000, 5, True, "sin_tramite_art_294"),       # justo en el umbral no supera
    (60_000, 3, False, "declaracion_jurada_dga"),   # fuera de cauce, entre 50.000 y 150.000
    (10_000, 6, False, "declaracion_jurada_dga"),   # fuera de cauce, muro entre 5 y 7 m
    (160_000, 3, False, "aprobacion_dga"),          # fuera de cauce, sobre 150.000
    (10_000, 7.5, False, "aprobacion_dga"),         # fuera de cauce, muro sobre 7 m
    (500, 3, False, "sin_tramite_art_294"),
    (500, 3, True, "sin_tramite_art_294"),
])
def test_tramite_segun_ley_21759(cap, muro, cauce, esperado):
    assert im.normativa_estanque(cap, muro, cauce)["tramite"] == esperado


def test_sin_saber_si_es_cauce_toma_el_peor_caso_y_pide_verificar():
    n = im.normativa_estanque(60_000, 3, None)
    assert n["tramite"] == "aprobacion_dga" and "si_el_estanque_cae_en_un_cauce_natural" in n["verificar_en_terreno"]
    assert im.normativa_estanque(500, 3, None)["tramite"] == "sin_tramite_art_294"


def test_la_cita_apunta_a_la_ley_leida():
    c = im.normativa_estanque(500, 3, False)["cita"]
    assert c["norma_id"] == "cl/bcn/1215651" and len(c["huella_version"]) == 64


def test_sello_por_suelo():
    assert im.obra_y_material_estanque(2, 35, 20)["sello"]["material"] == "arcilla_compactada"
    assert im.obra_y_material_estanque(2, 10, 75)["sello"]["material"] == "geomembrana_hdpe"
    assert im.obra_y_material_estanque(2, 30, 30)["sello"]["material"] == "geomembrana_hdpe"   # 30 no supera 30
    assert im.obra_y_material_estanque(2, None, None)["sello"]["motivo"] == "sin_textura"


def test_obra_por_pendiente():
    tipos = {p: im.obra_y_material_estanque(p, 35, 20)["obra"]["tipo"] for p in (2, 12, 25)}
    assert tipos == {2: "excavado", 12: "semi_excavado_con_muro", 25: "no_recomendado"}
    assert im.obra_y_material_estanque(None, 35, 20)["confianza"] == "baja"


def test_confianza_alta_con_todo_conocido():
    r = im.obra_y_material_estanque(2, 35, 20)
    assert r["confianza"] == "alta" and "calicata_y_prueba_de_permeabilidad" in r["verificar_en_terreno"]


@pytest.mark.parametrize("desnivel,pn", [(20, 4), (50, 10), (100, 16), (150, 25), (400, None)])
def test_clase_de_tuberia(desnivel, pn):
    # 20 m -> 2,9 bar -> PN4; 50 m -> 7,4 -> PN10; 100 m -> 14,7 -> PN16; 150 m -> 22,1 -> PN25; 400 m -> 58,8 -> sin serie
    assert im.clase_tuberia(desnivel)["clase_pn"] == pn


def test_tuberia_suma_el_bombeo_y_sin_desnivel_no_adivina():
    assert im.clase_tuberia(10, altura_bombeo_m=40)["presion_estatica_m"] == 50
    r = im.clase_tuberia(None)
    assert r["clase_pn"] is None and r["motivo"] == "sin_desnivel"


def test_paneles():
    p = im.estructura_paneles(3.0, -42.5, 5, 20, 30)
    assert p["montaje"] == "suelo_estructura_fija" and p["inclinacion_grados"] == 42 and p["orientacion"] == "norte"
    assert p["fundacion"] == "hincado_directo" and p["area_m2"] == 16.5
    assert im.estructura_paneles(3.0, -42.5, 25, 20, 30)["montaje"] == "techo_o_terraza"
    assert im.estructura_paneles(3.0, -42.5, 5, 45, 10)["fundacion"] == "pilote_hincado_profundo"
    assert im.estructura_paneles(3.0, -42.5, 5, 10, 70)["fundacion"] == "zapata_o_lastre_de_hormigon"
    assert im.estructura_paneles(0, -42.5, 5, 20, 30)["disponible"] is False


COMBO = {"estanque": {"volumen_util_m3": 800, "profundidad_util_m": 2.5, "borde_libre_m": 0.5},
         "bombeo": {"altura_dinamica_m": 20.0}}
HIDRICO = {"disponible": True, "combinaciones": [COMBO],
           "terreno": {"pendiente_pct": 3.0, "arcilla_pct": 35.0, "arena_pct": 20.0,
                       "relieve": {"confiable": True, "desnivel_m": 30.0},
                       "anegable": {"evitar_estanque_y_bodega": True}}}


def test_planificar_junta_todo():
    r = im.planificar(plan_hidrico=HIDRICO, plan_energia={"fotovoltaica": {"kwp_total": 2.5}}, lat=-42.5, en_cauce=False)
    assert r["disponible"] and r["normativa"]["tramite"] == "sin_tramite_art_294" and r["normativa"]["muro_m"] == 3.0
    assert r["estanque"]["sello"]["material"] == "arcilla_compactada"
    assert r["tuberia"]["presion_estatica_m"] == 50.0 and r["tuberia"]["clase_pn"] == 10
    assert r["paneles"]["disponible"] and r["advertencias"] == ["parte_del_predio_anegable_evitar_el_estanque"]


def test_planificar_sin_energia_ni_relieve():
    h = {**HIDRICO, "terreno": {**HIDRICO["terreno"], "relieve": {"confiable": False, "desnivel_m": 2.0}}}
    r = im.planificar(plan_hidrico=h, plan_energia=None, lat=-42.5)
    assert r["paneles"]["motivo"] == "sin_plan_de_energia" and r["tuberia"]["presion_estatica_m"] == 20.0


def test_planificar_sin_plan_o_combinacion_inexistente():
    assert im.planificar(plan_hidrico={"disponible": False}, plan_energia=None, lat=0)["motivo"] == "sin_plan_hidrico"
    assert im.planificar(plan_hidrico=HIDRICO, plan_energia=None, lat=0, indice=2)["motivo"] == "combinacion_inexistente"
