"""Potreros: el verdor de cada uno a partir de las celdas del predio, y las reglas de la API, sin base de datos."""
import asyncio
from datetime import date, timedelta

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

import main
from services import potreros

USUARIO = {"id": 7, "rol": "agricultor"}
LADO = 4000.0
OCT, DIC = date(2026, 10, 2), date(2026, 12, 1)


def celda(i, m2, dentro=LADO, id_potrero=1):
    return {"id": id_potrero, "i": i, "j": 0, "m2": m2, "dentro_m2": dentro, "lado_m2": LADO}


def dato(i, inicio, valor):
    return {"i": i, "j": 0, "periodo_inicio": inicio, "valor": valor}


def test_cada_celda_pesa_por_lo_que_comparte_con_el_potrero():
    r = potreros.resumir_verdor([celda(0, 3000), celda(1, 1000)], [dato(0, DIC, 0.8), dato(1, DIC, 0.2)])
    assert r[1]["pasadas"] == [{"fecha": "2026-12-03", "media": 0.65, "parte_poco_verdor": 0.25}]


def test_una_pasada_que_no_vio_el_potrero_no_cuenta_para_el():
    celdas = [celda(0, 4000), celda(1, 4000), celda(5, 4000, id_potrero=2)]
    r = potreros.resumir_verdor(celdas, [dato(0, OCT, 0.5), dato(5, OCT, 0.6), dato(0, DIC, 0.7), dato(1, DIC, 0.7)])
    assert [p["fecha"] for p in r[1]["pasadas"]] == ["2026-12-03"]     # en octubre se vio la mitad
    assert [p["fecha"] for p in r[2]["pasadas"]] == ["2026-10-04"]


def test_las_celdas_del_borde_que_nunca_se_consultan_no_tapan_la_pasada():
    r = potreros.resumir_verdor([celda(0, 4000), celda(1, 300, dentro=300)], [dato(0, DIC, 0.7)])
    assert r[1]["pasadas"][0]["media"] == 0.7


@pytest.mark.parametrize("m2, mezcla", [(4000, False), (1000, True)])
def test_avisa_cuando_el_verdor_incluye_terreno_de_al_lado(m2, mezcla):
    assert potreros.resumir_verdor([celda(0, m2)], [])[1]["mezcla"] is mezcla


class Resultado:
    def __init__(self, fila=None): self.fila = fila
    def first(self): return self.fila
    def one(self): return self.fila
    def mappings(self): return self
    def scalar(self): return self.fila
    def scalar_one(self): return self.fila


class Sesion:
    def __init__(self, *respuestas): self.respuestas, self.sentencias, self.confirmado = list(respuestas), [], False

    async def execute(self, sentencia, parametros=None):
        self.sentencias.append((str(sentencia), parametros))
        return Resultado(self.respuestas.pop(0) if self.respuestas else None)

    async def commit(self): self.confirmado = True


@pytest.fixture(autouse=True)
def predio(monkeypatch):
    async def autorizada(id_parcela, usuario, session):
        if id_parcela != 3:
            raise HTTPException(404, "Predio no existe")
        return {"id": 3}
    monkeypatch.setattr(main, "_parcela_autorizada", autorizada)


def test_un_potrero_no_tiene_cultivo_y_animales_a_la_vez():
    with pytest.raises(ValidationError):
        main.PotreroCambios(id_cultivo=1, id_lote=2)


@pytest.mark.parametrize("id_parcela", [None, 99])
def test_un_potrero_ajeno_responde_como_uno_que_no_existe(id_parcela):
    with pytest.raises(HTTPException) as e:
        asyncio.run(main.quitar_potrero(5, Sesion(id_parcela), USUARIO))
    assert (e.value.status_code, e.value.detail) == (404, "Potrero no existe")


def test_no_se_asigna_un_cultivo_de_otro_predio():
    sesion = Sesion(3, None, None)     # predio del potrero, candado, cultivo que no aparece
    with pytest.raises(HTTPException) as e:
        asyncio.run(main.editar_potrero(5, main.PotreroCambios(id_cultivo=8), sesion, USUARIO))
    assert e.value.status_code == 404 and not sesion.confirmado


def test_mover_un_lote_lo_saca_del_potrero_anterior_y_del_cultivo():
    sesion = Sesion(3, None, 1)
    asyncio.run(main.editar_potrero(5, main.PotreroCambios(id_lote=8), sesion, USUARIO))
    libera, cambia = sesion.sentencias[3:5]
    assert "SET id_lote = NULL" in libera[0] and libera[1] == {"id": 8}
    assert cambia[1] == {"id_cultivo": None, "id_lote": 8, "id": 5} and sesion.confirmado


def test_cambiar_el_nombre_no_toca_lo_que_hay():
    sesion = Sesion(3)
    asyncio.run(main.editar_potrero(5, main.PotreroCambios(nombre="  El bajo "), sesion, USUARIO))
    assert sesion.sentencias[-1][1] == {"nombre": "El bajo", "id": 5}


@pytest.mark.parametrize("fila, mensaje", [
    ({"valido": False}, "se cruza"),
    ({"valido": True, "dibujado": 100.0, "dentro": 40.0, "final": 40.0}, "fuera de tu predio"),
    ({"valido": True, "dibujado": 100.0, "dentro": None, "final": None}, "fuera de tu predio"),
    ({"valido": True, "dibujado": 1000.0, "dentro": 1000.0, "final": 300.0}, "otro potrero"),
    ({"valido": True, "dibujado": 150.0, "dentro": 150.0, "final": 150.0}, "muy chico"),
])
def test_rechaza_un_dibujo_que_no_sirve_y_dice_por_que(fila, mensaje):
    with pytest.raises(potreros.DibujoInvalido, match=mensaje):
        asyncio.run(potreros.recortar(Sesion(fila), 3, "{}"))


def test_un_traslado_se_guarda_con_la_fecha_que_dice_el_agricultor():
    sesion, ayer = Sesion(3, None, 2, 1), main.hoy_local() - timedelta(days=1)
    asyncio.run(main.editar_potrero(5, main.PotreroCambios(id_lote=8, fecha=ayer), sesion, USUARIO))
    abre = sesion.sentencias[-1]
    assert "INSERT INTO potrero_estadia" in abre[0] and abre[1] == {"p": 3, "f": ayer} and sesion.confirmado


def test_los_mismos_animales_con_otra_fecha_corrigen_la_entrada():
    sesion, ayer = Sesion(3, None, 8, 1), main.hoy_local() - timedelta(days=1)
    asyncio.run(main.editar_potrero(5, main.PotreroCambios(id_lote=8, fecha=ayer), sesion, USUARIO))
    assert "SET desde = :f" in sesion.sentencias[-1][0] and sesion.sentencias[-1][1] == {"q": 5, "f": ayer}


@pytest.mark.parametrize("dias", [-1, main.TRASLADO_DIAS_ATRAS_MAX + 1])
def test_la_fecha_del_traslado_no_es_futura_ni_de_hace_anos(dias):
    sesion = Sesion(3)
    with pytest.raises(HTTPException) as e:
        asyncio.run(main.editar_potrero(5, main.PotreroCambios(id_lote=8, fecha=main.hoy_local() - timedelta(days=dias)), sesion, USUARIO))
    assert e.value.status_code == 422 and not sesion.confirmado


@pytest.mark.parametrize("respuestas, mensaje", [
    ([date(2026, 12, 15)], "entraron ahí el 15-12-2026"),
    ([None, None, None, date(2026, 12, 15)], "traslado guardado el 15-12-2026"),
])
def test_una_fecha_que_contradice_lo_guardado_se_rechaza(respuestas, mensaje):
    with pytest.raises(potreros.TrasladoInvalido, match=mensaje):
        asyncio.run(potreros.registrar_traslados(Sesion(*respuestas), 3, date(2026, 12, 10)))
