"""Ventana de siembra por clima del predio (services.ventana_siembra) y su endpoint, sin base de datos."""
import asyncio

import numpy as np
import pandas as pd
import pytest
from fastapi import HTTPException

import main
from services.ventana_siembra import ventana_siembra

CALIDO = dict(tb=10.0, tc=35.0, temperatura_letal=0.0, ciclo_min_dias=90, ciclo_max_dias=110)


def historia(media=11.0, amplitud=8.0, pico_doy=15, diurna=4.0, anios=range(2000, 2013)):
    """Un clima sinusoidal sin ruido: temperatura media anual `media`, mas calida hacia el dia `pico_doy`."""
    h = {}
    for a in anios:
        idx = pd.date_range(f"{a}-01-01", f"{a}-12-31", freq="D")
        t = media + amplitud * np.cos(2 * np.pi * (idx.day_of_year - pico_doy) / 365)
        h[a] = pd.DataFrame({"tmin": t - diurna, "tmax": t + diurna, "lluvia": 0.0}, index=idx)
    return h


def test_en_el_sur_la_ventana_de_un_cultivo_de_calor_cae_en_primavera_y_verano():
    r = ventana_siembra(CALIDO, historia(pico_doy=15))
    v = r["ventana"]
    assert r["estado"] == "ok" and not v["todo_el_ano"]
    assert "11-01" <= v["mejor"] or v["mejor"] <= "01-31"        # verano austral
    assert v["inicio"] > v["fin"]                                # la ventana cruza el fin de ano y no se parte en dos
    assert not ("05-01" <= v["mejor"] <= "08-31")


def test_en_el_norte_la_misma_especie_se_siembra_seis_meses_despues():
    r = ventana_siembra(CALIDO, historia(pico_doy=196))
    v = r["ventana"]
    assert r["estado"] == "ok" and "04-01" <= v["inicio"] <= v["mejor"] <= v["fin"] <= "09-30"


def test_la_fecha_fija_se_marca_dentro_o_fuera_de_la_ventana_del_predio():
    sur, norte = historia(pico_doy=15), historia(pico_doy=196)
    assert ventana_siembra(CALIDO, sur, (12, 1))["fija"]["dentro"] is True
    assert ventana_siembra(CALIDO, norte, (12, 1))["fija"] == {"fecha": "12-01", "confiabilidad": 0.0, "dentro": False}


def test_sin_estacion_fria_cualquier_semana_sirve_y_no_hay_mejor_fecha():
    r = ventana_siembra(CALIDO, historia(media=25.0, amplitud=1.0))
    v = r["ventana"]
    assert v["todo_el_ano"] is True and v["mejor"] is None and v["inicio"] is None and v["fin"] is None


def test_un_lugar_demasiado_frio_para_la_especie_no_tiene_ventana():
    r = ventana_siembra({**CALIDO, "tb": 15.0}, historia(media=6.0, amplitud=4.0))
    assert r["estado"] == "sin_ventana" and r["mejor_confiabilidad"] < 0.8 and "ventana" not in r


def test_la_helada_letal_cierra_las_fechas_cuyo_ciclo_la_alcanza():
    # media 8 C con 8 C de amplitud: el invierno baja de 0 C en la minima; una especie sin base de temperatura solo
    # se limita por la helada
    r = ventana_siembra({"tb": None, "tc": None, "temperatura_letal": 0.0, "ciclo_min_dias": 90, "ciclo_max_dias": 90},
                        historia(media=9.0, amplitud=8.0, pico_doy=15))
    assert r["estado"] == "ok" and r["confianza"] == "baja" and not r["ventana"]["todo_el_ano"]


def test_el_ciclo_es_el_punto_medio_y_un_ciclo_largo_no_se_modela():
    assert ventana_siembra({**CALIDO, "ciclo_min_dias": 80, "ciclo_max_dias": 120}, historia())["ciclo_dias"] == 100
    assert ventana_siembra({**CALIDO, "ciclo_min_dias": 400, "ciclo_max_dias": 500}, historia()) == {
        "estado": "no_modelado", "motivo": "ciclo_largo", "ciclo_dias": 450}


@pytest.mark.parametrize("req,motivo", [
    (None, "sin_requisitos"),
    ({**CALIDO, "ciclo_min_dias": None}, "sin_ciclo"),
    ({**CALIDO, "ciclo_min_dias": 0}, "sin_ciclo"),
    ({"tb": None, "tc": None, "temperatura_letal": None, "ciclo_min_dias": 90, "ciclo_max_dias": 90}, "sin_temperaturas"),
])
def test_sin_datos_de_la_especie_no_se_inventa_una_fecha(req, motivo):
    r = ventana_siembra(req, historia())
    assert r["estado"] == "no_modelado" and r["motivo"] == motivo


def test_con_poca_historia_no_se_calcula():
    assert ventana_siembra(CALIDO, historia(anios=range(2000, 2004)))["motivo"] == "sin_historia"
    assert ventana_siembra(CALIDO, None)["motivo"] == "sin_historia"


def test_un_ano_incompleto_o_con_huecos_no_cuenta():
    h = historia(anios=range(2000, 2008))
    h[2003] = h[2003].iloc[:200]
    h[2005] = h[2005].copy()
    h[2005].iloc[10, 0] = np.nan
    r = ventana_siembra(CALIDO, h)
    # 2000-2007 son 8 anos; fuera 2003 y 2005 y sus anteriores (el ciclo necesita el ano siguiente): quedan 2000, 2006
    assert r["estado"] == "no_modelado" and r["motivo"] == "sin_historia"


def test_usa_solo_los_ultimos_quince_anos():
    r = ventana_siembra(CALIDO, historia(anios=range(1980, 2013)))
    assert r["anios"] == 15 and r["periodo"] == [1997, 2012]


# ------------------------------------------------------------------ endpoint
USUARIO = {"id": 7, "rol": "agricultor"}


class RepoFalso:
    def __init__(self, session):
        pass

    async def requisitos_genericos(self):
        return [{"especie": "papa", **CALIDO}, {"especie": "ajo", **CALIDO, "ciclo_min_dias": None},
                {"especie": "pino", **CALIDO}, {"especie": "frejol", **CALIDO}]

    async def identidades(self):
        return {"papa": {"nombre_es": "Papa", "categorias": ["roots/tubers"]},
                "ajo": {"nombre_es": "Ajo", "categorias": ["vegetables"]},
                "pino": {"nombre_es": "Pino", "categorias": ["forest/wood"]},
                "frejol": {"nombre_cientifico": "Phaseolus vulgaris", "categorias": []}}

    async def especies_con_fenologia(self):
        return {"papa"}

    async def especies_con_rasgos_rotacion(self):
        return ["papa"]

    async def rasgos_rotacion(self, especie):
        return {"siembra_mes": 10, "siembra_dia": 15, "perenne": False}


@pytest.fixture
def entorno(monkeypatch):
    async def autorizada(id_parcela, usuario, session):
        return {"id": id_parcela, "id_usuario": 7, "lat": -42.5, "lon": -73.8}

    async def hist(session, id_parcela):
        return historia()

    monkeypatch.setattr(main, "_parcela_autorizada", autorizada)
    monkeypatch.setattr(main, "leer_historia", hist)
    monkeypatch.setattr(main, "RepositorioPostgres", RepoFalso)


def llamar(**extra):
    args = {"especie": None, "limite": 30, **extra}
    return asyncio.run(main.ventana_siembra_predio(3, **args, session=None, usuario=USUARIO))


def test_el_endpoint_deja_fuera_forestales_y_especies_sin_ciclo_y_pone_primero_las_con_seguimiento(entorno):
    r = llamar()
    assert [e["especie"] for e in r["especies"]] == ["papa", "frejol"]
    assert r["especies"][0]["con_seguimiento"] is True and r["especies"][0]["fija"]["fecha"] == "10-15"
    assert r["especies"][1]["nombre"] == "Phaseolus vulgaris" and "fija" not in r["especies"][1]


def test_el_endpoint_devuelve_lo_pedido_aunque_no_se_pueda_modelar(entorno):
    r = llamar(especie="ajo, pino, no_existe")
    por_clave = {e["especie"]: e for e in r["especies"]}
    assert por_clave["ajo"]["estado"] == "no_modelado" and por_clave["ajo"]["motivo"] == "sin_ciclo"
    assert "pino" in por_clave and "no_existe" not in por_clave


def test_el_endpoint_respeta_el_limite(entorno):
    assert len(llamar(limite=1)["especies"]) == 1


def test_sin_historia_responde_409(entorno, monkeypatch):
    async def vacia(session, id_parcela):
        return {}

    monkeypatch.setattr(main, "leer_historia", vacia)
    with pytest.raises(HTTPException) as e:
        llamar()
    assert e.value.status_code == 409
