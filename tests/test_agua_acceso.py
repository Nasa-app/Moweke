"""Agua y pastoreo del predio: un predio o un cultivo ajeno responde lo mismo que uno que no existe, y lo que no tiene
sentido se rechaza antes de tocar la base."""
import pytest
from fastapi import BackgroundTasks, HTTPException

import main
from test_ganado_api import PARCELA, USUARIO, Resultado, SesionFalsa, correr

AJENO = {"id": 3, "id_usuario": 99}
CULTIVO = {"id": 7, "id_parcela": 3, "especie": "papa", "variedad_local": None, "fecha_siembra": None}

ENDPOINTS = {
    "agua-config": lambda s: main.leer_config_agua(3, s, USUARIO),
    "sistema-hidrico": lambda s: main.sistema_hidrico_predio(3, s, USUARIO),
    "agua-somera": lambda s: main.agua_somera_predio(3, BackgroundTasks(), s, USUARIO),
    "desague": lambda s: main.canal_desague(3, pendiente_pct=None, largo_m=None, superficie_ha=None, punto_bajo_lon=None,
                                            punto_bajo_lat=None, session=s, usuario=USUARIO),
    "pastoreo": lambda s: main.pastoreo(3, main.RebanoPastoreo(vaca=2), s, USUARIO),
}

TEMPORADA = dict(eficiencia=0.75, superficie_m2=None, ua=0, aporte_l_s=0, acumula=True, caudal_canal_l_s=None,
                 largo_surco_m=None, distancia_surcos_m=None, caudal_surco_l_s=None, pendiente_pct=None, horas_dia=8,
                 dias_semana=6, estanque_largo_m=None, estanque_ancho_m=None, estanque_diametro_m=None,
                 estanque_profundidad_m=None, pozo_l_s=0, pozo_horas_dia=8)


def temporada(session, **extra):
    return main.agua_temporada(7, **{**TEMPORADA, **extra}, session=session, usuario=USUARIO)


def error(corrutina) -> HTTPException:
    with pytest.raises(HTTPException) as e:
        correr(corrutina)
    return e.value


@pytest.mark.parametrize("nombre", list(ENDPOINTS))
def test_predio_ajeno_responde_lo_mismo_que_uno_que_no_existe(nombre):
    ajeno = error(ENDPOINTS[nombre](SesionFalsa([Resultado([AJENO])])))
    inexistente = error(ENDPOINTS[nombre](SesionFalsa([Resultado([])])))
    assert ajeno.status_code == inexistente.status_code == 404
    assert ajeno.detail == inexistente.detail


def test_cultivo_ajeno_responde_lo_mismo_que_uno_que_no_existe():
    ajeno = error(temporada(SesionFalsa([Resultado([CULTIVO]), Resultado([AJENO])])))
    inexistente = error(temporada(SesionFalsa([Resultado([])])))
    assert ajeno.status_code == inexistente.status_code == 404
    assert ajeno.detail == inexistente.detail == "Cultivo no existe"


def test_sin_estanque_hace_falta_el_caudal_y_no_se_toca_la_base():
    sesion = SesionFalsa([])
    e = error(temporada(sesion, acumula=False))
    assert e.status_code == 422 and sesion.sentencias == []


def test_cultivo_sin_fecha_de_siembra_responde_409(monkeypatch):
    async def autorizada(id_parcela, usuario, session):
        return {**PARCELA, "id": id_parcela}

    monkeypatch.setattr(main, "_parcela_autorizada", autorizada)
    assert error(temporada(SesionFalsa([Resultado([CULTIVO])]))).status_code == 409
