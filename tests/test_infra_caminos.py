"""Planificar infraestructura, caminos: motor puro sobre grillas sinteticas."""
import numpy as np
import pandas as pd
import pytest
from rasterio.transform import from_origin, xy

import infra_caminos as ic

N = 40
RES = 0.00027                                   # ~30 m
LAT0, LON0 = -42.5, -73.8
T = from_origin(LON0, LAT0, RES, RES)
DENTRO = np.ones((N, N), bool)
DY = RES * 110_540


def punto(nombre, tipo, fila, col):
    lon, lat = xy(T, fila, col)
    return {"nombre": nombre, "tipo": tipo, "lon": float(lon), "lat": float(lat)}


def plano(pct_hacia_sur=0.0):
    """Cota que baja hacia el sur (filas crecientes) con la pendiente dada."""
    return 100.0 - np.repeat(np.arange(N)[:, None], N, 1) * DY * pct_hacia_sur / 100


def correr(z=None, puntos=None, **extra):
    z = plano() if z is None else z
    puntos = puntos or [punto("acceso", "acceso", 2, 2), punto("casa", "casa", 2, 35)]
    return ic.planificar(z=z, dentro=DENTRO, transform=T, lat=LAT0, hectareas=100.0, puntos=puntos, **extra)


def test_terreno_llano_une_los_puntos_sin_obras():
    r = correr()
    assert r["disponible"] and len(r["rutas"]) == 1
    ruta = r["rutas"][0]
    assert ruta["desde"] == "acceso" and ruta["hasta"] == "casa"
    assert 0.8 * 33 * 22 < ruta["longitud_m"] < 1.3 * 33 * 22 * 1.2
    assert ruta["obras"]["alcantarillas"] == [] and ruta["obras"]["zigzag_m"] == 0 and ruta["confianza"] == "media"
    assert ruta["geometria"]["type"] == "LineString" and len(ruta["geometria"]["coordinates"]) > 5


def test_ladera_fuerte_se_hace_en_zigzag_y_avisa():
    pts = [punto("acceso", "acceso", 2, 5), punto("casa", "casa", 36, 5)]
    r = correr(z=plano(20.0), puntos=pts)["rutas"][0]
    assert r["obras"]["zigzag_m"] > 0 and r["longitud_con_zigzag_m"] > r["longitud_m"]
    assert any(t["tipo"] == "zigzag" for t in r["tramos"])


def test_pendiente_suave_no_pide_zigzag_y_pide_cuneta():
    pts = [punto("acceso", "acceso", 2, 5), punto("casa", "casa", 36, 5)]
    r = correr(z=plano(5.0), puntos=pts)["rutas"][0]
    assert r["obras"]["zigzag_m"] == 0 and r["obras"]["cuneta_m"] > 0 and r["desnivel_m"] > 30


def test_evita_la_zona_anegable_si_hay_paso():
    hand = np.full((N, N), 10.0)
    hand[:, 15:20] = 0.5
    hand[30:34, 15:20] = 10.0                   # unico paso seco
    pts = [punto("acceso", "acceso", 10, 3), punto("casa", "casa", 10, 36)]
    r = correr(puntos=pts, hand=hand)["rutas"][0]
    assert "anegable" not in r["cruza"]
    filas = [xy(T, 0, 0)[1] - c[1] for c in r["geometria"]["coordinates"]]
    assert max(filas) / (RES) > 28              # bajo hasta el paso de la fila 30


def test_cruza_lo_inevitable_y_lo_declara():
    hand = np.full((N, N), 10.0)
    hand[:, 15:20] = 0.5                        # franja sin paso
    r = correr(hand=hand)["rutas"][0]
    assert r["cruza"]["anegable"] > 0
    assert "cruce_de_zona_baja_anegable_alternativa_o_terraplen" in r["verificar_en_terreno"]


def test_arbolado_barrido_cita_la_ley_20283():
    clase = np.full((N, N), 30, np.uint8)
    clase[:, 15:20] = 10
    r = correr(clase=clase)
    assert r["rutas"][0]["cruza"]["arbolado"] > 0 and r["bosque"]["cruza_arbolado_m"] > 0
    assert r["bosque"]["cita"]["norma_id"] == "cl/bcn/274894" and "plan de manejo" in r["bosque"]["cita"]["extracto"]
    assert "si_el_arbolado_es_bosque_nativo_plan_de_manejo_aprobado_antes_de_cortar" in r["rutas"][0]["verificar_en_terreno"]


def test_evita_cultivo_y_poligono_del_productor():
    clase = np.full((N, N), 30, np.uint8)
    clase[0:20, 15:20] = 40
    evitar = np.zeros((N, N), bool)
    evitar[22:40, 15:20] = True
    r = correr(clase=clase, evitar=evitar, puntos=[punto("acceso", "acceso", 20, 3), punto("casa", "casa", 20, 36)])
    assert "cultivo" not in r["rutas"][0]["cruza"] and "evitar" not in r["rutas"][0]["cruza"]


def test_alcantarilla_donde_cruza_un_cauce():
    lon_c = xy(T, 0, 18)[0]
    lat_a, lat_b = xy(T, 0, 0)[1], xy(T, N - 1, 0)[1]
    cauce = [{"desde": [lon_c, lat_a], "hasta": [lon_c, lat_b], "celdas": 120}]
    r = correr(lineas=cauce)
    assert r["alcantarillas"] == 1 and r["rutas"][0]["obras"]["alcantarillas"][0]["celdas_aguas_arriba"] == 120
    assert "cruces_de_agua_diametro_de_alcantarilla_con_el_caudal_real" in r["rutas"][0]["verificar_en_terreno"]


def test_ripio_por_arcilla():
    con = correr(arcilla_pct=35.0)
    sin = correr(arcilla_pct=20.0)
    assert con["rutas"][0]["obras"]["ripio_m"] == con["rutas"][0]["longitud_m"]
    assert con["ripio_m3"] == pytest.approx(con["rutas"][0]["obras"]["ripio_m"] * 3.5 * 0.15, abs=1)
    assert sin["ripio_m3"] == 0


def test_ladera_de_sombra_segun_hemisferio():
    pts = [punto("acceso", "acceso", 5, 3), punto("casa", "casa", 5, 36)]
    sur = correr(z=plano(15.0), puntos=pts)["rutas"][0]["obras"]["ladera_sombra_m"]       # cae hacia el sur: sombra en lat < 0
    norte = correr(z=plano(-15.0), puntos=pts)["rutas"][0]["obras"]["ladera_sombra_m"]
    assert sur > 0 and norte == 0


def test_red_con_varios_puntos_es_un_arbol():
    pts = [punto("acceso", "acceso", 2, 2), punto("casa", "casa", 2, 20), punto("corrales", "corrales", 20, 20),
           punto("estanque", "estanque", 36, 36), punto("p1", "potrero", 30, 5)]
    r = correr(puntos=pts)
    assert len(r["rutas"]) == 4 and {x["hasta"] for x in r["rutas"]} == {"casa", "corrales", "estanque", "p1"}


def test_predio_muy_chico_y_punto_fuera():
    chico = np.zeros((N, N), bool)
    chico[:3, :3] = True
    r = ic.planificar(z=plano(), dentro=chico, transform=T, lat=LAT0, hectareas=1.0,
                      puntos=[punto("acceso", "acceso", 1, 1), punto("casa", "casa", 2, 2)])
    assert r["motivo"] == "predio_muy_chico"
    fuera = [punto("acceso", "acceso", 2, 2), {"nombre": "casa", "tipo": "casa", "lon": LON0 + 1, "lat": LAT0}]
    assert correr(puntos=fuera)["motivo"] == "punto_fuera_del_predio"


def test_confianza_baja_en_predio_chico():
    r = ic.planificar(z=plano(), dentro=DENTRO, transform=T, lat=LAT0, hectareas=1.5,
                      puntos=[punto("acceso", "acceso", 2, 2), punto("casa", "casa", 2, 35)])
    assert r["rutas"][0]["confianza"] == "baja"


def test_meses_sin_paso():
    lluvia = [40, 40, 60, 100, 200, 300, 280, 200, 120, 80, 50, 40]
    m = ic.meses_sin_paso(lluvia, 35.0)
    assert m["sin_paso_sin_ripio"] == [5, 6, 7, 8]
    assert ic.meses_sin_paso(lluvia, 20.0)["sin_paso_sin_ripio"] == [] and ic.meses_sin_paso(None, 35)["disponible"] is False


def test_lluvia_mensual_mediana():
    h = {a: pd.DataFrame({"lluvia": 1.0}, index=pd.date_range(f"{a}-01-01", f"{a}-12-31")) for a in range(2010, 2016)}
    m = ic.lluvia_mensual_mediana(h)
    assert m[0] == 31.0 and m[1] == 28.0 and len(m) == 12
    assert ic.lluvia_mensual_mediana(dict(list(h.items())[:3])) is None


def test_remuestrear_lleva_otra_grilla_a_la_del_dem():
    # una fuente de 2 x 2 celdas que cubre todo el DEM: cada mitad toma su valor
    ancho = N * RES
    fuente = {"clase": np.array([[10, 20], [30, 40]], np.uint8), "transform": from_origin(LON0, LAT0, ancho / 2, ancho / 2)}
    g = ic.remuestrear([fuente], "clase", T, (N, N), vacio=0)
    assert g[2, 2] == 10 and g[2, 35] == 20 and g[35, 2] == 30 and g[35, 35] == 40
    assert (ic.remuestrear([], "clase", T, (N, N), vacio=0) == 0).all()
