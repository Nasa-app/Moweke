"""Vigilancia del entorno: motor puro sobre grillas sinteticas (sin red)."""
import numpy as np
import pytest
from rasterio.transform import from_origin

import infra_vigilancia as iv

N = 120
RES = 0.0000926                                  # ~10 m
LAT = -42.5
T = from_origin(-73.8, LAT, RES / np.cos(np.radians(42.5)), RES)          # pixel de ~10 x 10 m
DX, DY = iv._metros(T, LAT)
VENT = {"antes": ["2026-09-16", "2026-11-15"], "despues": ["2026-11-16", "2026-12-15"]}


def predio_centro(lado=20):
    m = np.zeros((N, N), bool)
    c = N // 2
    m[c - lado // 2:c + lado // 2, c - lado // 2:c + lado // 2] = True
    return m


def escenario(**cambios):
    """Dos ventanas sin cambio: pasto sano, radar de tierra firme, pasadas de sobra."""
    g = {"ndvi_antes": np.full((N, N), 0.7), "ndvi_despues": np.full((N, N), 0.7),
         "n_antes": np.full((N, N), 5.0), "n_despues": np.full((N, N), 5.0),
         "vv_antes": np.full((N, N), -9.0), "vv_despues": np.full((N, N), -9.0),
         "vh_antes": np.full((N, N), -15.0), "vh_despues": np.full((N, N), -15.0),
         "n_radar_antes": np.full((N, N), 8.0), "n_radar_despues": np.full((N, N), 8.0),
         "clase": np.full((N, N), 30, np.uint8), "hand": np.full((N, N), 20.0)}
    g.update(cambios)
    return g


def correr(g, predio=None, cuenca=None, viento=None):
    predio = predio_centro() if predio is None else predio
    z = iv.zonas(predio, DX, DY, T, cuenca, viento)
    return iv.detectar(transform=T, lat=LAT, predio=predio, zona=z, ventanas=VENT, **g), z


def mancha(g, claves, valor, f0, f1, c0, c1):
    for k in claves:
        g[k] = g[k].copy()
        g[k][f0:f1, c0:c1] = valor
    return g


def test_sin_cambios_no_hay_avisos_y_cobertura_completa():
    r, _ = correr(escenario())
    assert r["avisos"] == [] and r["cobertura"] == {"optico": 1.0, "radar": 1.0}
    assert r["sin_cobertura_suficiente"] == []


def test_tala_de_un_bosque_en_el_anillo():
    g = escenario(clase=np.full((N, N), 10, np.uint8), ndvi_antes=np.full((N, N), 0.85))
    mancha(g, ["ndvi_despues"], 0.15, 40, 50, 80, 90)            # 10 x 10 px = 1 ha, a ~100 m del predio
    r, _ = correr(g)
    a = [x for x in r["avisos"] if x["tipo"] == "tala"]
    assert len(a) == 1 and a[0]["zona"] == "anillo_500m" and 0.9 <= a[0]["ha"] <= 1.3 and a[0]["confianza"] == "media"
    assert "Ley 20283" not in a[0]["texto"] and "ley_20283" in " ".join(a[0]["verificar_en_terreno"])
    assert "0,85" in a[0]["texto"] and "0,15" in a[0]["texto"] and a[0]["indicadores"]["ndvi_despues"] == 0.15


def test_bajo_media_hectarea_no_avisa():
    g = escenario(clase=np.full((N, N), 10, np.uint8))
    mancha(g, ["ndvi_despues"], 0.1, 40, 46, 80, 86)              # 6 x 6 px = 0,36 ha
    assert correr(g)[0]["avisos"] == []


def test_la_caida_de_ndvi_sin_arbolado_es_movimiento_de_tierra_y_el_cultivo_no_avisa():
    g = escenario()
    mancha(g, ["ndvi_despues"], 0.1, 40, 52, 80, 92)
    r, _ = correr(g)
    assert [a["tipo"] for a in r["avisos"]] == ["movimiento_tierra"] and r["avisos"][0]["confianza"] == "baja"
    g = escenario(clase=np.full((N, N), 40, np.uint8))             # cultivo: arar y cosechar es normal
    mancha(g, ["ndvi_despues"], 0.1, 40, 52, 80, 92)
    assert correr(g)[0]["avisos"] == []


def test_agua_nueva_arriba_es_tranque_y_en_zona_baja_es_anegamiento():
    g = escenario()
    for k, v in (("vv_despues", -22.0), ("vh_despues", -29.0), ("ndvi_despues", 0.05)):
        mancha(g, [k], v, 40, 52, 80, 92)
    assert [a["tipo"] for a in correr(g)[0]["avisos"]] == ["tranque"]
    g["hand"] = np.full((N, N), 0.5)
    r, _ = correr(g)
    assert [a["tipo"] for a in r["avisos"]] == ["anegamiento"] and r["avisos"][0]["confianza"] == "media"
    assert "dB" in r["avisos"][0]["texto"]


def test_agua_que_ya_estaba_no_es_aviso():
    g = escenario(vv_antes=np.full((N, N), -22.0), vh_antes=np.full((N, N), -29.0))
    for k, v in (("vv_despues", -22.0), ("vh_despues", -29.0)):
        mancha(g, [k], v, 40, 52, 80, 92)
    assert correr(g)[0]["avisos"] == []
    g = escenario(clase=np.full((N, N), 80, np.uint8))
    for k, v in (("vv_despues", -22.0), ("vh_despues", -29.0)):
        mancha(g, [k], v, 40, 52, 80, 92)
    assert correr(g)[0]["avisos"] == []


def test_lo_que_pasa_dentro_del_predio_o_fuera_de_las_zonas_no_cuenta():
    g = escenario(clase=np.full((N, N), 10, np.uint8))
    mancha(g, ["ndvi_despues"], 0.1, 55, 65, 55, 65)              # dentro del predio
    mancha(g, ["ndvi_despues"], 0.1, 5, 17, 5, 17)                # a 500+ m y sin cuenca
    assert correr(g)[0]["avisos"] == []


def test_nubes_no_son_ausencia_de_cambios():
    g = escenario(n_despues=np.zeros((N, N)))
    r, _ = correr(g)
    assert r["sin_cobertura_suficiente"] == ["optico"] and r["cobertura"]["optico"] == 0.0 and r["sensores_usados"] == ["radar"]
    g = escenario(clase=np.full((N, N), 10, np.uint8), n_despues=np.zeros((N, N)))
    mancha(g, ["ndvi_despues"], 0.1, 40, 52, 80, 92)
    assert correr(g)[0]["avisos"] == []                            # nada que decir sin ver, y lo dice arriba


def test_cuenca_aguas_arriba_con_tope_de_area_y_distancia():
    # pixeles de 100 m: la grilla mide 12 km y la cuenca completa pasa de los 5 km2
    z = iv.zonas(predio_centro(), 100.0, 100.0, T, np.ones((N, N), bool), None)
    assert z["cuenca"]["truncada_por"] == "area" and z["cuenca"]["area_km2"] <= 5.0
    assert z["distancia_m"][z["cuenca_aguas_arriba"]].max() <= 3000
    franja = np.zeros((N, N), bool)                         # un hilo de 2 px que sube 5 km, de poca area
    franja[0:50, 59:61] = True
    z = iv.zonas(predio_centro(), 100.0, 100.0, T, franja, None)
    assert z["cuenca"]["truncada_por"] == "distancia" and z["cuenca"]["area_km2"] < 5.0
    chica = np.zeros((N, N), bool)
    chica[10:40, 10:40] = True
    assert iv.zonas(predio_centro(), DX, DY, T, chica, None)["cuenca"]["truncada_por"] is None


def test_la_cuenca_sigue_el_flujo_y_la_franja_mira_hacia_el_viento():
    zz = np.add.outer(np.arange(60.0)[::-1], np.zeros(60)) * 0.5 + 100         # baja hacia el sur (filas crecientes)
    zz = np.where(np.arange(60)[:, None] >= 0, zz, zz)
    predio = np.zeros((60, 60), bool)
    predio[40:50, 25:35] = True
    arriba = iv.aguas_arriba(zz, predio, 30.0, 30.0)
    assert arriba[10:35, 25:35].all() and not arriba[52:, :].any() and not arriba[:, :12].any()
    viento = iv.viento_dominante(np.full(200, 200.0), np.full(200, 3.0))        # sopla desde el SSO
    assert viento["sector"] == "SSO" and viento["desde_grados"] == 200
    z = iv.zonas(predio_centro(), DX, DY, T, None, viento)
    f = z["franja_viento"]
    assert f.any() and f[N // 2 + 15:, :].sum() > f[:N // 2 - 15, :].sum() and z["distancia_m"][f].max() <= 300


def test_viento_con_pocos_dias_no_se_inventa():
    assert iv.viento_dominante(np.full(50, 90.0), np.full(50, 2.0)) is None
    assert iv.viento_dominante(np.full(300, np.nan), np.full(300, np.nan)) is None


def test_depresiones_rellenadas():
    z = np.full((9, 9), 10.0)
    z[:, 8] = 5.0
    z[4, 4] = 1.0                                                              # hoyo cerrado
    lleno = iv.rellenar_depresiones(z, np.ones((9, 9), bool))
    assert lleno[4, 4] >= 10.0 and lleno[0, 8] == 5.0


def test_fuego_a_2_km():
    inc = {"revisado": ["2026-12-01", "2026-12-15"], "dias_con_focos": [
        {"fecha": "2026-12-14", "focos": 3, "distancia_min_km": 1.4, "frp_max_mw": 22.0},
        {"fecha": "2026-12-13", "focos": 1, "distancia_min_km": 6.0, "frp_max_mw": 5.0},
        {"fecha": "2026-11-01", "focos": 1, "distancia_min_km": 1.0, "frp_max_mw": 5.0}]}
    a = iv.aviso_fuego(inc, "2026-12-15")
    assert len(a) == 1 and a[0]["confianza"] == "media" and "1,4 km" in a[0]["texto"] and a[0]["zona"] == "fuego_2km"
    assert iv.aviso_fuego(None, "2026-12-15") == [] and iv.aviso_fuego({"revisado": None, "dias_con_focos": []}, "2026-12-15") == []


def test_componentes_8_vecinos_y_filtro_de_ruido():
    m = np.zeros((20, 20), bool)
    m[2:6, 2:6] = True
    m[10, 10] = True
    assert len(iv.componentes(m)) == 2
    assert len(iv.componentes(iv._mayoria(m))) == 1


def test_contorno_de_las_zonas_para_dibujarlas():
    from rasterio.features import geometry_mask
    viento = iv.viento_dominante(np.full(200, 200.0), np.full(200, 3.0))
    predio = predio_centro()
    z = iv.zonas(predio, DX, DY, T, None, viento)
    anillo = iv.contorno(z["anillo_500m"], T, LAT)
    assert anillo["type"] == "MultiPolygon" and len(anillo["coordinates"]) == 1
    assert len(anillo["coordinates"][0]) == 2                      # el predio queda como hueco
    # rasterizado de vuelta, cubre el anillo y deja libre el predio (salvo el borde de 30 m)
    dentro = ~geometry_mask([anillo], out_shape=predio.shape, transform=T)
    assert dentro[z["anillo_500m"]].mean() > 0.99 and dentro[predio].mean() < 0.4
    assert sum(len(r) for p in anillo["coordinates"] for r in p) < 200    # liviano: borde a 30 m
    franja = iv.contorno(z["franja_viento"], T, LAT)
    lats = [c[1] for p in franja["coordinates"] for c in p[0]]
    assert min(lats) < T.f - (N // 2 + 10) * RES                      # sopla desde el SSO: la franja queda al sur
    assert iv.contorno(np.zeros((N, N), bool), T, LAT) is None
    sueltos = np.zeros((N, N), bool)
    sueltos[5, 5] = True                                           # un pixel: menos de 0,5 ha
    assert iv.contorno(sueltos, T, LAT) is None


def test_cada_aviso_trae_el_contorno_del_cambio():
    g = escenario(clase=np.full((N, N), 10, np.uint8), ndvi_antes=np.full((N, N), 0.85))
    mancha(g, ["ndvi_despues"], 0.15, 40, 50, 80, 90)
    r, _ = correr(g)
    c = [x for x in r["avisos"] if x["tipo"] == "tala"][0]["contorno"]
    lons = [p[0] for p in c["coordinates"][0][0]]
    assert c["type"] == "MultiPolygon" and min(lons) >= T.c + 79 * T.a and max(lons) <= T.c + 91 * T.a
