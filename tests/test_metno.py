"""MET Norway: del pronostico por paso (hora a hora y despues cada 6 horas) al dia local del predio."""
import math

import pandas as pd

import cliente_metno as metno
from metno_prueba import crudo_metno

LON_GREENWICH = 0.0     # fuera de Chile y a 0 grados: el dia local es el dia UTC


def test_codigo_wmo_de_los_simbolos():
    assert metno.codigo_wmo("clearsky_day") == 0
    assert metno.codigo_wmo("lightrainshowers_night") == 80
    assert metno.codigo_wmo("heavyrainandthunder") == 95
    assert metno.codigo_wmo("snow") == 73
    assert metno.codigo_wmo("algo_nuevo") is None and metno.codigo_wmo(None) is None


def test_dias_completos_hora_a_hora_y_cada_seis_horas():
    crudo = crudo_metno(horarios=48, seis=12, temp=lambda h: 5.0 + h.hour / 2, lluvia_h=0.5)
    d = metno.diario(crudo, LON_GREENWICH)
    assert list(d.index) == [pd.Timestamp("2026-12-21"), pd.Timestamp("2026-12-22"), pd.Timestamp("2026-12-23"),
                             pd.Timestamp("2026-12-24"), pd.Timestamp("2026-12-25")]
    primero = d.loc["2026-12-21"]
    assert primero["tmin"] == 5.0 and primero["tmax"] == 16.5 and primero["lluvia"] == 12.0 and primero["horas"] == 24
    tercero = d.loc["2026-12-23"]           # de 6 en 6 horas: la lluvia no se cuenta dos veces
    assert tercero["lluvia"] == 12.0 and tercero["tmax"] == 16.5 and tercero["tmin"] == 5.0
    assert primero["codigo_tiempo"] == 63


def test_el_ganado_solo_sale_en_los_dias_hora_a_hora():
    d = metno.diario(crudo_metno(horarios=48, seis=12, temp=lambda h: 30.0, rh=60.0, viento_ms=5.0), LON_GREENWICH)
    assert d.loc["2026-12-21", "thi_max"] == 79.8 and d.loc["2026-12-21", "viento_medio_kmh"] == 18.0
    assert math.isnan(d.loc["2026-12-23", "thi_max"])


def test_un_dia_a_medias_queda_fuera_salvo_que_se_pida():
    crudo = crudo_metno(inicio="2026-12-21T15:00:00", horarios=33, seis=4)
    assert pd.Timestamp("2026-12-21") not in metno.diario(crudo, LON_GREENWICH).index
    assert metno.diario(crudo, LON_GREENWICH, horas_minimas=1).loc["2026-12-21", "horas"] == 9


def test_el_dia_se_arma_en_la_hora_de_chile():
    # 03:00 UTC del 22 son las 00:00 del 22 en Santiago en verano (UTC-3): el dia 21 local va de 03:00 UTC a 03:00 UTC.
    crudo = crudo_metno(inicio="2026-12-21T03:00:00", horarios=48, seis=0,
                        temp=lambda h: 20.0 if h.day == 21 or (h.day == 22 and h.hour < 3) else 0.0)
    d = metno.diario(crudo, -73.7)
    assert d.loc["2026-12-21", "tmin"] == 20.0 and d.loc["2026-12-22", "tmax"] == 0.0


def test_el_tiempo_de_ahora():
    a = metno.ahora(crudo_metno(temp=lambda h: 11.4, rh=88.0, viento_ms=5.0, simbolo="cloudy"))
    assert a == {"temperatura_c": 11.4, "humedad_relativa": 88.0, "viento_kmh": 18.0, "codigo_tiempo": 3}


def test_la_consulta_se_identifica_y_recorta_las_coordenadas(monkeypatch):
    pedido = {}

    class R:
        def raise_for_status(self):
            pass

        def json(self):
            return {"properties": {"timeseries": []}}

    monkeypatch.setattr(metno.requests, "get", lambda url, params, headers, timeout: pedido.update(params=params, headers=headers) or R())
    metno.consultar(-42.123456, -73.987654)
    assert pedido["params"] == {"lat": -42.1235, "lon": -73.9877}
    assert "github.com/nasa-app/moweke" in pedido["headers"]["User-Agent"] and "@" not in pedido["headers"]["User-Agent"]


# ---------------------------------------------------------------- ingesta
import asyncio
from datetime import date

import services.ingesta_predio as ingesta


class _Sesion:
    def __init__(self, hoy_guardado):
        self.hoy_guardado = hoy_guardado

    async def execute(self, sentencia, parametros=None):
        return self

    def first(self):
        return (1,) if self.hoy_guardado else None


def _ingesta(monkeypatch, hoy_guardado):
    guardadas = []

    async def guardar(session, filas):
        guardadas.extend(filas)
    # El 21 empieza a las 15:00 UTC (12:00 en Santiago): el dia de hoy llega con 12 horas.
    monkeypatch.setattr(ingesta.cliente_metno, "consultar", lambda lat, lon: crudo_metno(inicio="2026-12-21T15:00:00",
                                                                                         horarios=57, seis=8))
    monkeypatch.setattr(ingesta, "hoy_local", lambda lon=None: date(2026, 12, 21))
    monkeypatch.setattr(ingesta, "guardar_consultas_grilla", guardar)
    asyncio.run(ingesta._pronostico(_Sesion(hoy_guardado), 5, -42.45, -73.78))
    return {(f["capa"], f["periodo_inicio"]) for f in guardadas}


def test_la_primera_consulta_guarda_hoy_aunque_este_a_medias(monkeypatch):
    capas = _ingesta(monkeypatch, hoy_guardado=False)
    assert ("pronostico_tmin", date(2026, 12, 21)) in capas and ("pronostico_tmin", date(2026, 12, 22)) in capas


def test_hoy_a_medias_no_pisa_el_pronostico_completo_de_ayer(monkeypatch):
    capas = _ingesta(monkeypatch, hoy_guardado=True)
    assert ("pronostico_tmin", date(2026, 12, 21)) not in capas and ("pronostico_tmin", date(2026, 12, 22)) in capas
    assert all(c.startswith("pronostico_") and not c.endswith("_horas") for c, _ in capas)
