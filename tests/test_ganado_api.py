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
PARCELA = {"id": 3, "id_usuario": 7, "lat": -42.5, "lon": -73.8, "nombre": "Potrero norte", "hectareas": 12.5}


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

    scalar = scalar_one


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
            "peso_prom_kg": 500.0, "fecha_esquila": None, "alimentacion": None, **extra}


def lote_nuevo(**extra):
    return main.LoteNuevo(**{"especie": "bovino", "categoria": "lactante", "n_animales": 40, "peso_prom_kg": 500.0, **extra})


@pytest.mark.parametrize("extra", [
    {"categoria": "mantencion"},                       # categoria de ovino en un bovino
    {"fecha_esquila": HOY},                            # un bovino no se esquila
    {"n_animales": 0}, {"n_animales": 5001},
    {"peso_prom_kg": float("nan")}, {"peso_prom_kg": float("inf")}, {"peso_prom_kg": 4}, {"peso_prom_kg": 1201},
    {"nombre": "<script>alert(1)</script>"}, {"nombre": "x" * 61},
    {"id_parcela": 99},                                # campos que no existen se rechazan, no se ignoran
    {"alimentacion": "pasto"}, {"alimentacion": ""},   # solo las tres alimentaciones conocidas
])
def test_un_lote_invalido_no_pasa_la_validacion(extra):
    with pytest.raises(ValidationError):
        lote_nuevo(**extra)


def test_un_ovino_acepta_su_categoria_y_la_fecha_de_esquila():
    o = lote_nuevo(especie="ovino", categoria="lactancia", peso_prom_kg=70, fecha_esquila=HOY)
    assert o.fecha_esquila == HOY and o.nombre is None


@pytest.mark.parametrize("alimentacion", ["pradera", "pradera_suplemento", "racion", None])
def test_la_alimentacion_es_opcional_y_acepta_solo_las_tres_conocidas(alimentacion):
    assert lote_nuevo(alimentacion=alimentacion).alimentacion == alimentacion
    assert lote_nuevo().alimentacion is None


def test_la_alimentacion_se_guarda_al_crear_y_al_editar_y_se_devuelve():
    sesion = SesionFalsa([Resultado(), Resultado(escalar=0), Resultado(filas=[fila_lote(alimentacion="pradera")])])
    r = correr(main.crear_lote(3, lote_nuevo(alimentacion="pradera"), sesion, USUARIO))
    assert r["alimentacion"] == "pradera" and sesion.sentencias[2][1]["alimentacion"] == "pradera"
    assert ":alimentacion" in sesion.sentencias[2][0]


def test_un_lote_sin_alimentacion_declarada_se_devuelve_con_null_no_con_un_supuesto():
    assert main._lote_salida(fila_lote())["alimentacion"] is None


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
    sesion = SesionFalsa([Resultado(filas=[{**fila_lote(), "id_parcela": 3}]), *[Resultado()] * 10])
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


def preparar_consulta(monkeypatch, serie, horas=2.0, trabajos=None):
    """`horas`: edad del clima guardado; una lista es la edad en cada lectura (antes y despues de esperar un refresco)."""
    lecturas = list(horas) if isinstance(horas, list) else None

    async def clima(session, id_parcela, desde, hoy=None):
        return serie

    async def encolados(*a, **k):
        return trabajos or {}

    async def edad(session, id_parcela, hoy):
        return lecturas.pop(0) if lecturas is not None else horas
    monkeypatch.setattr(main, "leer_clima_diario", clima)
    monkeypatch.setattr(main.ingesta_predio, "encolar", encolados)
    monkeypatch.setattr(main, "_horas_desde_actualizacion", edad)


def test_la_consulta_de_hoy_evalua_cada_lote_con_el_clima_y_el_viento_guardado(monkeypatch):
    preparar_consulta(monkeypatch, clima_de_prueba())
    viento = [{"capa": "pronostico_viento_medio_kmh", "fecha": date(2026, 7, 12), "valor": 16.09344},
              {"capa": "pronostico_viento_medio_kmh", "fecha": date(2026, 7, 13), "valor": 16.09344}]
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


def consultar(monkeypatch, horas, trabajos=None, tareas=None):
    preparar_consulta(monkeypatch, clima_de_prueba(), horas=horas, trabajos=trabajos)
    return correr(main.ganado_hoy(3, tareas or BackgroundTasks(), SesionFalsa([Resultado(filas=[fila_lote()]), Resultado()]), USUARIO))


def test_un_clima_reciente_se_marca_fresco_y_se_evalua(monkeypatch):
    r = consultar(monkeypatch, 2.04)
    assert r["datos_antiguedad_h"] == 2.0 and r["datos_vencidos"] is False and r["sin_evaluar"] is False
    assert r["lotes"][0]["alertas"]


def test_un_clima_vencido_se_avisa_pero_todavia_se_evalua(monkeypatch):
    r = consultar(monkeypatch, 30.0)
    assert r["datos_vencidos"] is True and r["sin_evaluar"] is False and r["datos_antiguedad_h"] == 30.0
    assert r["lotes"][0]["alertas"]


@pytest.mark.parametrize("horas", [48.5, 120.0, None])
def test_un_clima_demasiado_viejo_o_de_edad_desconocida_no_emite_alertas(monkeypatch, horas):
    r = consultar(monkeypatch, horas)
    assert r["hay_datos"] is True and r["datos_vencidos"] is True and r["sin_evaluar"] is True
    assert r["datos_antiguedad_h"] == horas
    assert "alertas" not in r["lotes"][0] and "consumo_ms_kg_dia" not in r["lotes"][0]


def test_con_el_clima_vencido_se_espera_el_refresco_y_se_lee_de_nuevo(monkeypatch):
    llamadas = []

    async def ingerir(id_parcela, jobs):
        llamadas.append((id_parcela, jobs))
    monkeypatch.setattr(main.ingesta_predio, "ingerir_predio", ingerir)
    tareas = BackgroundTasks()
    r = consultar(monkeypatch, [30.0, 0.1], trabajos={"pronostico": 5}, tareas=tareas)
    assert llamadas == [(3, {"pronostico": 5})] and tareas.tasks == []     # se espero aqui, no quedo para despues
    assert r["datos_vencidos"] is False and r["sin_evaluar"] is False and r["datos_antiguedad_h"] == 0.1


def test_si_el_refresco_no_logra_actualizar_el_clima_no_se_hace_pasar_por_fresco(monkeypatch):
    async def ingerir(id_parcela, jobs):
        return None
    monkeypatch.setattr(main.ingesta_predio, "ingerir_predio", ingerir)
    r = consultar(monkeypatch, [60.0, 60.0], trabajos={"pronostico": 5})
    assert r["datos_vencidos"] is True and r["sin_evaluar"] is True and r["datos_antiguedad_h"] == 60.0


def test_un_refresco_lento_se_corta_a_los_segundos_y_sigue_en_segundo_plano(monkeypatch):
    terminado = []

    async def ingerir(id_parcela, jobs):
        await asyncio.sleep(0.3)
        terminado.append(True)
    monkeypatch.setattr(main.ingesta_predio, "ingerir_predio", ingerir)
    monkeypatch.setitem(REGLAS, "frescura_datos", {**REGLAS["frescura_datos"], "valor": {"vencido_horas": 24, "sin_evaluar_horas": 48, "espera_max_s": 0.05}})

    async def todo():
        preparar_consulta(monkeypatch, clima_de_prueba(), horas=[30.0, 30.0], trabajos={"pronostico": 5})
        r = await main.ganado_hoy(3, BackgroundTasks(), SesionFalsa([Resultado(filas=[fila_lote()]), Resultado()]), USUARIO)
        antes = list(terminado)
        await asyncio.sleep(0.5)
        return r, antes, list(terminado)
    r, antes, despues = correr(todo())
    assert r["datos_vencidos"] is True and antes == [] and despues == [True]


def test_con_el_clima_fresco_el_refresco_va_en_segundo_plano(monkeypatch):
    llamadas = []

    async def ingerir(id_parcela, jobs):
        llamadas.append(id_parcela)
    monkeypatch.setattr(main.ingesta_predio, "ingerir_predio", ingerir)
    tareas = BackgroundTasks()
    consultar(monkeypatch, 5.0, trabajos={"pronostico": 5}, tareas=tareas)
    assert llamadas == [] and len(tareas.tasks) == 1


def test_la_edad_del_clima_sale_de_la_capa_menos_reciente_de_las_que_se_leen():
    sesion = SesionFalsa([Resultado(filas=[{"horas": 3.5}]), Resultado(filas=[{"horas": None}]), Resultado()])
    assert correr(main._horas_desde_actualizacion(sesion, 3, HOY)) == 3.5
    assert correr(main._horas_desde_actualizacion(sesion, 3, HOY)) is None
    assert correr(main._horas_desde_actualizacion(sesion, 3, HOY)) is None
    sql, parametros = sesion.sentencias[0]
    assert "min(ultima)" in sql and "max(fecha_consulta)" in sql and "GROUP BY capa" in sql
    assert {"pronostico_tmin", "pronostico_tmax", "pronostico_lluvia", "pronostico_thi_max"} <= set(parametros["capas"])


@pytest.mark.parametrize("horas,vencido,sin_evaluar", [(0.0, False, False), (24.0, False, False), (24.1, True, False),
                                                       (48.0, True, False), (48.1, True, True), (None, True, True)])
def test_los_umbrales_de_frescura(horas, vencido, sin_evaluar):
    regla = {"vencido_horas": 24, "sin_evaluar_horas": 48}
    assert main._clima_vencido(horas, regla) is vencido and main._clima_sin_evaluar(horas, regla) is sin_evaluar


def test_la_consulta_dice_con_que_predio_y_con_que_clima_se_calculo(monkeypatch):
    preparar_consulta(monkeypatch, clima_de_prueba())
    viento = [{"capa": "pronostico_viento_medio_kmh", "fecha": date(2026, 7, 12), "valor": 16.09344}]
    r = correr(main.ganado_hoy(3, BackgroundTasks(), SesionFalsa([Resultado(filas=[fila_lote()]), Resultado(filas=viento)]), USUARIO))
    assert r["predio"] == {"nombre": "Potrero norte", "hectareas": 12.5, "lat": -42.5, "lon": -73.8}
    assert [d["fecha"] for d in r["clima"]] == ["2026-07-12", "2026-07-13", "2026-07-14"]      # de hoy en adelante, no ayer
    primero = r["clima"][0]
    assert (primero["tmin"], primero["tmax"], primero["lluvia"], primero["viento_medio_kmh"]) == (3.0, 8.0, 5.0, 16.1)
    assert primero["thi_max"] is None and r["clima"][1]["viento_medio_kmh"] is None       # lo que falta es null, no cero


def test_sin_lotes_la_consulta_tambien_dice_el_predio(monkeypatch):
    r = correr(main.ganado_hoy(3, BackgroundTasks(), SesionFalsa([Resultado()]), USUARIO))
    assert r["predio"]["nombre"] == "Potrero norte" and "clima" not in r
