"""Historial del predio: una sola lista por fecha, solo para el dueno, sin base de datos."""
import asyncio
from datetime import date

import pytest
from fastapi import HTTPException

import main
from services import historial


class Sesion:
    def __init__(self, filas): self.filas, self.parametros = filas, None

    async def execute(self, sentencia, parametros=None):
        self.parametros = parametros
        return self

    def mappings(self): return self
    def all(self): return self.filas


@pytest.fixture(autouse=True)
def predio(monkeypatch):
    async def autorizada(id_parcela, usuario, session):
        if id_parcela != 3:
            raise HTTPException(404, "Predio no existe")
    monkeypatch.setattr(main, "_parcela_autorizada", autorizada)


def pedir(sesion, id_parcela=3):
    return asyncio.run(main.historial_parcela(id_parcela, session=sesion, usuario={"id": 7, "rol": "agricultor"}))


def test_devuelve_los_sucesos_con_la_fecha_en_texto():
    fila = {"tipo": "labor", "id": 5, "fecha": date(2026, 11, 20), "que": "riego", "zona": None, "id_cultivo": 2, "especie": "papa", "id_potrero": None, "id_origen": None, "orden": 2}
    r = pedir(Sesion([fila]))
    assert r["sucesos"] == [{"tipo": "labor", "id": 5, "fecha": "2026-11-20", "que": "riego", "zona": None, "id_cultivo": 2, "especie": "papa",
                              "id_potrero": None, "id_origen": None}]


def test_solo_pide_labores_y_etapas_que_la_interfaz_sabe_nombrar():
    sesion = Sesion([])
    pedir(sesion)
    assert sesion.parametros["labores"] == list(main.LABORES_ANOTABLES)
    assert sesion.parametros["fases"] == list(main.FASES_REPORTE)
    assert sesion.parametros["n"] == historial.SUCESOS_MAX


def test_un_predio_ajeno_no_muestra_nada():
    sesion = Sesion([])
    with pytest.raises(HTTPException) as e:
        pedir(sesion, id_parcela=4)
    assert e.value.status_code == 404 and sesion.parametros is None
