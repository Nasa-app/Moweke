"""Endpoint de caminos: validacion, dependencias de red simuladas y guardado, sin base de datos."""
import numpy as np
import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from rasterio.transform import from_origin

import main
import services.repositorio_infra as ri
from test_agua_api import PERIMETRO
from test_ganado_api import PARCELA, USUARIO, SesionFalsa, correr

E = ri.EntradaCaminos
A = {"nombre": "acceso", "tipo": "acceso", "lon": -73.8005, "lat": -42.5005}
C = {"nombre": "casa", "tipo": "casa", "lon": -73.7995, "lat": -42.4995}
ANILLO = [[-73.8, -42.5], [-73.799, -42.5], [-73.799, -42.499], [-73.8, -42.499], [-73.8, -42.5]]


@pytest.mark.parametrize("cuerpo", [
    {"puntos": [A]},                                                         # un solo punto
    {"puntos": [A, {**C, "tipo": "acceso"}]},                                # dos accesos
    {"puntos": [{**A, "tipo": "casa"}, C]},                                  # sin acceso
    {"puntos": [A, {**C, "nombre": "acceso"}]},                              # nombres repetidos
    {"puntos": [A, {**C, "nombre": "<script>"}]},
    {"puntos": [A, {**C, "lon": 181}]}, {"puntos": [A, {**C, "lat": float("nan")}]},
    {"puntos": [A, {**C, "tipo": "pozo"}]}, {"puntos": [A, C], "otro": 1},
    {"puntos": [A, C], "evitar": [{"anillo": ANILLO[:3]}]},                  # muy corto
    {"puntos": [A, C], "evitar": [{"anillo": ANILLO[:4] + [[-73.8, -42.4]]}]},   # abierto
    {"puntos": [A] + [{**C, "nombre": f"p{i}"} for i in range(12)]},         # demasiados
])
def test_entrada_invalida(cuerpo):
    with pytest.raises(ValidationError):
        E(**cuerpo)


def test_entrada_valida():
    e = E(puntos=[A, C], evitar=[{"motivo": "cultivo", "anillo": ANILLO}])
    assert len(e.puntos) == 2 and e.evitar[0].motivo == "cultivo"


T = from_origin(-73.8012, -42.4988, 0.00027, 0.00027)


def dem_falso(*caja):
    z = 100.0 - np.repeat(np.arange(10)[:, None], 10, 1) * 1.0
    return [{"altitud": z, "pendiente": np.zeros_like(z), "transform": T, "crs": None}]


@pytest.fixture
def entorno(monkeypatch):
    guardados = []

    async def autorizada(id_parcela, usuario, session):
        return {**PARCELA, "id": id_parcela, "perimetro": PERIMETRO, "origen_perimetro": "dibujado"}

    async def sitio(session, id_parcela, hoy=None):
        return {"arcilla_pct": 35.0}

    async def relieve(session, parcela):
        return None

    async def historia(session, id_parcela):
        return {}

    async def guardar(session, id_parcela, submodulo, entrada, resultado):
        guardados.append((id_parcela, submodulo, entrada, resultado))

    monkeypatch.setattr(main, "_parcela_autorizada", autorizada)
    monkeypatch.setattr(main, "leer_sitio", sitio)
    monkeypatch.setattr(main, "_relieve_predio", relieve)
    monkeypatch.setattr(main, "leer_historia", historia)
    monkeypatch.setattr(main.cliente_dem, "leer_relieve", dem_falso)
    monkeypatch.setattr(main.cliente_hand, "leer_hand", lambda *c: [{"altitud": np.full((10, 10), 20.0), "transform": T}])
    monkeypatch.setattr(main.cliente_worldcover, "leer_cobertura",
                        lambda *c: [{"clase": np.full((30, 30), 30, np.uint8), "transform": from_origin(-73.8012, -42.4988, 0.0001, 0.0001)}])
    monkeypatch.setattr(ri, "guardar_plan", guardar)
    return guardados


def test_calcula_y_guarda(entorno):
    r = correr(main.calcular_infra_caminos(3, E(puntos=[A, C]), SesionFalsa([]), USUARIO))
    assert r["disponible"] and r["rutas"][0]["desde"] == "acceso" and r["fuentes"]["sin_leer"] == []
    assert r["rutas"][0]["obras"]["ripio_m"] > 0 and r["bosque"]["cita"]["norma_id"] == "cl/bcn/274894"
    assert entorno[0][:2] == (3, "caminos")


def test_si_fallan_hand_y_cobertura_sigue_con_confianza_baja(entorno, monkeypatch):
    def cae(*c):
        raise OSError("sin red")

    monkeypatch.setattr(main.cliente_hand, "leer_hand", cae)
    monkeypatch.setattr(main.cliente_worldcover, "leer_cobertura", cae)
    r = correr(main.calcular_infra_caminos(3, E(puntos=[A, C]), SesionFalsa([]), USUARIO))
    assert r["fuentes"]["sin_leer"] == ["hand", "cobertura"] and r["rutas"][0]["confianza"] == "baja"
    assert r["bosque"]["cobertura_leida"] is False


def test_sin_relieve_responde_503(entorno, monkeypatch):
    def cae(*c):
        raise OSError("sin red")

    monkeypatch.setattr(main.cliente_dem, "leer_relieve", cae)
    with pytest.raises(HTTPException) as e:
        correr(main.calcular_infra_caminos(3, E(puntos=[A, C]), SesionFalsa([]), USUARIO))
    assert e.value.status_code == 503 and entorno == []


def test_perimetro_aproximado_responde_409(entorno, monkeypatch):
    async def aprox(id_parcela, usuario, session):
        return {**PARCELA, "id": id_parcela, "perimetro": PERIMETRO, "origen_perimetro": "aproximado"}

    monkeypatch.setattr(main, "_parcela_autorizada", aprox)
    with pytest.raises(HTTPException) as e:
        correr(main.calcular_infra_caminos(3, E(puntos=[A, C]), SesionFalsa([]), USUARIO))
    assert e.value.status_code == 409


def test_punto_fuera_del_predio_no_se_guarda(entorno):
    lejos = {**C, "lon": -73.7, "lat": -42.4}
    r = correr(main.calcular_infra_caminos(3, E(puntos=[A, lejos]), SesionFalsa([]), USUARIO))
    assert r["disponible"] is False and r["motivo"] == "punto_fuera_del_predio" and entorno == []


def test_leer_sin_plan_responde_404(entorno, monkeypatch):
    async def nada(session, id_parcela, submodulo):
        return None

    monkeypatch.setattr(ri, "leer_plan", nada)
    with pytest.raises(HTTPException) as e:
        correr(main.leer_infra_caminos(3, SesionFalsa([]), USUARIO))
    assert e.value.status_code == 404
