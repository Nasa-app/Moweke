"""Endpoint de la escena 3D: validacion, dependencias de red simuladas y memoria de un dia, sin base de datos."""
import pytest
from fastapi import HTTPException

import main
import services.repositorio_infra as ri
from test_agua_api import PERIMETRO
from test_ganado_api import PARCELA, USUARIO, SesionFalsa, correr

ESCENA = {"disponible": True, "origen": {"lon": -73.8, "lat": -42.5}, "relieve": {"nx": 2, "ny": 2, "x0": 0, "y0": 0, "paso_m": 10,
          "base_msnm": 0, "alturas": [0, 0, 0, 0]}, "arboles": None, "perimetro": [], "viento_mensual": None, "limites": []}


@pytest.fixture
def entorno(monkeypatch):
    llamadas = []

    async def autorizada(id_parcela, usuario, session):
        return {**PARCELA, "id": id_parcela, "perimetro": PERIMETRO, "origen_perimetro": "dibujado"}

    def leer(perimetro, lat, lon, hoy):
        llamadas.append((lat, lon))
        return dict(ESCENA)

    monkeypatch.setattr(main, "_parcela_autorizada", autorizada)
    monkeypatch.setattr(main, "_leer_escena", leer)
    monkeypatch.setattr(main, "_escenas", {})

    async def energia(session, id_parcela):
        return 4.0, 1000.0

    monkeypatch.setattr(main, "_energia_del_predio", energia)
    monkeypatch.setattr(main.energia_predio, "planificar", lambda **k: {"disponible": True, "kwp": k["kwp"], "kwh": k["kwh_por_kwp_ano"]})
    return llamadas


def test_entrega_la_escena_con_fuentes_y_la_guarda_un_dia(entorno):
    r = correr(main.escena_predio(3, SesionFalsa([]), USUARIO))
    assert r["disponible"] and r["fuentes"]["relieve"] == "Copernicus DEM GLO-30" and r["fuentes"]["viento"] is None
    assert r["energia"] == {"disponible": True, "kwp": 4.0, "kwh": 1000.0}
    r2 = correr(main.escena_predio(3, SesionFalsa([]), USUARIO))
    assert len(entorno) == 1 and "energia" in r2 and "energia" not in main._escenas[next(iter(main._escenas))][1]


def test_relieve_caido_responde_503_y_no_guarda(entorno, monkeypatch):
    def cae(*a):
        raise OSError("sin red")

    monkeypatch.setattr(main, "_leer_escena", cae)
    with pytest.raises(HTTPException) as e:
        correr(main.escena_predio(3, SesionFalsa([]), USUARIO))
    assert e.value.status_code == 503 and main._escenas == {}


def test_sin_perimetro_dibujado_responde_409(entorno, monkeypatch):
    async def aprox(id_parcela, usuario, session):
        return {**PARCELA, "id": id_parcela, "perimetro": PERIMETRO, "origen_perimetro": "aproximado"}

    monkeypatch.setattr(main, "_parcela_autorizada", aprox)
    with pytest.raises(HTTPException) as e:
        correr(main.escena_predio(3, SesionFalsa([]), USUARIO))
    assert e.value.status_code == 409 and entorno == []


def test_lectura_real_arma_la_escena_aunque_falten_dosel_y_viento(monkeypatch):
    import numpy as np
    from rasterio import Affine

    res = 1 / 3600
    relieve = [{"altitud": np.full((200, 200), 50.0), "transform": Affine(res, 0, -73.83, 0, -res, -42.47), "crs": "EPSG:4326"}]
    monkeypatch.setattr(main.cliente_dem, "leer_relieve", lambda *a: relieve)

    def cae(*a, **k):
        raise OSError("sin red")

    monkeypatch.setattr(main.cliente_canopy, "leer_alturas", cae)
    monkeypatch.setattr(main.cliente_power, "consultar_viento", cae)
    e = main._leer_escena(PERIMETRO, -42.5, -73.8, main.hoy_local())
    assert e["disponible"] and e["arboles"] is None and e["viento_mensual"] is None and max(e["relieve"]["alturas"]) == 0


def test_energia_del_plan_guardado_o_del_sol_del_sitio(monkeypatch):
    async def con_plan(session, id_parcela, submodulo):
        assert submodulo == "energia"
        return {"entrada": {}, "resultado": {"fotovoltaica": {"kwp_total": 5.2, "kwh_por_kwp_ano": 980}}}

    monkeypatch.setattr(ri, "leer_plan", con_plan)
    assert correr(main._energia_del_predio(SesionFalsa([]), 3)) == (5.2, 980)

    async def sin_plan(session, id_parcela, submodulo):
        return None

    async def sitio(session, id_parcela):
        return {"ghi_mensual": [4.0] * 12}

    monkeypatch.setattr(ri, "leer_plan", sin_plan)
    monkeypatch.setattr(main, "leer_sitio", sitio)
    kwp, kwh = correr(main._energia_del_predio(SesionFalsa([]), 3))
    assert kwp is None and kwh == pytest.approx(4.0 * 365.25 * 0.75)
