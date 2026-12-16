"""Endpoints de agua del predio: config guardada, canal de desague, relieve y cache, sin base de datos."""
import json
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest
from fastapi import HTTPException

import main
import services.repositorio_agua as ra
from test_ganado_api import HOY, PARCELA, USUARIO, Resultado, SesionFalsa, correr

PERIMETRO = {"type": "Polygon", "coordinates": [[[-73.801, -42.501], [-73.799, -42.501], [-73.799, -42.499],
                                                  [-73.801, -42.499], [-73.801, -42.501]]]}


def parcela(origen):
    return {**PARCELA, "perimetro": PERIMETRO, "origen_perimetro": origen}


def usar_parcela(monkeypatch, origen):
    async def autorizada(id_parcela, usuario, session):
        return {**parcela(origen), "id": id_parcela}

    monkeypatch.setattr(main, "_parcela_autorizada", autorizada)
    monkeypatch.setattr(main, "hoy_local", lambda lon=None: HOY)


@pytest.fixture(autouse=True)
def limpio():
    main._DEM_FALLIDO_HASTA.clear()


def historia(anios=12):
    rng = np.random.default_rng(1)
    salida = {}
    for a in range(2010, 2010 + anios):
        idx = pd.date_range(f"{a}-01-01", f"{a}-12-31")
        salida[a] = pd.DataFrame({"lluvia": rng.gamma(0.3, 6, len(idx)), "tmin": 5.0, "tmax": 15.0}, index=idx)
    return salida


def desague_sin_parametros(session, **extra):
    return main.canal_desague(3, pendiente_pct=None, largo_m=None, superficie_ha=None, punto_bajo_lon=None,
                              punto_bajo_lat=None, session=session, usuario=USUARIO, **extra)


# ---------------------------------------------------------------- PUT agua-config
def test_config_de_otro_predio_responde_404():
    fila = {"id": 3, "id_usuario": 99}
    with pytest.raises(HTTPException) as e:
        correr(main.guardar_config_agua(3, ra.ConfigAgua(desague=None), SesionFalsa([Resultado([fila])]), USUARIO))
    assert e.value.status_code == 404


def test_config_con_un_cultivo_que_no_es_del_predio_responde_422(monkeypatch):
    usar_parcela(monkeypatch, "dibujado")
    guardado = []

    async def propios(session, id_parcela, ids):
        return {7}

    async def guardar(session, id_parcela, config):
        guardado.append(config)
        return {}

    monkeypatch.setattr(ra, "cultivos_del_predio", propios)
    monkeypatch.setattr(ra, "guardar_config", guardar)
    cuerpo = ra.ConfigAgua(riego={"7": {"acumula": True}, "8": {"acumula": True}})
    with pytest.raises(HTTPException) as e:
        correr(main.guardar_config_agua(3, cuerpo, SesionFalsa([]), USUARIO))
    assert e.value.status_code == 422 and not guardado
    correr(main.guardar_config_agua(3, ra.ConfigAgua(riego={"7": {"acumula": True}}), SesionFalsa([]), USUARIO))
    assert len(guardado) == 1


def test_config_que_supera_el_tope_responde_422(monkeypatch):
    usar_parcela(monkeypatch, "dibujado")

    async def propios(session, id_parcela, ids):
        return ids

    async def guardar(session, id_parcela, config):
        raise ValueError("demasiados cultivos")

    monkeypatch.setattr(ra, "cultivos_del_predio", propios)
    monkeypatch.setattr(ra, "guardar_config", guardar)
    with pytest.raises(HTTPException) as e:
        correr(main.guardar_config_agua(3, ra.ConfigAgua(riego={"7": {}}), SesionFalsa([]), USUARIO))
    assert e.value.status_code == 422


# ---------------------------------------------------------------- GET desague con config vieja o corrupta
def test_desague_no_se_cae_con_lo_guardado_invalido(monkeypatch):
    usar_parcela(monkeypatch, "dibujado")

    async def hist(session, id_parcela):
        return historia()

    async def sin_clima(*a, **k):
        return None

    async def relieve(session, parcela, lon, lat):
        return {"fuente": "falta", "motivo": "sin_dem"}

    monkeypatch.setattr(main, "leer_historia", hist)
    monkeypatch.setattr(main, "leer_clima_diario", sin_clima)
    monkeypatch.setattr(main, "_relieve_canal", relieve)
    guardado = {"desague": json.dumps({"pendiente_pct": "abc", "largo_m": -3, "punto_bajo_lon": "x"}), "riego": "{}"}
    r = correr(desague_sin_parametros(SesionFalsa([Resultado([guardado])])))
    assert r["seccion"]["pendiente_pct"] == 0.3 and r["largo_m"] is None


@pytest.mark.parametrize("pendiente", ["abc", -5, 0, 11])
def test_desague_usa_la_pendiente_guardada_solo_si_es_valida(monkeypatch, pendiente):
    usar_parcela(monkeypatch, "dibujado")

    async def hist(session, id_parcela):
        return historia()

    async def sin_clima(*a, **k):
        return None

    async def relieve(session, parcela, lon, lat):
        return {"fuente": "falta", "motivo": "sin_dem"}

    monkeypatch.setattr(main, "leer_historia", hist)
    monkeypatch.setattr(main, "leer_clima_diario", sin_clima)
    monkeypatch.setattr(main, "_relieve_canal", relieve)
    guardado = {"desague": json.dumps({"pendiente_pct": pendiente}), "riego": "{}"}
    assert correr(desague_sin_parametros(SesionFalsa([Resultado([guardado])])))["seccion"]["pendiente_pct"] == 0.3


# ---------------------------------------------------------------- perimetro aproximado
@pytest.fixture
def dem_prohibido(monkeypatch):
    llamadas = []

    def leer(*a):
        llamadas.append(a)
        raise AssertionError("no se debe pedir el DEM de un perimetro aproximado")

    monkeypatch.setattr(main.cliente_dem, "leer_relieve", leer)
    return llamadas


@pytest.mark.parametrize("origen", ["aproximado", None, "cuadrado_aproximado"])
def test_sistema_hidrico_no_se_calcula_sobre_un_perimetro_inventado(monkeypatch, dem_prohibido, origen):
    usar_parcela(monkeypatch, origen)
    r = correr(main.sistema_hidrico_predio(3, SesionFalsa([]), USUARIO))
    assert r == {"disponible": False, "motivo": "perimetro_aproximado"} and not dem_prohibido


def test_canal_sin_trazado_en_perimetro_aproximado_ni_con_punto_marcado(monkeypatch, dem_prohibido):
    usar_parcela(monkeypatch, "aproximado")
    for lon, lat in ((None, None), (-73.7995, -42.4995)):
        r = correr(main._relieve_canal(SesionFalsa([]), parcela("aproximado"), lon, lat))
        assert r == {"fuente": "falta", "motivo": "perimetro_aproximado"}
    assert not dem_prohibido


def test_desague_en_perimetro_aproximado_calcula_la_seccion_pero_sin_trazado(monkeypatch, dem_prohibido):
    usar_parcela(monkeypatch, "aproximado")

    async def hist(session, id_parcela):
        return historia()

    async def sin_clima(*a, **k):
        return None

    monkeypatch.setattr(main, "leer_historia", hist)
    monkeypatch.setattr(main, "leer_clima_diario", sin_clima)
    r = correr(desague_sin_parametros(SesionFalsa([Resultado([])])))
    assert r["relieve"] == {"fuente": "falta", "motivo": "perimetro_aproximado"}
    assert r["seccion"]["pendiente_pct"] == 0.3 and "trazado" not in r["relieve"] and not dem_prohibido


# ---------------------------------------------------------------- DEM que no responde
def test_si_el_dem_falla_no_se_reintenta_en_cada_visita(monkeypatch):
    reloj = [1000.0]
    monkeypatch.setattr(main, "time", SimpleNamespace(monotonic=lambda: reloj[0]))
    pedidos = []

    async def sin_guardado(session, id_parcela, perimetro):
        return None

    def leer(*a):
        pedidos.append(a)
        raise TimeoutError("DEM sin respuesta")

    monkeypatch.setattr(ra, "leer_relieve", sin_guardado)
    monkeypatch.setattr(main.cliente_dem, "leer_relieve", leer)
    p = {**parcela("dibujado"), "id": 3}
    assert correr(main._relieve_predio(SesionFalsa([]), p)) is None and len(pedidos) == 1
    reloj[0] += main.ESPERA_TRAS_FALLA_DEM_S - 1
    assert correr(main._relieve_predio(SesionFalsa([]), p)) is None and len(pedidos) == 1
    reloj[0] += 2
    assert correr(main._relieve_predio(SesionFalsa([]), p)) is None and len(pedidos) == 2


def test_el_relieve_guardado_no_pide_el_dem(monkeypatch, dem_prohibido):
    async def guardado(session, id_parcela, perimetro):
        return {"plano": {"confiable": True}, "sistema_hidrico": {"disponible": True}}

    monkeypatch.setattr(ra, "leer_relieve", guardado)
    assert correr(main._relieve_predio(SesionFalsa([]), {**parcela("dibujado"), "id": 3}))["plano"]["confiable"]
    assert not dem_prohibido


# ---------------------------------------------------------------- GET agua-somera
@pytest.mark.parametrize("origen", ["aproximado", None])
def test_agua_somera_no_se_calcula_sobre_un_perimetro_inventado(monkeypatch, origen):
    usar_parcela(monkeypatch, origen)
    r = correr(main.agua_somera_predio(3, main.BackgroundTasks(), SesionFalsa([]), USUARIO))
    assert r == {"disponible": False, "motivo": "perimetro_aproximado"}


def test_agua_somera_arma_el_mapa_y_pide_solo_lo_que_falta(monkeypatch):
    from datetime import date
    usar_parcela(monkeypatch, "dibujado")
    monkeypatch.setitem(PARCELA, "hectareas", 10)
    encoladas = []

    async def encolar(session, id_parcela, fuentes):
        encoladas.append(fuentes)
        return {}

    async def estado(session, id_parcela):
        return {f: {"estado": "completo" if f != "verdor_verano" else "en_proceso"} for f in main._FUENTES_AGUA_SOMERA}

    cuadro = {"type": "Polygon", "coordinates": [[[0, 0], [1, 0], [1, 1], [0, 0]]]}

    async def grilla(session, id_parcela):
        return [{"i": i, "j": j, "geometria": cuadro, "fraccion": 1.0, "relleno": 1.0} for i in range(3) for j in range(3)]

    async def config(session, id_parcela):
        return {"desague": {}, "riego": {}, "chequeo_agua": {"plantas": True}}

    monkeypatch.setattr(main.ingesta_predio, "encolar", encolar)
    monkeypatch.setattr(main.ingesta_predio, "estado_ingesta", estado)
    monkeypatch.setattr(main, "leer_grilla", grilla)
    monkeypatch.setattr(main.repositorio_agua, "leer_config", config)
    filas = [{"i": i, "j": j, "capa": capa, "valor": valor, "periodo_inicio": date(2015, 1, 1), "periodo_fin": date(2015, 1, 1)}
             for i in range(3) for j in range(3)
             for capa, valor in (("altitud_m", 10 + 3 * j), ("hand_m", 1 + 3 * j))]
    r = correr(main.agua_somera_predio(3, main.BackgroundTasks(), SesionFalsa([Resultado(filas)]), USUARIO))
    assert encoladas == [main._FUENTES_AGUA_SOMERA]
    assert r["disponible"] and r["por_celda"] and not r["con_verdor_verano"]
    assert len(r["mapa"]["features"]) == 9 and "celdas" not in r
    assert {f["properties"]["nivel"] for f in r["mapa"]["features"]} <= {"segundo", "poco"}
    assert r["cargando"] == ["verdor_verano"] and r["chequeo_agua"] == {"plantas": True}


def test_agua_somera_no_encola_si_algo_falla_antes_de_responder(monkeypatch):
    """FastAPI descarta las tareas en segundo plano si el pedido termina en error: un job encolado antes de un fallo quedaba
    'pendiente' sin que nadie lo corriera hasta que vencia (MINUTOS_JOB_VIGENTE)."""
    usar_parcela(monkeypatch, "dibujado")
    monkeypatch.setitem(PARCELA, "hectareas", 10)
    encoladas = []

    async def encolar(session, id_parcela, fuentes):
        encoladas.append(fuentes)
        return {"relieve": 1}

    async def grilla(session, id_parcela):
        return []

    async def config_rota(session, id_parcela):
        raise RuntimeError("columna chequeo_agua inexistente")

    monkeypatch.setattr(main.ingesta_predio, "encolar", encolar)
    monkeypatch.setattr(main, "leer_grilla", grilla)
    monkeypatch.setattr(main.repositorio_agua, "leer_config", config_rota)
    with pytest.raises(RuntimeError):
        correr(main.agua_somera_predio(3, main.BackgroundTasks(), SesionFalsa([Resultado([])]), USUARIO))
    assert encoladas == []
