"""Ruta de vocaciones del predio, sin base de datos: arma las cuatro notas con el ranking y el clima del predio."""
import asyncio

import pandas as pd
import pytest
from fastapi import BackgroundTasks, HTTPException

import main
from test_vocaciones import CORTES, REGLAS, esp

USUARIO = {"id": 7, "rol": "agricultor"}
PARCELA = {"id": 3, "id_usuario": 7, "lat": -38.7, "lon": -72.6, "hectareas": 10.0, "suelo": None}
CLIMA = pd.DataFrame({"tmin": 8.0, "tmax": 18.0, "lluvia": 3.0}, index=pd.date_range("2025-01-01", periods=365))


def preparar(monkeypatch, normales_tmedia=1.0):
    async def autorizada(id_parcela, usuario, session):
        return dict(PARCELA)

    async def nada(*a, **k):
        return []

    async def sitio(session, id_parcela):
        return {"periodo_clima": ("2025-01-01", "2025-12-31"), "ph": 6.0, "awc_mm": 120.0}

    def armar(parcela, s):
        return {"normales": {"tmedia": normales_tmedia}}, CLIMA, 0.0, 200, None

    pedidos = []

    async def obtener(clave, calcular):
        pedidos.append(clave[1])
        puntaje = 0.8 if clave[1] else 0.4
        return [esp(n, puntaje, ["roots/tubers"]) for n in ("papa", "zanahoria", "betarraga")] + \
               [esp(n, 0.7, ["forage/pasture"]) for n in ("ballica", "trebol", "festuca")], None

    async def reglas(session):
        return REGLAS

    async def cortes(session):
        return dict(CORTES)

    monkeypatch.setattr(main, "_parcela_autorizada", autorizada)
    monkeypatch.setattr(main.ingesta_predio, "encolar", nada)
    monkeypatch.setattr(main, "leer_sitio", sitio)
    monkeypatch.setattr(main, "_armar_datos_sitio", armar)
    monkeypatch.setattr(main, "leer_historia", nada)
    monkeypatch.setattr(main._RANKINGS, "obtener", obtener)
    monkeypatch.setattr(main, "_reglas_ganado", reglas)
    monkeypatch.setattr(main, "_cortes_vocacion", cortes)
    return pedidos


def test_cuatro_notas_con_riego_y_carga(monkeypatch):
    pedidos = preparar(monkeypatch)
    r = asyncio.run(main.vocaciones_predio(3, BackgroundTasks(), session=None, usuario=USUARIO))
    assert sorted(pedidos) == [False, True]
    notas = {n["vocacion"]: n for n in r["vocaciones"]}
    assert notas["cultivos"]["nivel"] == "regular" and notas["cultivos"]["nivel_con_riego"] == "muy_bueno"
    assert notas["ganado"]["ua_ha"] is not None and notas["ganado"]["animales"] is not None
    assert notas["bosque"]["nivel"] == "dificil" and notas["bosque"]["especies"] == []
    assert r["hectareas"] == 10.0


def test_sin_clima_responde_409(monkeypatch):
    preparar(monkeypatch, normales_tmedia=None)
    with pytest.raises(HTTPException) as e:
        asyncio.run(main.vocaciones_predio(3, BackgroundTasks(), session=None, usuario=USUARIO))
    assert e.value.status_code == 409


class _Anidada:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False


class _SesionCortes:
    def __init__(self, filas=None, falla=False):
        self.filas, self.falla = filas or [], falla

    def begin_nested(self):
        return _Anidada()

    async def execute(self, sentencia, parametros=None):
        if self.falla:
            raise RuntimeError("no existe la tabla regla_vocacion")
        filas = self.filas

        class R:
            def mappings(self):
                return self

            def all(self):
                return filas
        return R()


def test_cortes_de_la_tabla_mandan_y_sin_tabla_quedan_los_del_codigo():
    leidos = asyncio.run(main._cortes_vocacion(_SesionCortes([{"clave": "cortes_ua_ha", "valor": "[0.1, 0.4, 0.8]"}])))
    assert leidos["cortes_ua_ha"] == [0.1, 0.4, 0.8] and leidos["cortes_puntaje"] == [0.30, 0.50, 0.70]
    assert asyncio.run(main._cortes_vocacion(_SesionCortes(falla=True))) == main.vocaciones.CORTES_POR_DEFECTO
