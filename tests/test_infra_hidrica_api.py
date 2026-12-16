"""Endpoint de infraestructura hidrica: validacion, dueño y guardado, sin base de datos."""
import pytest
from fastapi import HTTPException
from pydantic import ValidationError

import main
import services.repositorio_infra as ri
from test_agua_api import PERIMETRO
from test_ganado_api import PARCELA, USUARIO, Resultado, SesionFalsa, correr
from test_infra_hidrica import DEMANDA, RELIEVE

E = ri.EntradaHidrica


@pytest.mark.parametrize("cuerpo", [
    {},                                                           # ni cultivo ni ganado
    {"id_cultivo": 1, "cabezas": {"vaca": 3}},                    # los dos
    {"id_cultivo": 0}, {"id_cultivo": "1"},
    {"cabezas": {"caballo": 3}}, {"cabezas": {"vaca": 0}}, {"cabezas": {"vaca": 5001}}, {"cabezas": {}},
    {"id_cultivo": 1, "superficie_m2": 0}, {"id_cultivo": 1, "superficie_m2": 10_000_001},
    {"id_cultivo": 1, "aporte_l_s": -1}, {"id_cultivo": 1, "aporte_l_s": float("nan")},
    {"id_cultivo": 1, "otro": 1},
])
def test_entrada_invalida(cuerpo):
    with pytest.raises(ValidationError):
        E(**cuerpo)


def test_entrada_valida():
    assert E(id_cultivo=4).aporte_l_s == 0
    assert E(cabezas={"vaca": 10, "oveja": 20}, superficie_m2=50_000.0).cabezas["oveja"] == 20


@pytest.fixture
def predio(monkeypatch):
    async def autorizada(id_parcela, usuario, session):
        return {**PARCELA, "id": id_parcela, "perimetro": PERIMETRO, "origen_perimetro": "dibujado"}

    async def relieve(session, parcela):
        return {"plano": {"confiable": True, "pendiente_pct": 4.0}, "sistema_hidrico": RELIEVE}

    async def sitio(session, id_parcela, hoy=None):
        return {"arcilla_pct": 30.0, "arena_pct": 30.0, "ghi_mensual": [6.0] * 12, "fuente_radiacion": "NASA POWER"}

    async def cercania(session, id_parcela):
        return {"clase": "lejos", "parte_muy_cerca": 0.0, "hand_minimo_m": 6.0}

    async def historia(session, id_parcela):
        return {}

    guardados = []

    async def guardar(session, id_parcela, submodulo, entrada, resultado):
        guardados.append((id_parcela, submodulo, entrada, resultado))

    monkeypatch.setattr(main, "_parcela_autorizada", autorizada)
    monkeypatch.setattr(main, "_relieve_predio", relieve)
    monkeypatch.setattr(main, "leer_sitio", sitio)
    monkeypatch.setattr(main, "leer_cercania_cauce", cercania)
    monkeypatch.setattr(main, "leer_historia", historia)
    monkeypatch.setattr(ri, "guardar_plan", guardar)
    return guardados


def test_cultivo_de_otro_predio_responde_404(predio):
    with pytest.raises(HTTPException) as e:
        correr(main.calcular_infra_hidrica(3, E(id_cultivo=9), SesionFalsa([Resultado([])]), USUARIO))
    assert e.value.status_code == 404 and predio == []


def test_cultivo_calcula_y_guarda(predio, monkeypatch):
    async def temporada(*a, **k):
        assert k["eficiencia"] == 1.0 and k["ua"] == 0
        return {"historico": DEMANDA}

    monkeypatch.setattr(main, "agua_temporada", temporada)
    r = correr(main.calcular_infra_hidrica(3, E(id_cultivo=9, superficie_m2=10_000.0), SesionFalsa([Resultado([{"x": 1}])]),
                                           USUARIO))
    assert r["disponible"] and r["tipo"] == "cultivo" and 1 <= len(r["combinaciones"]) <= 3
    assert r["terreno"]["anegable"]["evitar_estanque_y_bodega"] is False
    assert predio[0][:2] == (3, "hidrico") and predio[0][2]["id_cultivo"] == 9


def test_ganado_calcula_y_guarda(predio, monkeypatch):
    from test_motor_ganado import REGLAS

    async def reglas(session):
        return REGLAS

    monkeypatch.setattr(main, "_reglas_ganado", reglas)
    r = correr(main.calcular_infra_hidrica(3, E(cabezas={"vaca": 20}), SesionFalsa([]), USUARIO))
    assert r["disponible"] and r["tipo"] == "ganado" and r["ua"] > 0 and r["bebederos"]["n_minimo"] >= 1
    assert len(predio) == 1


def test_plan_no_disponible_no_se_guarda(predio, monkeypatch):
    async def temporada(*a, **k):
        return {"historico": {"disponible": False, "motivo": "pocos_anios"}}

    monkeypatch.setattr(main, "agua_temporada", temporada)
    r = correr(main.calcular_infra_hidrica(3, E(id_cultivo=9), SesionFalsa([Resultado([{"x": 1}])]), USUARIO))
    assert r["disponible"] is False and predio == []


def test_leer_sin_plan_responde_404(predio, monkeypatch):
    async def nada(session, id_parcela, submodulo):
        return None

    monkeypatch.setattr(ri, "leer_plan", nada)
    with pytest.raises(HTTPException) as e:
        correr(main.leer_infra_hidrica(3, SesionFalsa([]), USUARIO))
    assert e.value.status_code == 404
