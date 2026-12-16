"""Endpoint de materiales: validacion, dependencia del plan hidrico y guardado, sin base de datos."""
import pytest
from fastapi import HTTPException
from pydantic import ValidationError

import main
import services.repositorio_infra as ri
from test_ganado_api import PARCELA, USUARIO, SesionFalsa, correr
from test_infra_materiales import HIDRICO

E = ri.EntradaMateriales


@pytest.mark.parametrize("cuerpo", [{"combinacion": -1}, {"combinacion": 3}, {"combinacion": "0"},
                                    {"en_cauce": "si"}, {"otro": 1}])
def test_entrada_invalida(cuerpo):
    with pytest.raises(ValidationError):
        E(**cuerpo)


@pytest.fixture
def entorno(monkeypatch):
    async def autorizada(id_parcela, usuario, session):
        return {**PARCELA, "id": id_parcela}

    planes = {"hidrico": {"resultado": HIDRICO}, "energia": {"resultado": {"fotovoltaica": {"kwp_total": 2.0}}}}
    guardados = []

    async def leer(session, id_parcela, submodulo):
        return planes.get(submodulo)

    async def guardar(session, id_parcela, submodulo, entrada, resultado):
        guardados.append((id_parcela, submodulo, entrada, resultado))

    monkeypatch.setattr(main, "_parcela_autorizada", autorizada)
    monkeypatch.setattr(ri, "leer_plan", leer)
    monkeypatch.setattr(ri, "guardar_plan", guardar)
    return planes, guardados


def test_calcula_y_guarda(entorno):
    _, guardados = entorno
    r = correr(main.calcular_infra_materiales(3, E(en_cauce=False), SesionFalsa([]), USUARIO))
    assert r["disponible"] and r["paneles"]["disponible"] and guardados[0][:2] == (3, "materiales")


def test_sin_plan_hidrico_responde_409(entorno):
    planes, guardados = entorno
    planes.pop("hidrico")
    with pytest.raises(HTTPException) as e:
        correr(main.calcular_infra_materiales(3, E(), SesionFalsa([]), USUARIO))
    assert e.value.status_code == 409 and guardados == []


def test_combinacion_inexistente_no_se_guarda(entorno):
    _, guardados = entorno
    r = correr(main.calcular_infra_materiales(3, E(combinacion=2), SesionFalsa([]), USUARIO))
    assert r["disponible"] is False and guardados == []


def test_leer_sin_plan_responde_404(entorno):
    with pytest.raises(HTTPException) as e:
        correr(main.leer_infra_materiales(3, SesionFalsa([]), USUARIO))
    assert e.value.status_code == 404
