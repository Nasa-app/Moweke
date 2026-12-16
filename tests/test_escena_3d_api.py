"""Endpoint de la escena 3D: validacion, dependencias de red simuladas y memoria de un dia, sin base de datos."""
import pytest
from fastapi import HTTPException

import main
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
    return llamadas


def test_entrega_la_escena_con_fuentes_y_la_guarda_un_dia(entorno):
    r = correr(main.escena_predio(3, SesionFalsa([]), USUARIO))
    assert r["disponible"] and r["fuentes"]["relieve"] == "Copernicus DEM GLO-30" and r["fuentes"]["viento"] is None
    correr(main.escena_predio(3, SesionFalsa([]), USUARIO))
    assert len(entorno) == 1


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
