"""El mapa de verdor en varias fechas: que pasadas se ofrecen, cual se muestra y con que se compara."""
import asyncio
from datetime import date, timedelta

import pytest
from fastapi import BackgroundTasks

import main
from services import repositorio_clima as repo

HOY = date(2026, 12, 22)


class Filas:
    def __init__(self, filas): self.filas = filas
    def mappings(self): return self
    def all(self): return self.filas


class Sesion:
    def __init__(self, filas): self.filas = filas
    async def execute(self, *a, **k): return Filas(self.filas)


def celda(i, inicio, valor):
    return {"i": i, "j": 0, "periodo_inicio": inicio, "periodo_fin": inicio + timedelta(days=4), "valor": valor, "visible": 1.0}


@pytest.fixture
def grilla(monkeypatch):
    async def leer(session, id_parcela):
        # La segunda celda tiene un cuarto dentro del predio: pesa cuatro veces menos.
        return [{"i": 0, "j": 0, "geometria": {}, "fraccion": 1.0, "relleno": 1.0},
                {"i": 1, "j": 0, "geometria": {}, "fraccion": 0.25, "relleno": 1.0}]
    monkeypatch.setattr(repo, "leer_grilla", leer)


OCT, NOV, DIC = date(2026, 10, 2), date(2026, 11, 11), date(2026, 12, 1)
# Noviembre solo se vio en una de las dos celdas: no alcanza para ser una pasada comun.
FILAS = [celda(0, DIC, 0.8), celda(1, DIC, 0.3), celda(0, NOV, 0.5), celda(0, OCT, 0.6), celda(1, OCT, 0.6)]


def test_ofrece_solo_las_pasadas_que_vieron_el_predio(grilla):
    m = asyncio.run(repo.leer_mapa(Sesion(FILAS), 1, "ndvi", HOY))
    assert [p["fecha"] for p in m["pasadas"]] == ["2026-10-04", "2026-12-03"]
    assert m["fecha_comun"] == "2026-12-03"
    assert m["pasadas"][-1] == {"fecha": "2026-12-03", "media": 0.7, "parte_poco_verdor": 0.2}


def test_muestra_la_fecha_pedida_y_cae_en_la_ultima_si_no_existe(grilla):
    m = asyncio.run(repo.leer_mapa(Sesion(FILAS), 1, "ndvi", HOY, date(2026, 10, 4)))
    assert [e["properties"]["valor"] for e in m["features"]] == [0.6, 0.6]
    m = asyncio.run(repo.leer_mapa(Sesion(FILAS), 1, "ndvi", HOY, date(2026, 11, 13)))
    assert m["fecha_comun"] == "2026-12-03"


def test_una_capa_fija_no_tiene_pasadas(grilla):
    m = asyncio.run(repo.leer_mapa(Sesion(FILAS[:2]), 1, "altitud", HOY))
    assert m["pasadas"] == [] and m["fecha_comun"] is None


@pytest.mark.parametrize("dias, esperado", [(10, 0.66), (40, None)])
def test_compara_con_hace_un_ano_solo_si_hay_un_dato_cercano(monkeypatch, grilla, dias, esperado):
    async def autorizada(*a): return {"origen_perimetro": "dibujado", "lado_celda_m": 63.6, "hectareas": 1.0}
    async def encolar(*a): return []
    async def estado(*a): return {"sentinel2_celdas": {"estado": "listo"}}
    async def ndvi(session, id_parcela, desde):
        return [{"fecha": date(2025, 12, 3) - timedelta(days=dias), "ndvi": 0.66, "visible": 1, "fuente": "Sentinel-2"}]
    monkeypatch.setattr(main, "_parcela_autorizada", autorizada)
    monkeypatch.setattr(main.ingesta_predio, "encolar", encolar)
    monkeypatch.setattr(main.ingesta_predio, "estado_ingesta", estado)
    monkeypatch.setattr(main, "leer_ndvi", ndvi)
    monkeypatch.setattr(repo, "hoy_local", lambda: HOY)
    m = asyncio.run(main.mapa_parcela(1, BackgroundTasks(), "ndvi", None, Sesion(FILAS), {"id": 1}))
    assert (m["hace_un_ano"] or {}).get("media") == esperado
