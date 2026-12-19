"""Borrar mis datos: la cuenta y todo lo suyo se borran en el servidor, no solo en el telefono."""
import asyncio
import glob
import os
import re

import pytest
from fastapi import HTTPException

import main

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class SesionFalsa:
    def __init__(self):
        self.sentencias, self.confirmado = [], False

    async def execute(self, sentencia, parametros=None):
        self.sentencias.append((str(sentencia), parametros))

    async def commit(self):
        self.confirmado = True


def borrar(rol="agricultor", id_usuario=41):
    sesion = SesionFalsa()
    respuesta = asyncio.run(main.borrar_cuenta(sesion, {"id": id_usuario, "nombre": "Anónimo", "rol": rol}))
    return sesion, respuesta


def tabla_borrada(sentencia):
    return re.match(r"DELETE FROM (\w+)", sentencia).group(1)


def tablas_que_apuntan_a(padres):
    """Las tablas de database/*.sql con una llave foranea hacia alguna de `padres`."""
    hijas = set()
    for archivo in glob.glob(os.path.join(RAIZ, "database", "*.sql")):
        tabla = None
        for linea in open(archivo, encoding="utf-8"):
            creada = re.search(r"CREATE TABLE (?:IF NOT EXISTS )?(\w+)", linea)
            if creada:
                tabla = creada.group(1)
            alterada = re.search(r"ALTER TABLE (\w+) ADD COLUMN .*REFERENCES (\w+)\(", linea)
            if alterada and alterada.group(2) in padres:
                hijas.add(alterada.group(1))
            elif tabla and re.search(r"REFERENCES (%s)\(" % "|".join(padres), linea):
                hijas.add(tabla)
    return hijas


def test_borra_todo_en_una_sola_transaccion_y_al_final_la_cuenta():
    sesion, respuesta = borrar(id_usuario=41)
    assert respuesta == {"borrada": True} and sesion.confirmado
    assert all(parametros == {"u": 41} for _, parametros in sesion.sentencias)
    tablas = [tabla_borrada(s) for s, _ in sesion.sentencias]
    assert tablas[-2:] == ["parcela", "usuarios"]
    # los cultivos van despues de sus reportes y labores, y antes del predio
    assert tablas.index("fenologia_observada") < tablas.index("predio_cultivos")
    assert tablas.index("manejo_predio") < tablas.index("predio_cultivos")
    assert tablas.index("respuesta_alerta") < tablas.index("alerta_busqueda_variedad")


def test_no_queda_fuera_ninguna_tabla_que_apunte_a_la_cuenta_sus_predios_o_sus_cultivos():
    borradas = {tabla_borrada(s) for s in main.BORRADO_CUENTA}
    padres = ("usuarios", "parcela", "predio_cultivos", "alerta_busqueda_variedad")
    faltan = tablas_que_apuntan_a(padres) - borradas
    assert not faltan, f"Agrega estas tablas a main.BORRADO_CUENTA: {sorted(faltan)}"


def test_solo_toca_lo_de_esa_cuenta():
    for sentencia in main.BORRADO_CUENTA:
        assert ":u" in sentencia, sentencia


def test_una_cuenta_de_admin_no_se_borra_desde_la_app():
    with pytest.raises(HTTPException) as error:
        borrar(rol="admin")
    assert error.value.status_code == 403
