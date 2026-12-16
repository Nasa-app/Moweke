"""Config de agua del predio: lo que entra se valida con los rangos de los endpoints, lo guardado se lee sin romper."""
import asyncio
import json

import pytest
from pydantic import ValidationError

import main
import services.repositorio_agua as ra
from tests.test_trazado_canal import _Fila


class SesionConfig:
    def __init__(self, fila=None):
        self.fila = fila

    async def execute(self, sentencia, parametros=None):
        if "INSERT INTO parcela_agua" in str(sentencia):
            self.fila = {"desague": parametros["d"], "riego": parametros["r"], "chequeo_agua": parametros["c"]}
            return _Fila()
        return _Fila(self.fila)

    async def commit(self):
        pass


def cuerpo(**partes):
    return ra.ConfigAgua.model_validate(partes)


def test_config_se_mezcla_sin_perder_lo_anterior():
    s = SesionConfig()
    assert asyncio.run(ra.leer_config(s, 1)) == {"desague": {}, "riego": {}, "chequeo_agua": {}}
    asyncio.run(ra.guardar_config(s, 1, cuerpo(desague={"pendiente_pct": 0.4})))
    asyncio.run(ra.guardar_config(s, 1, cuerpo(riego={"7": {"acumula": False, "caudal_canal_l_s": 12, "dias_semana": 5}})))
    asyncio.run(ra.guardar_config(s, 1, cuerpo(riego={"9": {"acumula": True, "estanque_largo_m": None}})))
    c = asyncio.run(ra.leer_config(s, 1))
    assert c["desague"] == {"pendiente_pct": 0.4}
    assert c["riego"] == {"7": {"acumula": False, "caudal_canal_l_s": 12.0, "dias_semana": 5}, "9": {"acumula": True}}
    assert json.loads(s.fila["riego"])["7"]["caudal_canal_l_s"] == 12


def test_los_campos_desconocidos_no_se_guardan():
    s = SesionConfig()
    asyncio.run(ra.guardar_config(s, 1, cuerpo(desague={"largo_m": 80, "malicioso": "x" * 5000},
                                               riego={"7": {"acumula": True, "otra": {"a": 1}}})))
    assert asyncio.run(ra.leer_config(s, 1)) == {"desague": {"largo_m": 80.0}, "riego": {"7": {"acumula": True}},
                                                 "chequeo_agua": {}}


@pytest.mark.parametrize("cuerpo_malo", [
    {"desague": {"pendiente_pct": -5}},
    {"desague": {"pendiente_pct": 0}},
    {"desague": {"pendiente_pct": 11}},
    {"desague": {"pendiente_pct": "abc"}},
    {"desague": {"pendiente_pct": "0.4"}},
    {"desague": {"pendiente_pct": True}},
    {"desague": {"pendiente_pct": float("nan")}},
    {"desague": {"largo_m": float("inf")}},
    {"desague": {"punto_bajo_lon": 200}},
    {"desague": {"punto_bajo_lat": -91}},
    {"riego": {"7": {"eficiencia": 2}}},
    {"riego": {"7": {"dias_semana": 8}}},
    {"riego": {"7": {"dias_semana": 6.5}}},
    {"riego": {"7": {"horas_dia": 25}}},
    {"riego": {"7": {"forma": "triangulo"}}},
    {"riego": {"7": {"acumula": "si"}}},
    {"riego": {"7": {"superficie_m2": 10_000_001}}},
    {"riego": {"7": {"pozo_l_s": -1}}},
    {"riego": {"abc": {}}},
    {"riego": {"-1": {}}},
    {"riego": {"1" * 10: {}}},
    {"riego": {"١٢": {}}},
    {"riego": {str(i): {} for i in range(ra.TOPE_CULTIVOS_CONFIG + 1)}},
])
def test_rechaza_lo_que_los_endpoints_rechazarian(cuerpo_malo):
    with pytest.raises(ValidationError):
        ra.ConfigAgua.model_validate(cuerpo_malo)


def test_el_tope_de_cultivos_cuenta_lo_ya_guardado():
    previo = {str(i): {"acumula": True} for i in range(ra.TOPE_CULTIVOS_CONFIG)}
    s = SesionConfig({"desague": "{}", "riego": json.dumps(previo)})
    with pytest.raises(ValueError):
        asyncio.run(ra.guardar_config(s, 1, cuerpo(riego={"999": {"acumula": True}})))


def test_lo_ya_guardado_e_invalido_se_descarta_al_leer():
    s = SesionConfig({"desague": json.dumps({"pendiente_pct": "abc", "largo_m": 120, "punto_bajo_lon": 500}),
                      "riego": json.dumps({"7": {"eficiencia": 9, "acumula": False, "dias_semana": 3}, "x": {"acumula": True},
                                           "8": "no es un dict"})})
    assert asyncio.run(ra.leer_config(s, 1)) == {"desague": {"largo_m": 120.0},
                                                 "riego": {"7": {"acumula": False, "dias_semana": 3}},
                                                 "chequeo_agua": {}}


def test_chequeo_agua_se_mezcla_y_rechaza_lo_desconocido():
    s = SesionConfig()
    asyncio.run(ra.guardar_config(s, 1, cuerpo(chequeo_agua={"plantas": True})))
    asyncio.run(ra.guardar_config(s, 1, cuerpo(chequeo_agua={"barreno": False, "otro": True})))
    asyncio.run(ra.guardar_config(s, 1, cuerpo(desague={"largo_m": 50})))
    assert asyncio.run(ra.leer_config(s, 1))["chequeo_agua"] == {"plantas": True, "barreno": False}
    with pytest.raises(ValidationError):
        ra.ConfigAgua.model_validate({"chequeo_agua": {"plantas": "si"}})


def test_la_superficie_maxima_es_la_del_endpoint():
    assert ra.SUPERFICIE_MAX_M2 == main.HECTAREAS_MAX * 10000


def test_cultivos_del_predio():
    class Escalares:
        def __init__(self, ids):
            self.ids = ids

        def scalars(self):
            return self

        def all(self):
            return self.ids

    class Sesion:
        def __init__(self):
            self.parametros = None

        async def execute(self, sentencia, parametros=None):
            self.parametros = parametros
            return Escalares([7])

    s = Sesion()
    assert asyncio.run(ra.cultivos_del_predio(s, 3, {7, 8})) == {7}
    assert s.parametros == {"p": 3, "ids": [7, 8]}
    assert asyncio.run(ra.cultivos_del_predio(s, 3, set())) == set()
