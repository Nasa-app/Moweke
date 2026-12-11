"""Ganado: registro de lotes (validacion, tope, dueño) y la consulta de hoy, sin base de datos."""
import asyncio
from datetime import date, timedelta

import pandas as pd
import pytest
from fastapi import BackgroundTasks, HTTPException
from pydantic import ValidationError

import main
from test_motor_ganado import REGLAS

HOY = date(2026, 7, 12)
USUARIO = {"id": 7, "rol": "agricultor"}
PARCELA = {"id": 3, "id_usuario": 7, "lat": -42.5, "lon": -73.8}


def correr(corrutina):
    return asyncio.run(corrutina)


class Resultado:
    def __init__(self, filas=None, escalar=None):
        self._filas, self._escalar = filas or [], escalar

    def first(self):
        return self._filas[0] if self._filas else None

    def one(self):
        return self._filas[0]

    def all(self):
        return self._filas

    def mappings(self):
        return self

    def scalar_one(self):
        return self._escalar


class SesionFalsa:
    def __init__(self, respuestas):
        self.respuestas, self.sentencias, self.confirmado = list(respuestas), [], False

    async def execute(self, sentencia, parametros=None):
        self.sentencias.append((str(sentencia), parametros))
        return self.respuestas.pop(0)

    async def commit(self):
        self.confirmado = True


@pytest.fixture(autouse=True)
def entorno(monkeypatch):
    async def autorizada(id_parcela, usuario, session):
        return {**PARCELA, "id": id_parcela}

    async def reglas(session):
        return REGLAS

    monkeypatch.setattr(main, "_parcela_autorizada", autorizada)
    monkeypatch.setattr(main, "_reglas_ganado", reglas)
    monkeypatch.setattr(main, "hoy_local", lambda lon=None: HOY)


def fila_lote(**extra):
    return {"id": 11, "nombre": None, "especie": "bovino", "categoria": "lactante", "n_animales": 40,
            "peso_prom_kg": 500.0, "fecha_esquila": None, **extra}


def lote_nuevo(**extra):
    return main.LoteNuevo(**{"especie": "bovino", "categoria": "lactante", "n_animales": 40, "peso_prom_kg": 500.0, **extra})


@pytest.mark.parametrize("extra", [
    {"categoria": "mantencion"},                       # categoria de ovino en un bovino
    {"fecha_esquila": HOY},                            # un bovino no se esquila
    {"n_animales": 0}, {"n_animales": 5001},
    {"peso_prom_kg": float("nan")}, {"peso_prom_kg": float("inf")}, {"peso_prom_kg": 4}, {"peso_prom_kg": 1201},
    {"nombre": "<script>alert(1)</script>"}, {"nombre": "x" * 61},
    {"id_parcela": 99},                                # campos que no existen se rechazan, no se ignoran
])
def test_un_lote_invalido_no_pasa_la_validacion(extra):
    with pytest.raises(ValidationError):
        lote_nuevo(**extra)


def test_un_ovino_acepta_su_categoria_y_la_fecha_de_esquila():
    o = lote_nuevo(especie="ovino", categoria="lactancia", peso_prom_kg=70, fecha_esquila=HOY)
    assert o.fecha_esquila == HOY and o.nombre is None


def test_crea_el_lote_con_candado_conteo_e_insercion_y_confirma():
    sesion = SesionFalsa([Resultado(), Resultado(escalar=2), Resultado(filas=[fila_lote()])])
    r = correr(main.crear_lote(3, lote_nuevo(), sesion, USUARIO))
    assert r["id"] == 11 and r["n_animales"] == 40 and sesion.confirmado
    assert "pg_advisory_xact_lock" in sesion.sentencias[0][0] and sesion.sentencias[0][1]["id"] == 3
    assert "INSERT INTO lote_ganado" in sesion.sentencias[2][0] and sesion.sentencias[2][1]["p"] == 3


def test_hay_un_tope_de_lotes_por_predio():
    sesion = SesionFalsa([Resultado(), Resultado(escalar=main.LOTES_MAX_POR_PARCELA)])
    with pytest.raises(HTTPException) as error:
        correr(main.crear_lote(3, lote_nuevo(), sesion, USUARIO))
    assert error.value.status_code == 409 and not sesion.confirmado


def test_un_peso_fuera_del_rango_plausible_de_la_especie_se_rechaza_antes_de_tocar_la_base():
    sesion = SesionFalsa([])
    with pytest.raises(HTTPException) as error:
        correr(main.crear_lote(3, lote_nuevo(especie="ovino", categoria="lactancia", peso_prom_kg=400), sesion, USUARIO))
    assert error.value.status_code == 422 and sesion.sentencias == []


@pytest.mark.parametrize("esquila", [HOY + timedelta(days=1), HOY - timedelta(days=main.ESQUILA_DIAS_ATRAS_MAX + 1)])
def test_la_esquila_debe_ser_pasada_y_reciente(esquila):
    nuevo = lote_nuevo(especie="ovino", categoria="mantencion", peso_prom_kg=60, fecha_esquila=esquila)
    with pytest.raises(HTTPException) as error:
        correr(main.crear_lote(3, nuevo, SesionFalsa([]), USUARIO))
    assert error.value.status_code == 422


def test_un_predio_ajeno_no_deja_crear_lotes(monkeypatch):
    async def ajena(id_parcela, usuario, session):
        raise HTTPException(404, "Predio no existe")
    monkeypatch.setattr(main, "_parcela_autorizada", ajena)
    sesion = SesionFalsa([])
    with pytest.raises(HTTPException) as error:
        correr(main.crear_lote(3, lote_nuevo(), sesion, USUARIO))
    assert error.value.status_code == 404 and sesion.sentencias == []


def test_un_lote_de_otro_usuario_responde_404_al_editar_y_al_quitar(monkeypatch):
    async def ajena(id_parcela, usuario, session):
        raise HTTPException(404, "Predio no existe")
    monkeypatch.setattr(main, "_parcela_autorizada", ajena)
    for llamada in (lambda s: main.editar_lote(11, lote_nuevo(), s, USUARIO), lambda s: main.quitar_lote(11, s, USUARIO)):
        sesion = SesionFalsa([Resultado(filas=[{**fila_lote(), "id_parcela": 99}])])
        with pytest.raises(HTTPException) as error:
            correr(llamada(sesion))
        assert error.value.status_code == 404 and len(sesion.sentencias) == 1 and not sesion.confirmado
        assert error.value.detail == "Lote no existe"       # igual que uno inexistente: no delata cuales hay


def test_un_lote_que_no_existe_responde_404():
    with pytest.raises(HTTPException) as error:
        correr(main.quitar_lote(11, SesionFalsa([Resultado()]), USUARIO))
    assert error.value.status_code == 404


def test_quitar_y_editar_se_acotan_al_predio_del_dueño():
    sesion = SesionFalsa([Resultado(filas=[{**fila_lote(), "id_parcela": 3}]), Resultado()])
    assert correr(main.quitar_lote(11, sesion, USUARIO)) == {"id": 11, "quitado": True}
    sentencia, parametros = sesion.sentencias[-1]
    assert "DELETE FROM lote_ganado" in sentencia and "id_parcela = :p" in sentencia and parametros == {"id": 11, "p": 3}
    sesion = SesionFalsa([Resultado(filas=[{**fila_lote(), "id_parcela": 3}]), Resultado(filas=[fila_lote(n_animales=50)])])
    r = correr(main.editar_lote(11, lote_nuevo(n_animales=50), sesion, USUARIO))
    assert r["n_animales"] == 50 and "id_parcela = :p" in sesion.sentencias[-1][0]


def test_sin_lotes_la_consulta_de_hoy_no_lee_clima(monkeypatch):
    async def no_debe_leer(*a, **k):
        raise AssertionError("no se lee clima sin lotes")
    monkeypatch.setattr(main, "leer_clima_diario", no_debe_leer)
    r = correr(main.ganado_hoy(3, BackgroundTasks(), SesionFalsa([Resultado()]), USUARIO))
    assert r["hay_lotes"] is False and r["lotes"] == []


def clima_de_prueba():
    idx = pd.date_range("2026-07-11", periods=4, freq="D")
    return pd.DataFrame({"tmin": 3.0, "tmax": 8.0, "lluvia": [0, 5, 5, 0], "rh": 85.0,
                         "fuente": "x", "horizonte": ["observado", "pronostico", "pronostico", "pronostico"]}, index=idx)


def preparar_consulta(monkeypatch, serie):
    async def clima(session, id_parcela, desde, hoy=None):
        return serie

    async def sin_trabajos(*a, **k):
        return {}
    monkeypatch.setattr(main, "leer_clima_diario", clima)
    monkeypatch.setattr(main.ingesta_predio, "encolar", sin_trabajos)


def test_la_consulta_de_hoy_evalua_cada_lote_con_el_clima_y_el_viento_guardado(monkeypatch):
    preparar_consulta(monkeypatch, clima_de_prueba())
    viento = [{"capa": "openmeteo_viento_medio_kmh", "fecha": date(2026, 7, 12), "valor": 16.09344},
              {"capa": "openmeteo_viento_medio_kmh", "fecha": date(2026, 7, 13), "valor": 16.09344}]
    sesion = SesionFalsa([Resultado(filas=[fila_lote()]), Resultado(filas=viento)])
    r = correr(main.ganado_hoy(3, BackgroundTasks(), sesion, USUARIO))
    assert r["hay_datos"] is True and r["hoy"] == "2026-07-12" and len(r["lotes"]) == 1
    lote = r["lotes"][0]
    assert lote["consumo_ms_kg_dia"]["min"] == 400.0
    frio = [a for a in lote["alertas"] if a["tipo"] == "frio"]
    assert frio and frio[0]["primer_dia"] == "2026-07-12" and frio[0]["datos"]["viento_medio_kmh"] == pytest.approx(16.09344)
    assert all(a["primer_dia"] >= "2026-07-12" for a in lote["alertas"])      # lo de ayer no cuenta


def test_sin_clima_diario_responde_hay_datos_false_sin_inventar(monkeypatch):
    preparar_consulta(monkeypatch, None)
    r = correr(main.ganado_hoy(3, BackgroundTasks(), SesionFalsa([Resultado(filas=[fila_lote()])]), USUARIO))
    assert r["hay_lotes"] is True and r["hay_datos"] is False and r["lotes"][0]["id"] == 11
    assert "alertas" not in r["lotes"][0]
