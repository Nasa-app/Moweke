"""Escena 3D del predio: grillas sinteticas de relieve y dosel, sin red."""
import math
from datetime import date, timedelta

import numpy as np
import pytest
from rasterio import Affine

import cliente_canopy as cc
import escena_3d as e3
import infra_vigilancia as iv

LON0, LAT0 = -73.80, -42.50
ANILLO = [[-73.802, -42.501], [-73.798, -42.501], [-73.798, -42.499], [-73.802, -42.499], [-73.802, -42.501]]


def relieve_rampa(pendiente_por_grado_lon=0.0, base=100.0):
    """DEM de 1 segundo de arco (como GLO-30) que sube hacia el este."""
    res = 1 / 3600
    lon_o, lat_n = LON0 - 0.02, LAT0 + 0.02
    n = int(0.04 / res)
    lons = lon_o + (np.arange(n) + 0.5) * res
    alt = np.tile(base + (lons - lon_o) * pendiente_por_grado_lon, (n, 1))
    return [{"altitud": alt, "transform": Affine(res, 0, lon_o, 0, -res, lat_n), "crs": "EPSG:4326"}]


def dosel(alto=0.0, hilera_lat=None):
    """Dosel de 3 m en Mercator; una hilera de arboles en la latitud dada."""
    c = 3.0 / math.cos(math.radians(LAT0))
    x0, y0 = cc.a_mercator(LON0 - 0.01, LAT0 + 0.01)
    n = int(2 * (x0 - cc.a_mercator(LON0 + 0.01, LAT0)[0]) / -c)
    h = np.zeros((n, n), "float32")
    t = Affine(c, 0, x0, 0, -c, y0)
    if hilera_lat is not None:
        _, y = cc.a_mercator(LON0, hilera_lat)
        fila = int((y - y0) / -c)
        h[fila:fila + 2, :] = alto
    return {"altura": h, "transform": t, "celda_m": 3.0, "lat": LAT0}


def test_local_y_lonlat_son_inversas():
    x, y = e3.a_local(-73.79, -42.49, LON0, LAT0)
    assert x == pytest.approx(0.01 * 111_320 * math.cos(math.radians(LAT0))) and y == pytest.approx(0.01 * 110_540)
    lon, lat = e3.a_lonlat(x, y, LON0, LAT0)
    assert lon == pytest.approx(-73.79) and lat == pytest.approx(-42.49)


def test_relieve_en_metros_locales_desde_el_sur_y_sube_al_este():
    e = e3.armar(anillo=ANILLO, relieve=relieve_rampa(10_000.0), dosel=None, viento_por_mes=None)
    r = e["disponible"] and e["relieve"]
    a = np.array(r["alturas"]).reshape(r["ny"], r["nx"])
    assert r["paso_m"] >= e3.PASO_RELIEVE_MIN_M and r["nx"] <= e3.CELDAS_RELIEVE_MAX + 1
    assert a.min() == pytest.approx(0, abs=1) and (np.diff(a, axis=1) > 0).all() and np.allclose(np.diff(a, axis=0), 0, atol=1e-6)
    # 10.000 m por grado de longitud: el desnivel de la caja es su ancho en grados por 10.000.
    lon_min, _, lon_max, _, _, _ = e3.caja_lonlat(ANILLO)
    assert a.max() - a.min() == pytest.approx((lon_max - lon_min) * 10_000, rel=0.05)
    assert r["base_msnm"] == pytest.approx(100 + (lon_min - (LON0 - 0.02)) * 10_000, abs=1.5)
    # El perimetro queda centrado en el origen y la caja tiene 200 m de margen.
    xs = [p[0] for p in e["perimetro"]]
    assert min(xs) == pytest.approx(-max(xs), abs=0.5) and r["x0"] == pytest.approx(min(xs) - e3.MARGEN_M, abs=1)
    assert e["arboles"] is None and e["viento_mensual"] is None


def test_sin_relieve_no_hay_escena():
    assert e3.armar(anillo=ANILLO, relieve=[], dosel=None, viento_por_mes=None) == {"disponible": False, "motivo": "sin_relieve"}


def test_arboles_en_la_grilla_y_el_suelo_sin_la_copa():
    hilera = LAT0 + 0.0005
    e = e3.armar(anillo=ANILLO, relieve=relieve_rampa(0.0), dosel=dosel(12.0, hilera), viento_por_mes=None)
    a = e["arboles"]
    h = np.array(a["alturas"]).reshape(a["ny"], a["nx"])
    filas = np.unique(np.nonzero(h)[0])
    _, y = e3.a_local(LON0, hilera, *e3.caja_lonlat(ANILLO)[4:])
    assert a["celda_m"] >= e3.CELDA_DOSEL_MIN_M and h.max() == 12 and len(filas) <= 2
    # Fila 0 es el sur: la hilera queda a la altura de su latitud.
    assert a["y0"] + (filas.mean() + 0.5) * a["celda_m"] == pytest.approx(float(y), abs=a["celda_m"])
    # GLO-30 trae las copas: bajo la hilera se resta la altura media del dosel en 30 m y el suelo baja.
    r = e["relieve"]
    alt = np.array(r["alturas"]).reshape(r["ny"], r["nx"])
    fila_r = int(round((float(y) - r["y0"]) / r["paso_m"]))
    assert alt[fila_r].mean() < alt[0].mean() - 1


def test_dosel_bajo_3_m_no_cuenta_como_arbol():
    e = e3.armar(anillo=ANILLO, relieve=relieve_rampa(), dosel=dosel(2.0, LAT0), viento_por_mes=None)
    assert max(e["arboles"]["alturas"]) == 0


def test_viento_de_cada_mes():
    inicio = date(2023, 1, 1)
    fechas = [inicio + timedelta(days=d) for d in range(3 * 365)]
    dirs = [315.0 if f.month in (6, 7, 8) else 200.0 for f in fechas]
    vels = [6.0 if f.month in (6, 7, 8) else 3.0 for f in fechas]
    dirs = [np.nan if f.month == 2 else d for f, d in zip(fechas, dirs)]
    m = e3.viento_mensual(fechas, dirs, vels)
    assert len(m) == 12 and m[1] is None
    assert m[6]["sector"] == "NO" and m[6]["desde_grados"] == 315 and m[6]["velocidad_media_ms"] == 6.0 and m[6]["dias"] == 93
    assert m[0]["sector"] == "SSO" and m[0]["frecuencia_pct"] == 100


def test_viento_dominante_con_minimo_propio():
    assert iv.viento_dominante([10.0] * 20, [2.0] * 20) is None
    assert iv.viento_dominante([10.0] * 20, [2.0] * 20, dias_min=15)["sector"] == "N"
