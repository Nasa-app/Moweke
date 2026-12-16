"""Endpoints de vigilancia del entorno: control de acceso, limites y cron, sin base ni red."""
import pytest
from fastapi import BackgroundTasks, HTTPException

import main
import services.repositorio_vigilancia as rv
import services.revision_entorno as re_
from test_agua_api import PERIMETRO
from test_ganado_api import PARCELA, USUARIO, SesionFalsa, correr


@pytest.fixture
def entorno(monkeypatch):
    llamadas = {"iniciar": [], "visto": []}

    async def autorizada(id_parcela, usuario, session):
        return {**PARCELA, "id": id_parcela, "perimetro": PERIMETRO, "origen_perimetro": "dibujado"}

    async def iniciar(session, id_parcela, origen):
        llamadas["iniciar"].append((id_parcela, origen))
        return 41, None

    monkeypatch.setattr(main, "_parcela_autorizada", autorizada)
    monkeypatch.setattr(rv, "iniciar", iniciar)
    monkeypatch.setenv("COPERNICUS_CLIENT_ID", "x")
    monkeypatch.setenv("COPERNICUS_CLIENT_SECRET", "y")
    return llamadas


def test_pedir_revision_responde_202_y_la_deja_en_segundo_plano(entorno):
    tareas = BackgroundTasks()
    r = correr(main.revisar_entorno(3, tareas, SesionFalsa([]), USUARIO))
    assert r == {"estado": "en_curso", "id_revision": 41} and entorno["iniciar"] == [(3, "usuario")]
    assert len(tareas.tasks) == 1 and tareas.tasks[0].func is re_.revisar_predio and tareas.tasks[0].args == (3, 41)


@pytest.mark.parametrize("motivo,codigo", [("en_curso", 409), ("reciente", 429)])
def test_revision_en_curso_o_reciente_se_rechaza(entorno, monkeypatch, motivo, codigo):
    async def rechaza(session, id_parcela, origen):
        return None, motivo

    monkeypatch.setattr(rv, "iniciar", rechaza)
    tareas = BackgroundTasks()
    with pytest.raises(HTTPException) as e:
        correr(main.revisar_entorno(3, tareas, SesionFalsa([]), USUARIO))
    assert e.value.status_code == codigo and tareas.tasks == []


def test_sin_perimetro_dibujado_o_sin_credenciales(entorno, monkeypatch):
    async def aprox(id_parcela, usuario, session):
        return {**PARCELA, "id": id_parcela, "perimetro": PERIMETRO, "origen_perimetro": "aproximado"}

    monkeypatch.setattr(main, "_parcela_autorizada", aprox)
    with pytest.raises(HTTPException) as e:
        correr(main.revisar_entorno(3, BackgroundTasks(), SesionFalsa([]), USUARIO))
    assert e.value.status_code == 409 and entorno["iniciar"] == []
    monkeypatch.undo()
    monkeypatch.delenv("COPERNICUS_CLIENT_ID", raising=False)

    async def ok(id_parcela, usuario, session):
        return {**PARCELA, "id": id_parcela, "origen_perimetro": "dibujado"}

    monkeypatch.setattr(main, "_parcela_autorizada", ok)
    with pytest.raises(HTTPException) as e:
        correr(main.revisar_entorno(3, BackgroundTasks(), SesionFalsa([]), USUARIO))
    assert e.value.status_code == 503


def test_un_predio_ajeno_responde_404_en_todos_los_endpoints(monkeypatch):
    async def ajena(id_parcela, usuario, session):
        raise HTTPException(404, "Predio no encontrado")

    monkeypatch.setattr(main, "_parcela_autorizada", ajena)
    for coro in (main.revisar_entorno(9, BackgroundTasks(), SesionFalsa([]), USUARIO), main.leer_vigilancia(9, SesionFalsa([]), USUARIO),
                 main.marcar_aviso_visto(9, 1, SesionFalsa([]), USUARIO)):
        with pytest.raises(HTTPException) as e:
            correr(coro)
        assert e.value.status_code == 404


def test_leer_y_marcar_visto(entorno, monkeypatch):
    async def leer(session, id_parcela):
        return {"estado": None, "ultima_completa": None, "avisos": []}

    async def visto(session, id_parcela, id_aviso):
        entorno["visto"].append((id_parcela, id_aviso))
        return id_aviso == 5

    monkeypatch.setattr(rv, "leer", leer)
    monkeypatch.setattr(rv, "marcar_visto", visto)
    assert correr(main.leer_vigilancia(3, SesionFalsa([]), USUARIO))["avisos"] == []
    assert correr(main.marcar_aviso_visto(3, 5, SesionFalsa([]), USUARIO)) == {"visto": True}
    with pytest.raises(HTTPException) as e:
        correr(main.marcar_aviso_visto(3, 6, SesionFalsa([]), USUARIO))
    assert e.value.status_code == 404 and entorno["visto"] == [(3, 5), (3, 6)]


class Peticion:
    def __init__(self, token=None):
        self.headers = {} if token is None else {"x-cron-token": token}


def test_cron_cerrado_sin_variable_o_con_token_malo(entorno, monkeypatch):
    monkeypatch.delenv("VIGILANCIA_CRON_TOKEN", raising=False)
    for token in (None, "", "algo"):
        with pytest.raises(HTTPException) as e:
            correr(main.vigilancia_semanal(Peticion(token), BackgroundTasks(), SesionFalsa([])))
        assert e.value.status_code == 404
    monkeypatch.setenv("VIGILANCIA_CRON_TOKEN", "secreto-largo")
    for token in (None, "", "secreto", "secreto-largo "):
        with pytest.raises(HTTPException) as e:
            correr(main.vigilancia_semanal(Peticion(token), BackgroundTasks(), SesionFalsa([])))
        assert e.value.status_code == 404
    assert entorno["iniciar"] == []


def test_cron_inicia_solo_los_pendientes_del_lote(entorno, monkeypatch):
    monkeypatch.setenv("VIGILANCIA_CRON_TOKEN", "secreto-largo")
    pedidos = []

    async def pendientes(session, limite):
        pedidos.append(limite)
        return [7, 8]

    monkeypatch.setattr(rv, "pendientes_semanales", pendientes)
    tareas = BackgroundTasks()
    r = correr(main.vigilancia_semanal(Peticion("secreto-largo"), tareas, SesionFalsa([])))
    assert r == {"iniciadas": [7, 8]} and pedidos == [3] and len(tareas.tasks) == 2
    assert entorno["iniciar"] == [(7, "semanal"), (8, "semanal")]


def test_caja_con_margen_en_metros():
    c = re_._caja(-71.2, -35.5, -71.19, -35.49, 1000)
    assert c[1] == pytest.approx(-35.5 - 1000 / 110_540) and c[3] == pytest.approx(-35.49 + 1000 / 110_540)
    assert c[0] < -71.2 and c[2] > -71.19
