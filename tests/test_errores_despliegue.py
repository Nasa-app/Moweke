"""Desplegar la API antes que la migracion o el seed: la respuesta es un 503 claro, no un 500."""
import json

import pytest
from sqlalchemy.exc import ProgrammingError

import main
from services import motor_pastoreo
from test_ganado_api import USUARIO, correr
from test_pastoreo_api import entorno  # noqa: F401  (fixture del entorno de pastoreo)


class ErrorPg(Exception):
    def __init__(self, sqlstate=None):
        super().__init__("error de la base")
        self.sqlstate = sqlstate


def _sql(sqlstate=None, nombre=None):
    causa = type(nombre, (Exception,), {})("asyncpg") if nombre else ErrorPg(sqlstate)
    envuelto = ErrorPg(sqlstate)
    envuelto.__cause__ = causa
    err = ProgrammingError("SELECT 1", {}, envuelto)
    err.__cause__ = envuelto
    return err


def _cuerpo(respuesta):
    return json.loads(respuesta.body)


def test_regla_faltante_es_503_con_mensaje_claro():
    r = correr(main._regla_faltante(None, motor_pastoreo.ReglaFaltante("falta la regla pastoreo_ua en regla_ganado")))
    assert r.status_code == 503 and r.headers["retry-after"] == "60"
    assert "actualizando" in _cuerpo(r)["detail"]
    assert "pastoreo_ua" not in _cuerpo(r)["detail"]    # el detalle va al log, no al usuario


def test_regla_faltante_sigue_siendo_keyerror():
    with pytest.raises(KeyError):
        motor_pastoreo.agua_bebida(1.0, {})
    with pytest.raises(motor_pastoreo.ReglaFaltante):
        motor_pastoreo.agua_bebida(1.0, {})


@pytest.mark.parametrize("estado", ["42P01", "42703"])
def test_tabla_o_columna_inexistente_es_503(estado):
    r = correr(main._esquema_de_la_base(None, _sql(estado)))
    assert r.status_code == 503 and "actualizando" in _cuerpo(r)["detail"]


def test_se_reconoce_por_el_nombre_de_la_excepcion_de_asyncpg():
    assert main._esquema_desactualizado(_sql(None, "UndefinedTableError"))
    assert main._esquema_desactualizado(_sql(None, "UndefinedColumnError"))


def test_otro_error_de_sql_sigue_siendo_500():
    err = _sql("23505")    # violacion de unicidad: un bug real, no un despliegue a medias
    assert not main._esquema_desactualizado(err)
    with pytest.raises(ProgrammingError):
        correr(main._esquema_de_la_base(None, err))


def test_el_endpoint_de_pastoreo_levanta_la_regla_faltante(monkeypatch):
    async def sin_reglas(session):
        return {}

    monkeypatch.setattr(main, "_reglas_ganado", sin_reglas)
    from test_ganado_api import Resultado, SesionFalsa
    with pytest.raises(motor_pastoreo.ReglaFaltante):
        correr(main.pastoreo(3, main.RebanoPastoreo(vaca=8), SesionFalsa([Resultado([])]), USUARIO))


def test_los_manejadores_estan_registrados():
    assert motor_pastoreo.ReglaFaltante in main.app.exception_handlers
    assert ProgrammingError in main.app.exception_handlers
