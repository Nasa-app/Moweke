"""Endpoint de arboles: validacion, dependencias de red simuladas y guardado, sin base de datos."""
import math

import numpy as np
import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from rasterio import Affine

import cliente_canopy as cc
import main
import services.repositorio_infra as ri
from test_agua_api import PERIMETRO
from test_ganado_api import PARCELA, USUARIO, SesionFalsa, correr

E = ri.EntradaArboles


@pytest.mark.parametrize("cuerpo", [{"altura_objetivo_m": 2}, {"altura_objetivo_m": 31}, {"vacas": 0}, {"vacas": 6000}, {"vacas": 1.5},
                                    {"otro": 1}, {"punto_animales": {"lon": 200, "lat": 0}}, {"punto_animales": {"lon": -73.8}}])
def test_entrada_invalida(cuerpo):
    with pytest.raises(ValidationError):
        E(**cuerpo)


def test_entrada_por_defecto():
    e = E()
    assert e.altura_objetivo_m is None and e.vacas is None and e.punto_animales is None


N, C = 120, 3.0
LON, LAT = PERIMETRO["coordinates"][0][0]
X0, Y0 = cc.a_mercator(LON - 0.002, LAT + 0.004)
T = Affine(C / math.cos(math.radians(LAT)), 0, X0, 0, -C / math.cos(math.radians(LAT)), Y0)


@pytest.fixture
def entorno(monkeypatch):
    guardados = []

    async def autorizada(id_parcela, usuario, session):
        return {**PARCELA, "id": id_parcela, "perimetro": PERIMETRO, "origen_perimetro": "dibujado"}

    def leido(perimetro, lat, lon, hoy):
        h = np.zeros((N, N), "float32")
        h[40, 30:90] = 12.0
        predio = np.zeros((N, N), bool)
        predio[30:100, 20:100] = True
        return {"dosel": {"altura": h, "transform": T, "celda_m": C, "lat": lat}, "predio": predio,
                "viento": {"desde_grados": 200, "sector": "SSO", "frecuencia_pct": 18, "velocidad_media_ms": 3.0, "dias": 300, "fuente": "t"}}

    async def guardar(session, id_parcela, submodulo, entrada, resultado):
        guardados.append((id_parcela, submodulo, entrada, resultado))

    monkeypatch.setattr(main, "_parcela_autorizada", autorizada)
    monkeypatch.setattr(main, "_leer_dosel_y_viento", leido)
    monkeypatch.setattr(ri, "guardar_plan", guardar)
    return guardados


def test_calcula_y_guarda(entorno):
    r = correr(main.calcular_infra_arboles(3, E(vacas=30), SesionFalsa([]), USUARIO))
    assert r["disponible"] and len(r["cortinas"]) == 1 and r["cortinas"][0]["altura_m"] == 12.0
    assert r["fuentes"]["dosel"].startswith("Meta / WRI") and r["especies"]["motivo"] == "falta_tabla_infor"
    assert r["sombra_ganado"]["vacas"] == 30 and entorno[0][:2] == (3, "arboles") and entorno[0][2]["vacas"] == 30


def test_punto_de_animales_dentro_y_fuera_del_predio(entorno):
    x, y = T.c + 60 * T.a, T.f + 60 * T.e
    lon, lat = cc.de_mercator(x, y)
    r = correr(main.calcular_infra_arboles(3, E(vacas=500, punto_animales={"lon": lon, "lat": lat}), SesionFalsa([]), USUARIO))
    assert r["sombra_ganado"]["hilera_sugerida"]["ubicada_en"] == "el punto de los animales"
    with pytest.raises(HTTPException) as e:
        correr(main.calcular_infra_arboles(3, E(vacas=5, punto_animales={"lon": LON + 1, "lat": LAT}), SesionFalsa([]), USUARIO))
    assert e.value.status_code == 422 and len(entorno) == 1


def test_sin_dosel_o_servidor_caido(entorno, monkeypatch):
    monkeypatch.setattr(main, "_leer_dosel_y_viento", lambda *a: {"dosel": None})
    with pytest.raises(HTTPException) as e:
        correr(main.calcular_infra_arboles(3, E(), SesionFalsa([]), USUARIO))
    assert e.value.status_code == 409

    def cae(*a):
        raise OSError("sin red")

    monkeypatch.setattr(main, "_leer_dosel_y_viento", cae)
    with pytest.raises(HTTPException) as e:
        correr(main.calcular_infra_arboles(3, E(), SesionFalsa([]), USUARIO))
    assert e.value.status_code == 503 and entorno == []


def test_sin_perimetro_dibujado_responde_409(entorno, monkeypatch):
    async def aprox(id_parcela, usuario, session):
        return {**PARCELA, "id": id_parcela, "perimetro": PERIMETRO, "origen_perimetro": "aproximado"}

    monkeypatch.setattr(main, "_parcela_autorizada", aprox)
    with pytest.raises(HTTPException) as e:
        correr(main.calcular_infra_arboles(3, E(), SesionFalsa([]), USUARIO))
    assert e.value.status_code == 409


def test_leer_sin_plan_responde_404(entorno, monkeypatch):
    async def nada(session, id_parcela, submodulo):
        return None

    monkeypatch.setattr(ri, "leer_plan", nada)
    with pytest.raises(HTTPException) as e:
        correr(main.leer_infra_arboles(3, SesionFalsa([]), USUARIO))
    assert e.value.status_code == 404
