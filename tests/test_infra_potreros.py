"""Division del predio en potreros: areas, bajos humedos, agua, dibujo corregido y el endpoint, sin red ni base."""
import math

import numpy as np
import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from rasterio.transform import from_origin
from shapely.geometry import shape
from shapely.ops import unary_union

import main
import services.infra_potreros as ip
import services.repositorio_infra as ri
from test_ganado_api import PARCELA, USUARIO, Resultado, SesionFalsa, correr
from test_pastoreo_api import entorno as entorno_pastoreo  # noqa: F401

LON0, LAT0 = -73.47, -42.14
MX = 111_320 * math.cos(math.radians(LAT0))
DESCANSOS = {"primavera": 20, "invierno": 55}


def predio(puntos):
    return {"type": "Polygon", "coordinates": [[[LON0 + x / MX, LAT0 + y / 110_540] for x, y in [*puntos, puntos[0]]]]}


CUADRADO = predio([(0, 0), (200, 0), (200, 200), (0, 200)])                                     # 4 ha
ELE = predio([(0, 0), (400, 0), (400, 150), (180, 150), (180, 330), (0, 330)])
T = from_origin(LON0 - 0.001, LAT0 + 0.004, 1 / 3600, 1 / 3600)


def hand(humedas=()):
    h = np.full((25, 30), 12.0)
    for c in humedas:
        h[:, c] = 1.0
    return [{"altitud": h, "transform": T}]


def _plan(per, n, **k):
    t = ip.terreno(per, k.pop("hand", hand()), None, k.pop("excluir", []))
    return t, ip.planificar(t, ip.dividir(t, n), 7, DESCANSOS, k.pop("agua", []))


@pytest.mark.parametrize("per", [CUADRADO, ELE, predio([(0, 0), (80, -10), (120, 700), (30, 710)])])
@pytest.mark.parametrize("n", [2, 5, 8])
def test_cubre_todo_sin_encimarse_y_con_areas_parecidas(per, n):
    _, p = _plan(per, n)
    formas = [shape(x["geometria"]) for x in p["potreros"]]
    assert len(formas) == n and all(f.is_valid for f in formas)
    total = sum(f.area for f in formas)
    assert unary_union(formas).area == pytest.approx(total, rel=0.002)
    assert total == pytest.approx(shape(per).area, rel=0.01)
    has = [x["ha"] for x in p["potreros"]]
    assert max(has) < 1.6 * min(has)


def test_cuadrado_en_cuatro_da_cuadrados_y_un_bebedero_central():
    _, p = _plan(CUADRADO, 4)
    assert [x["ha"] for x in p["potreros"]] == [1.0] * 4
    assert p["cerco_m"] == pytest.approx(400, abs=8)
    assert len(p["bebederos"]) == 1 and p["bebederos"][0]["potreros"] == [1, 2, 3, 4]
    assert p["bebederos"][0]["distancia_max_m"] == pytest.approx(141, abs=3)


def test_franjas_por_estacion():
    _, p = _plan(CUADRADO, 4)
    for e in p["estaciones"].values():
        for x in e["potreros"]:
            assert x["dias_por_franja"] <= 7.5 and len(x["lineas"]) == x["franjas"] - 1
    assert p["estaciones"]["invierno"]["potreros"][0]["franjas"] == 3


def test_el_bajo_humedo_queda_fuera_de_los_potreros():
    t, p = _plan(CUADRADO, 4, hand=hand((6, 7, 8)))
    assert p["apartado"]["humedo"]["ha"] > 0.5
    humedo = shape(p["apartado"]["humedo"]["geometria"])
    assert all(shape(x["geometria"]).intersection(humedo).area < 0.02 * humedo.area for x in p["potreros"])


def test_casi_todo_humedo_no_se_aparta_y_avisa():
    t = ip.terreno(CUADRADO, hand(range(30)), None, [])
    assert t["humedo"].is_empty and t["avisos"][0]["tipo"] == "casi_todo_humedo"


def test_predio_chico_no_usa_el_relieve():
    t = ip.terreno(predio([(0, 0), (120, 0), (120, 120), (0, 120)]), hand((5, 6, 7)), None, [])
    assert t["humedo"].is_empty and t["avisos"][0]["tipo"] == "predio_chico_para_relieve"


def test_arboles_y_zonas_marcadas_se_apartan():
    c = np.full((90, 110), 30, np.uint8)
    c[:, :25] = 10
    zona = predio([(150, 150), (200, 150), (200, 200), (150, 200)])["coordinates"][0]
    t = ip.terreno(CUADRADO, None, [{"clase": c, "transform": from_origin(LON0 - 0.001, LAT0 + 0.004, 1 / 12000, 1 / 12000)}], [zona])
    assert t["arboles"].area > 1000 and t["excluir"].area == pytest.approx(2500, rel=0.02)
    assert all(p.intersection(t["excluir"]).area < 1 for p in ip.dividir(t, 4))


def test_agua_lejos_en_potrero_enorme():
    _, p = _plan(predio([(0, 0), (900, 0), (900, 900), (0, 900)]), 2)
    assert "agua_lejos" in {a["tipo"] for a in p["avisos"]} and all(b["lejos"] for b in p["bebederos"])


def test_manguera_desde_el_agua_marcada():
    _, sin = _plan(CUADRADO, 4)
    _, con = _plan(CUADRADO, 4, agua=[{"lon": CUADRADO["coordinates"][0][0][0], "lat": LAT0}])
    assert sin["manguera_m"] is None and con["manguera_m"] == pytest.approx(141, abs=3)


def _anillos(p):
    return [x["geometria"]["coordinates"] for x in p["potreros"]]


def test_los_vecinos_comparten_postes_y_moverlos_se_mide():
    t, p = _plan(CUADRADO, 4)
    centro = p["bebederos"][0]["punto"]
    dibujo = _anillos(p)
    assert sum(centro in a[0] for a in dibujo) == 4
    nuevo = [centro[0] + 30 / MX, centro[1]]
    movido = [[[nuevo if c == centro else c for c in a] for a in q] for q in dibujo]
    potreros, motivo = ip.leer_dibujo(t, movido)
    assert motivo is None
    q = ip.planificar(t, potreros, 7, DESCANSOS, [])
    has = sorted(x["ha"] for x in q["potreros"])
    assert has[0] < 0.9 and has[-1] > 1.1 and sum(has) == pytest.approx(4, abs=0.02)


def test_un_roce_entre_potreros_se_recorta():
    t, p = _plan(CUADRADO, 2)
    a, b = _anillos(p)
    este = max(x for x, _ in a[0])
    corrido = [[[x + 3 / MX if x == este else x, y] for x, y in a[0]]]      # 3 m dentro del vecino
    potreros, motivo = ip.leer_dibujo(t, [corrido, b])
    assert motivo is None
    assert potreros[0].intersection(potreros[1]).area == pytest.approx(0, abs=0.01)
    assert sum(q.area for q in potreros) == pytest.approx(t["predio"].area, rel=0.001)


def test_dibujo_malo_dice_por_que():
    t, p = _plan(CUADRADO, 2)
    a, b = _anillos(p)
    assert ip.leer_dibujo(t, [a, a])[1] == "potreros_encimados"
    lejos = [[[x + 1, y] for x, y in a[0]]]
    assert ip.leer_dibujo(t, [lejos, b])[1] == "potrero_muy_chico"
    c = CUADRADO["coordinates"][0]
    assert ip.leer_dibujo(t, [[[c[0], c[2], c[1], c[3], c[0]]], b])[1] == "potrero_cruzado"


# ---------------------------------------------------------------- endpoint
@pytest.mark.parametrize("cuerpo", [
    {}, {"cabezas": {}}, {"cabezas": {"vaca": 0}}, {"cabezas": {"cabra": 2}}, {"cabezas": {"vaca": -1}},
    {"cabezas": {"vaca": 1}, "n_potreros": 1}, {"cabezas": {"vaca": 1}, "n_potreros": 13},
    {"cabezas": {"vaca": 1}, "excluir": [[[0, 0], [1, 1], [0, 0]]]},
    {"cabezas": {"vaca": 1}, "dibujo": [CUADRADO["coordinates"]]},                    # un solo potrero
    {"cabezas": {"vaca": 1}, "dibujo": [[], CUADRADO["coordinates"]]},
    {"cabezas": {"vaca": 1}, "agua": [{"lon": 0, "lat": float("nan")}]},
])
def test_entrada_invalida(cuerpo):
    with pytest.raises(ValidationError):
        ri.EntradaPotreros(**cuerpo)


@pytest.fixture
def entorno(entorno_pastoreo, monkeypatch):  # noqa: F811
    guardados, parcela = [], {**PARCELA, "perimetro": CUADRADO, "origen_perimetro": "dibujado"}

    async def autorizada(id_parcela, usuario, session):
        return {**parcela, "id": id_parcela}

    async def guardar(session, id_parcela, submodulo, entrada, resultado):
        guardados.append((submodulo, entrada, resultado))

    monkeypatch.setattr(main, "_parcela_autorizada", autorizada)
    monkeypatch.setattr(main.cliente_hand, "leer_hand", lambda *c: hand())
    monkeypatch.setattr(main.cliente_worldcover, "leer_cobertura", lambda *c: [])
    monkeypatch.setattr(ri, "guardar_plan", guardar)
    return guardados, parcela


def _calcular(**k):
    return correr(main.calcular_infra_potreros(3, ri.EntradaPotreros(**k), SesionFalsa([Resultado([])]), USUARIO))


def test_endpoint_divide_guarda_y_acepta_la_correccion(entorno):
    guardados, _ = entorno
    r = _calcular(cabezas={"oveja": 30})
    assert r["disponible"] and len(r["potreros"]) == 4 and not r["corregido"]
    assert set(r["estaciones"]) == {"primavera", "verano", "otono", "invierno"} and r["estacion"] in r["estaciones"]
    assert r["estaciones"][r["estacion"]]["descanso_dias"] == r["rebano"]["descanso_dias"]
    assert r["fuentes"]["sin_leer"] == ["cobertura"] and r["confianza"] == "baja"
    r2 = _calcular(cabezas={"oveja": 30}, dibujo=_anillos(r))
    assert r2["corregido"] and [p["ha"] for p in r2["potreros"]] == [p["ha"] for p in r["potreros"]]
    assert [g[0] for g in guardados] == ["potreros", "potreros"]


def test_endpoint_sin_perimetro_dibujado(entorno):
    entorno[1]["origen_perimetro"] = "aproximado"
    with pytest.raises(HTTPException) as e:
        _calcular(cabezas={"vaca": 1})
    assert e.value.status_code == 409


def test_endpoint_sin_pradera_no_guarda(entorno):
    r = _calcular(cabezas={"vaca": 1}, excluir=[CUADRADO["coordinates"][0]])
    assert r == {"disponible": False, "motivo": "sin_superficie"} and entorno[0] == []
