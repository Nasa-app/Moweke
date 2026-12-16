"""Endpoint de agua subterranea: dependencias de red simuladas y guardado, sin base de datos."""
from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi import HTTPException

import main
import services.repositorio_infra as ri
from test_agua_api import PERIMETRO
from test_ganado_api import PARCELA, USUARIO, SesionFalsa, correr

CUADRO = {"type": "Polygon", "coordinates": [[[0, 0], [1, 0], [1, 1], [0, 0]]]}
SECTOR = {"acuifero": "A", "sector": "S", "estado": "Abierto", "restringido": False, "resolucion": None, "fecha_resolucion": None,
          "capa_actualizada": "2026-07-01"}


@pytest.fixture
def entorno(monkeypatch):
    guardados = []

    async def autorizada(id_parcela, usuario, session):
        return {**PARCELA, "id": id_parcela, "perimetro": PERIMETRO, "origen_perimetro": "dibujado", "hectareas": 10}

    async def grilla(session, id_parcela):
        return [{"i": i, "j": j, "geometria": CUADRO, "fraccion": 1.0, "relleno": 1.0} for i in range(4) for j in range(4)]

    async def celdas(session, id_parcela, grilla_):
        return ([{"i": i, "j": j, "altitud_m": 100 + 5 * j, "hand_m": 1.0 + 4 * j, "ndvi_verano": 0.8 if (j == 0 and i < 2) else 0.4}
                 for i in range(4) for j in range(4)], ("2026-01-01", "2026-03-31"))

    def leido(perimetro, lat, lon, centros, hoy):
        por_escena = [{k: 28.0 + d - (4 if k[0] < 2 and k[1] == 0 else 0) + 0.05 * (k[0] + k[1]) for k in centros} for d in range(3)]
        return {"por_escena": por_escena, "escenas": [{"fecha": "2026-02-19", "plataforma": "landsat-9", "validos_pct": 100}],
                "termico_error": False, "pozos": [], "sectores": [SECTOR]}

    async def guardar(session, id_parcela, submodulo, entrada, resultado):
        guardados.append((id_parcela, submodulo, entrada, resultado))

    monkeypatch.setattr(main, "_parcela_autorizada", autorizada)
    monkeypatch.setattr(main, "leer_grilla", grilla)
    monkeypatch.setattr(main, "_celdas_agua_somera", celdas)
    monkeypatch.setattr(main, "_leer_termico_y_dga", leido)
    monkeypatch.setattr(main, "hoy_local", lambda: date(2026, 12, 16))
    async def sin_plan(session, id_parcela, submodulo):
        return None

    monkeypatch.setattr(ri, "guardar_plan", guardar)
    monkeypatch.setattr(ri, "leer_plan", sin_plan)
    return guardados


def test_calcula_arma_el_mapa_y_guarda(entorno):
    r = correr(main.calcular_infra_agua_subterranea(3, SesionFalsa([]), USUARIO))
    assert r["disponible"] and len(r["mapa"]["features"]) == 16 and "celdas" not in r
    props = r["mapa"]["features"][0]["properties"]
    assert {"nivel", "nadi", "puntaje", "dif_termica_c", "fria"} <= set(props)
    assert r["termico"]["disponible"] and r["termico"]["celdas_frias"] >= 1
    assert r["geologia"]["disponible"] is False and r["confianza"] in ("baja", "media")
    assert r["ventana_verano"] == ("2026-01-01", "2026-03-31") and r["fuentes"]["geologia"] is None
    assert entorno[0][:3] == (3, "agua_subterranea", {})


def test_avisa_cuando_una_fuente_no_responde(entorno, monkeypatch):
    monkeypatch.setattr(main, "_leer_termico_y_dga", lambda *a: {"por_escena": [], "escenas": [], "termico_error": True, "pozos": None, "sectores": None})
    r = correr(main.calcular_infra_agua_subterranea(3, SesionFalsa([]), USUARIO))
    assert {"termico_no_responde", "dga_no_responde", "sin_termico"} <= set(r["avisos"])
    assert r["pozos_dga"]["disponible"] is False and r["confianza"] == "baja"


def test_sin_perimetro_dibujado_o_multipoligono(entorno, monkeypatch):
    async def aproximado(id_parcela, usuario, session):
        return {**PARCELA, "id": id_parcela, "perimetro": PERIMETRO, "origen_perimetro": "aproximado"}

    monkeypatch.setattr(main, "_parcela_autorizada", aproximado)
    with pytest.raises(HTTPException) as e:
        correr(main.calcular_infra_agua_subterranea(3, SesionFalsa([]), USUARIO))
    assert e.value.status_code == 409

    async def multi(id_parcela, usuario, session):
        return {**PARCELA, "id": id_parcela, "perimetro": {"type": "MultiPolygon", "coordinates": []}, "origen_perimetro": "dibujado"}

    monkeypatch.setattr(main, "_parcela_autorizada", multi)
    with pytest.raises(HTTPException) as e:
        correr(main.calcular_infra_agua_subterranea(3, SesionFalsa([]), USUARIO))
    assert e.value.status_code == 409 and entorno == []


def test_sin_relieve_pide_abrir_el_mapa_de_agua_somera(entorno, monkeypatch):
    async def vacias(session, id_parcela, grilla_):
        return ([{"i": 0, "j": 0, "altitud_m": None, "hand_m": None, "ndvi_verano": None}], None)

    monkeypatch.setattr(main, "_celdas_agua_somera", vacias)
    with pytest.raises(HTTPException) as e:
        correr(main.calcular_infra_agua_subterranea(3, SesionFalsa([]), USUARIO))
    assert e.value.status_code == 409 and "Dónde buscar agua" in e.value.detail and entorno == []


def test_get_devuelve_lo_guardado_o_404(monkeypatch):
    async def autorizada(id_parcela, usuario, session):
        return {**PARCELA}

    monkeypatch.setattr(main, "_parcela_autorizada", autorizada)

    async def vacio(session, id_parcela, submodulo):
        return None

    monkeypatch.setattr(ri, "leer_plan", vacio)
    with pytest.raises(HTTPException) as e:
        correr(main.leer_infra_agua_subterranea(3, SesionFalsa([]), USUARIO))
    assert e.value.status_code == 404

    async def hay(session, id_parcela, submodulo):
        assert submodulo == "agua_subterranea"
        return {"entrada": {}, "resultado": {"disponible": True}, "actualizado": "x"}

    monkeypatch.setattr(ri, "leer_plan", hay)
    assert correr(main.leer_infra_agua_subterranea(3, SesionFalsa([]), USUARIO))["resultado"]["disponible"]


def test_un_plan_reciente_se_reusa_sin_leer_de_nuevo(entorno, monkeypatch):
    llamadas = []

    async def reciente(session, id_parcela, submodulo):
        return {"entrada": {}, "resultado": {"disponible": True, "confianza": "baja"},
                "actualizado": (datetime.now(timezone.utc) - timedelta(minutes=3)).isoformat()}

    monkeypatch.setattr(ri, "leer_plan", reciente)
    monkeypatch.setattr(main, "_leer_termico_y_dga", lambda *a: llamadas.append(a))
    r = correr(main.calcular_infra_agua_subterranea(3, SesionFalsa([]), USUARIO))
    assert r == {"disponible": True, "confianza": "baja", "reutilizado": True} and llamadas == [] and entorno == []


def test_un_plan_viejo_se_recalcula(entorno, monkeypatch):
    async def viejo(session, id_parcela, submodulo):
        return {"entrada": {}, "resultado": {"disponible": True},
                "actualizado": (datetime.now(timezone.utc) - timedelta(minutes=main.ENFRIAMIENTO_AGUA_SUBTERRANEA_MIN + 1)).isoformat()}

    monkeypatch.setattr(ri, "leer_plan", viejo)
    r = correr(main.calcular_infra_agua_subterranea(3, SesionFalsa([]), USUARIO))
    assert "reutilizado" not in r and len(entorno) == 1
