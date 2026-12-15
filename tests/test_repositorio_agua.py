import asyncio
import json

import services.repositorio_agua as ra
from tests.test_trazado_canal import _Fila


class SesionConfig:
    def __init__(self):
        self.fila = None

    async def execute(self, sentencia, parametros=None):
        if "INSERT INTO parcela_agua" in str(sentencia):
            self.fila = {"desague": parametros["d"], "riego": parametros["r"]}
            return _Fila()
        return _Fila(self.fila)

    async def commit(self):
        pass


def test_config_se_mezcla_y_se_limpia():
    s = SesionConfig()
    assert asyncio.run(ra.leer_config(s, 1)) == {"desague": {}, "riego": {}}
    asyncio.run(ra.guardar_config(s, 1, {"pendiente_pct": 0.4, "malicioso": "x" * 50, "largo_m": "<script>alert(1)</script>"}, None))
    asyncio.run(ra.guardar_config(s, 1, None, {"7": {"acumula": False, "caudal_canal_l_s": 12, "otra": 1}}))
    asyncio.run(ra.guardar_config(s, 1, None, {"9": {"acumula": True}}))
    c = asyncio.run(ra.leer_config(s, 1))
    assert c["desague"] == {"pendiente_pct": 0.4}
    assert c["riego"] == {"7": {"acumula": False, "caudal_canal_l_s": 12}, "9": {"acumula": True}}
    assert json.loads(s.fila["riego"])["7"]["caudal_canal_l_s"] == 12


def test_id_de_cultivo_invalido():
    import pytest
    with pytest.raises(ValueError):
        asyncio.run(ra.guardar_config(SesionConfig(), 1, None, {"abc": {}}))
