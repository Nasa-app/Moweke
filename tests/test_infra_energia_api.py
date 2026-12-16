"""Endpoint de energia: validacion, lectura del plan hidrico y guardado, sin base de datos."""
import pytest
from fastapi import HTTPException
from pydantic import ValidationError

import main
import services.repositorio_infra as ri
from test_ganado_api import PARCELA, USUARIO, SesionFalsa, correr
from test_infra_energia import GHI

E = ri.EntradaEnergia


@pytest.mark.parametrize("cuerpo", [
    {}, {"personas": 0}, {"personas": 51}, {"personas": "4"}, {"personas": 4, "consumo_casa_kwh_mes": 0},
    {"personas": 4, "consumo_casa_kwh_mes": float("nan")}, {"personas": 4, "kwp_bombeo": -1},
    {"personas": 4, "kwp_bombeo": 501}, {"personas": 4, "conectada": "si"}, {"personas": 4, "otro": 1},
])
def test_entrada_invalida(cuerpo):
    with pytest.raises(ValidationError):
        E(**cuerpo)


def test_kwp_del_plan_hidrico():
    plan = {"resultado": {"combinaciones": [{"bombeo": {"kwp": 1.8}}]}}
    assert ri.kwp_de_plan_hidrico(plan) == 1.8
    assert ri.kwp_de_plan_hidrico({"resultado": {"combinaciones": [{"cota_estanque_m": 10}]}}) == 0.0
    assert ri.kwp_de_plan_hidrico({"resultado": {"combinaciones": []}}) == 0.0
    assert ri.kwp_de_plan_hidrico(None) == 0.0


@pytest.fixture
def entorno(monkeypatch):
    async def autorizada(id_parcela, usuario, session):
        return {**PARCELA, "id": id_parcela}

    async def sitio(session, id_parcela, hoy=None):
        return {"ghi_mensual": GHI, "fuente_radiacion": "NASA POWER"}

    guardados = []

    async def guardar(session, id_parcela, submodulo, entrada, resultado):
        guardados.append((id_parcela, submodulo, entrada, resultado))

    async def leer(session, id_parcela, submodulo):
        return {"resultado": {"combinaciones": [{"bombeo": {"kwp": 2.0}}]}} if submodulo == "hidrico" else None

    monkeypatch.setattr(main, "_parcela_autorizada", autorizada)
    monkeypatch.setattr(main, "leer_sitio", sitio)
    monkeypatch.setattr(ri, "guardar_plan", guardar)
    monkeypatch.setattr(ri, "leer_plan", leer)
    return guardados


def test_toma_el_bombeo_del_plan_hidrico_y_guarda(entorno):
    r = correr(main.calcular_infra_energia(3, E(personas=4, consumo_casa_kwh_mes=200.0), SesionFalsa([]), USUARIO))
    assert r["disponible"] and r["fotovoltaica"]["bombeo"]["kwp"] == 2.0 and r["fuente_radiacion"] == "NASA POWER"
    assert entorno[0][:2] == (3, "energia")


def test_kwp_indicado_manda_sobre_el_plan(entorno):
    r = correr(main.calcular_infra_energia(3, E(personas=4, kwp_bombeo=0.0), SesionFalsa([]), USUARIO))
    assert r["fotovoltaica"]["bombeo"]["kwp"] == 0.0 and r["supuestos"]["bombeo"] == "sin bombeo"


def test_sin_radiacion_no_guarda(entorno, monkeypatch):
    async def sin(session, id_parcela, hoy=None):
        return {"ghi_mensual": None, "fuente_radiacion": None}

    monkeypatch.setattr(main, "leer_sitio", sin)
    r = correr(main.calcular_infra_energia(3, E(personas=4), SesionFalsa([]), USUARIO))
    assert r["disponible"] is False and entorno == []


def test_leer_sin_plan_responde_404(entorno):
    with pytest.raises(HTTPException) as e:
        correr(main.leer_infra_energia(3, SesionFalsa([]), USUARIO))
    assert e.value.status_code == 404
