"""Arboles del predio: motor puro sobre grillas sinteticas y cliente de Canopy Height sin red."""
import math

import numpy as np
import pytest
from rasterio import Affine

import cliente_canopy as cc
import infra_arboles as ia

N = 200
C = 3.0
LAT, LON = -42.5, -73.8
X0, Y0 = cc.a_mercator(LON - 0.004, LAT + 0.004)
T = Affine(C / math.cos(math.radians(LAT)), 0, X0, 0, -C / math.cos(math.radians(LAT)), Y0)


def predio_centro(lado=100):
    m = np.zeros((N, N), bool)
    a = (N - lado) // 2
    m[a:a + lado, a:a + lado] = True
    return m


def viento(desde):
    return {"desde_grados": desde, "sector": "X", "frecuencia_pct": 20, "velocidad_media_ms": 3.0, "dias": 300, "fuente": "t"}


def correr(h, desde=0.0, predio=None, **kw):
    return ia.planificar(h=h, celda_m=C, predio=predio_centro() if predio is None else predio, transform=T, lat=LAT, lon=LON,
                         viento=None if desde is None else viento(desde), **kw)


def hilera(h, fila, c0, c1, alto=10.0, grosor=1):
    h = h.copy()
    h[fila:fila + grosor, c0:c1] = alto
    return h


def test_una_cortina_transversal_al_viento_con_su_zona_protegida():
    h = hilera(np.zeros((N, N)), 60, 80, 120)                       # 40 celdas = 120 m, este-oeste, 10 m de alto
    r = correr(h, desde=0.0)                                        # el viento viene del norte
    k = r["cortinas"][0]
    assert len(r["cortinas"]) == 1 and 110 <= k["largo_m"] <= 130 and k["altura_m"] == 10.0
    assert 80 <= k["azimut_eje"] <= 100 and k["transversal_al_viento"] is True and k["huecos"] == []
    assert k["proteccion_m"] == {"fuerte": 100, "maxima": 150} and k["continuidad_pct"] == 100
    assert r["proteccion"]["fuerte_pct"] > 0 and r["proteccion"]["maxima_pct"] > r["proteccion"]["fuerte_pct"]


def test_la_proteccion_cae_a_sotavento_y_no_a_barlovento():
    h = hilera(np.zeros((N, N)), 100, 60, 140)
    a = ia.abrigo(h, C, 0.0)                                        # viento del norte: abriga hacia el sur (filas mayores)
    assert a["fuerte"][100 + 20, 100] and a["fuerte"][100 + 33, 100] and not a["fuerte"][100 + 36, 100]
    assert a["maxima"][100 + 49, 100] and not a["maxima"][100 + 52, 100]
    assert not a["maxima"][100 - 5, 100]
    assert not a["fuerte"][100 + 20, 30]                            # fuera del largo de la cortina


def test_cortina_paralela_al_viento_no_es_transversal():
    h = hilera(np.zeros((N, N)), 60, 80, 120)
    assert correr(h, desde=90.0)["cortinas"][0]["transversal_al_viento"] is False


def test_hueco_en_la_cortina():
    h = hilera(np.zeros((N, N)), 60, 70, 130)
    h[60, 95:101] = 0.0                                             # 6 celdas = 18 m sin arboles
    k = correr(h)["cortinas"][0]
    assert len(k["huecos"]) == 1 and 15 <= k["huecos"][0]["largo_m"] <= 21 and k["continuidad_pct"] < 100
    assert len(k["huecos"][0]["punto"]) == 2


def test_un_bosquete_no_es_cortina():
    h = np.zeros((N, N))
    h[70:90, 70:90] = 12.0                                          # 60 x 60 m
    r = correr(h)
    assert r["cortinas"] == [] and len(r["bosquetes"]) == 1 and r["bosquetes"][0]["area_ha"] == pytest.approx(0.36, abs=0.05)


def test_cortinas_nuevas_perpendiculares_cada_diez_alturas():
    r = correr(np.zeros((N, N)), desde=0.0, altura_objetivo_m=10.0)
    n = r["cortinas_nuevas"]
    assert n["separacion_m"] == 100 and n["orientacion"].startswith("perpendicular")
    assert 3 <= len(n["hileras"]) <= 4 and all(x["largo_m"] >= 270 for x in n["hileras"])      # predio de 300 m
    assert r["proteccion"]["con_cortinas_nuevas"]["fuerte_pct"] > 90 > r["proteccion"]["fuerte_pct"] == 0


def test_no_se_agrega_cortina_donde_ya_hay_proteccion():
    h = hilera(np.zeros((N, N)), 52, 40, 160, alto=14.0)              # cortina larga en el borde norte del predio
    r = correr(h, desde=0.0, altura_objetivo_m=10.0)
    existente = r["proteccion"]["maxima_pct"]
    assert existente > 40 and len(r["cortinas_nuevas"]["hileras"]) <= 2


def test_sin_viento_no_se_inventan_cortinas_ni_proteccion():
    r = correr(hilera(np.zeros((N, N)), 60, 80, 120), desde=None)
    assert r["proteccion"] == {"disponible": False, "motivo": "sin_viento"} and r["cortinas_nuevas"]["hileras"] == []
    assert r["cortinas"][0]["transversal_al_viento"] is None and r["confianza"] == "baja"


def test_posicion_del_sol_en_chiloe_en_enero():
    s = ia.posicion_solar(LAT, LON, 1, 15, 14.0, -3.0)
    assert 65 <= s["elevacion"] <= 72 and (s["azimut"] >= 330 or s["azimut"] <= 30)         # casi mediodia solar, sol al norte
    amanecer = ia.posicion_solar(LAT, LON, 1, 15, 8.0, -3.0)
    assert amanecer["elevacion"] < 25 and 40 <= amanecer["azimut"] <= 110
    assert ia.posicion_solar(40.0, -3.7, 1, 15, 13.4, 1.0)["azimut"] == pytest.approx(180, abs=8)    # Madrid al mediodia solar: al sur


def test_sombra_a_las_14_y_vacas_cubiertas():
    h = np.zeros((N, N))
    h[90:92, 60:140] = 15.0                                         # dos hileras de 15 m
    s = ia.sombra(h, C, 0.0, 60.0)                                  # sol al norte, 60 grados: sombra de 8,7 m hacia el sur
    assert s[92, 100] and s[93, 100] and not s[96, 100] and not s[88, 100]
    r = correr(h, vacas=10)
    sg = r["sombra_ganado"]
    assert sg["disponible"] and sg["area_sombra_m2"] > 0 and sg["m2_por_vaca"] == [3.5, 5.0]
    assert sg["vacas_cubiertas"]["min"] <= sg["vacas_cubiertas"]["max"]
    assert sg["necesario_m2"] == {"min": 35, "max": 50}


def test_si_falta_sombra_sugiere_una_hilera():
    r = correr(np.zeros((N, N)), vacas=100, altura_objetivo_m=12.0)
    sg = r["sombra_ganado"]
    assert sg["cubre"] is False and sg["deficit_m2"]["max"] == 500 and sg["hilera_sugerida"]["largo_m"] > 0
    assert sg["hilera_sugerida"]["largo_m"] * sg["hilera_sugerida"]["ancho_sombra_m"] == pytest.approx(500, rel=0.05)
    h = np.zeros((N, N))
    h[90:92, 60:140] = 15.0
    suficiente = correr(h, vacas=5)["sombra_ganado"]
    assert suficiente["cubre"] is True and "hilera_sugerida" not in suficiente


def test_la_sombra_dentro_del_bosque_no_cuenta_para_el_ganado():
    bosque = correr(np.full((N, N), 15.0), vacas=5)["sombra_ganado"]
    assert bosque["area_sombra_m2"] == 0 and bosque["area_sombra_predio_m2"] > 0
    assert bosque["cubre"] is False and bosque["vacas_cubiertas"] == {"min": 0, "max": 0}


def test_la_sombra_lejos_de_los_animales_no_cuenta():
    h = np.zeros((N, N))
    h[90:92, 60:140] = 15.0                                         # sombra al sur de la hilera, hacia la fila 92
    cerca = correr(h, vacas=5, punto_animales=(94, 100))["sombra_ganado"]
    muy_lejos = correr(h, vacas=5, punto_animales=(0, 100))["sombra_ganado"]          # 280 m de la hilera: fuera del radio de 250 m
    assert cerca["area_sombra_m2"] > 0 and muy_lejos["area_sombra_m2"] == 0
    assert muy_lejos["cubre"] is False and muy_lejos["criterio"]["radio_m"] == ia.SOMBRA_RADIO_M
    assert muy_lejos["area_sombra_predio_m2"] == cerca["area_sombra_predio_m2"]


def test_predio_muy_profundo_no_recomienda_alturas_irreales():
    profundo = np.zeros((N, N), bool)
    profundo[0:200, 60:140] = True                         # 600 m al norte
    a = correr(np.zeros((N, N)), desde=0.0, predio=profundo)["alturas_sugeridas"]
    assert a["minimas"]["para_abrigo_maximo_m"] > ia.ALTURA_REALISTA_M and a["una_hilera_alcanza"] is False
    assert a["recomendada_m"] <= ia.ALTURA_REALISTA_M and "muy profundo al viento" in a["nota"]
    assert any(not o["realista"] for o in a["opciones"]) and all(o["realista"] for o in a["opciones"] if o["altura_m"] <= ia.ALTURA_REALISTA_M)


def test_las_especies_quedan_pendientes_de_la_tabla_de_infor():
    e = correr(np.zeros((N, N)))["especies"]
    assert e["disponible"] is False and e["motivo"] == "falta_tabla_infor"


def test_predio_muy_chico():
    m = np.zeros((N, N), bool)
    m[:3, :3] = True
    assert correr(np.zeros((N, N)), predio=m) == {"disponible": False, "motivo": "predio_muy_chico"}


def test_quadkey_y_mercator():
    assert cc.quadkey(-42.48, -73.78) == "212010131"
    x, y = cc.a_mercator(-73.78, -42.48)
    lon, lat = cc.de_mercator(x, y)
    assert lon == pytest.approx(-73.78) and lat == pytest.approx(-42.48)


def test_cliente_sin_cuadro_devuelve_none(monkeypatch):
    def abre(url):
        raise cc.RasterioIOError("no existe")

    monkeypatch.setattr(cc.rasterio, "open", abre)
    assert cc.leer_alturas(-73.8, -42.5, -73.79, -42.49) is None


def test_sugiere_la_altura_si_no_se_indica_ninguna():
    r = correr(np.zeros((N, N)), desde=0.0)
    a = r["alturas_sugeridas"]
    assert a["profundidad_al_viento_m"] == pytest.approx(300, abs=6)
    assert a["minimas"]["para_abrigo_maximo_m"] == pytest.approx(20, abs=0.5) and a["minimas"]["para_abrigo_fuerte_m"] == pytest.approx(30, abs=0.8)
    assert a["recomendada_m"] == 10.0 and a["alcanza"] and "no la que se logra" in a["nota"] and a["una_hilera_alcanza"] is False
    assert r["altura_objetivo"] == {"metros": 10.0, "origen": "sugerida"} and r["cortinas_nuevas"]["altura_objetivo_m"] == 10.0
    alturas = [o["altura_m"] for o in a["opciones"]]
    assert alturas == sorted(alturas) and min(alturas) >= ia.ALTURA_ARBOL_MIN_M and max(alturas) <= ia.ALTURA_MAX_M
    por = {o["altura_m"]: o for o in a["opciones"]}
    assert por[6.0]["hileras"] > por[10.0]["hileras"] > por[15.0]["hileras"] >= por[30.0]["hileras"] == 1
    assert por[10.0]["sombra_largo_m"] > por[6.0]["sombra_largo_m"] > 0


def test_la_altura_indicada_manda_y_se_sigue_mostrando_la_sugerida():
    r = correr(np.zeros((N, N)), desde=0.0, altura_objetivo_m=6.0)
    assert r["altura_objetivo"] == {"metros": 6.0, "origen": "indicada"} and r["cortinas_nuevas"]["altura_objetivo_m"] == 6.0
    assert r["alturas_sugeridas"]["recomendada_m"] == 10.0


def test_sin_viento_no_hay_altura_sugerida_y_se_usa_la_de_siempre():
    r = correr(np.zeros((N, N)), desde=None)
    assert "alturas_sugeridas" not in r and r["altura_objetivo"] == {"metros": ia.ALTURA_OBJETIVO_M, "origen": "por_defecto"}


def test_predio_angosto_en_la_direccion_del_viento_pide_hileras_bajas_y_una_sola():
    angosto = np.zeros((N, N), bool)
    angosto[90:100, 20:180] = True                          # 30 m de fondo hacia el norte, 480 m de ancho
    a = correr(np.zeros((N, N)), desde=0.0, predio=angosto)["alturas_sugeridas"]
    assert a["profundidad_al_viento_m"] == pytest.approx(30, abs=4) and a["minimas"]["para_abrigo_maximo_m"] == pytest.approx(2, abs=0.5)
    assert a["recomendada_m"] == ia.ALTURA_ARBOL_MIN_M and a["opciones"][0]["altura_m"] == ia.ALTURA_ARBOL_MIN_M
    assert a["opciones"][0]["hileras"] == 1 and a["opciones"][0]["abrigo_maximo_pct"] >= 70
