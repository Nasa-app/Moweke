"""Mapa de agua somera: 3 niveles por celda, sin verdor de verano nadie llega a 'primero', y el filtro de nadi."""
from datetime import date

import services.agua_somera as asm
from services.ingesta_predio import FUENTES_A_PEDIDO, FUENTES_AUTOMATICAS, FUENTES_DE_SITIO, ventana_fin_de_verano


def ladera(n=5, verano=None, hand_bajo=1.0):
    """Una ladera de n x n celdas que baja hacia j = 0; el HAND crece con la altura."""
    celdas = []
    for i in range(n):
        for j in range(n):
            celdas.append({"i": i, "j": j, "altitud_m": 10.0 + 3 * j, "hand_m": hand_bajo + 3 * j,
                           "ndvi_verano": None if verano is None else verano(i, j)})
    return celdas


def niveles(r):
    return {(c["i"], c["j"]): c["nivel"] for c in r["celdas"]}


def test_sin_verdor_de_verano_nadie_llega_a_primero():
    r = asm.evaluar(ladera(), hectareas=10)
    assert r["disponible"] and r["por_celda"] and not r["con_verdor_verano"]
    assert r["conteo"]["primero"] == 0
    assert r["conteo"]["segundo"] > 0
    assert niveles(r)[(2, 4)] == "poco"   # lo alto de la ladera


def test_bajo_verde_en_verano_es_primero_y_lo_alto_poco():
    r = asm.evaluar(ladera(verano=lambda i, j: 0.75 if j == 0 else 0.45), hectareas=10)
    n = niveles(r)
    assert r["con_verdor_verano"]
    assert n[(2, 0)] == "primero"
    assert n[(2, 4)] == "poco"
    assert r["nivel_predio"] == "primero"


def test_bajo_seco_en_verano_es_nadi_y_no_pasa_de_segunda():
    # el bajo junta agua (relieve y HAND altos) pero en verano no esta mas verde: agua de invierno, no napa
    r = asm.evaluar(ladera(verano=lambda i, j: 0.40 if j == 0 else 0.55 + 0.01 * i), hectareas=10)
    bajo = next(c for c in r["celdas"] if (c["i"], c["j"]) == (2, 0))
    assert bajo["nadi"] and bajo["nivel"] != "primero"
    assert r["celdas_nadi"] >= 1


def test_predio_chico_entrega_un_solo_nivel():
    r = asm.evaluar(ladera(n=2, verano=lambda i, j: 0.8 if j == 0 else 0.4), hectareas=1.2)
    assert r["disponible"] and not r["por_celda"] and r["motivo"] == "predio_chico"
    assert r["celdas"] == [] and r["nivel_predio"] in asm.NIVELES


def test_sin_relieve_no_hay_mapa():
    assert asm.evaluar([{"i": 0, "j": 0, "altitud_m": None, "hand_m": 2, "ndvi_verano": 0.5}], 10) == \
        {"disponible": False, "motivo": "sin_relieve"}


def test_sin_hand_igual_calcula():
    celdas = [{**c, "hand_m": None} for c in ladera(verano=lambda i, j: 0.8 if j == 0 else 0.4)]
    r = asm.evaluar(celdas, 10)
    assert not r["con_hand"] and niveles(r)[(2, 0)] == "primero"


def test_ventana_de_fin_de_verano():
    assert ventana_fin_de_verano(date(2026, 12, 16), -42.5) == (date(2026, 2, 1), date(2026, 3, 31))
    assert ventana_fin_de_verano(date(2026, 3, 15), -42.5) == (date(2025, 2, 1), date(2025, 3, 31))
    assert ventana_fin_de_verano(date(2026, 12, 16), 40.0) == (date(2026, 8, 1), date(2026, 9, 30))


def test_verdor_verano_solo_a_pedido():
    assert "verdor_verano" in FUENTES_A_PEDIDO
    assert "verdor_verano" not in FUENTES_AUTOMATICAS and "verdor_verano" not in FUENTES_DE_SITIO
