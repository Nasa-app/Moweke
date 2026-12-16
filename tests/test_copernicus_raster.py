"""Rasters por pixel de Copernicus y viento de POWER: cuerpo de la peticion, 429 y respuesta, sin red."""
import numpy as np
import pytest
import rasterio
from rasterio.transform import from_origin

import cliente_copernicus as cc
import cliente_power as cp


def tiff(bandas):
    memoria = rasterio.MemoryFile()
    with memoria.open(driver="GTiff", count=len(bandas), height=4, width=5, dtype="float32", crs="EPSG:4326",
                      transform=from_origin(-73.8, -42.5, 0.0001, 0.0001)) as ds:
        for i, b in enumerate(bandas, 1):
            ds.write(np.full((4, 5), b, "float32"), i)
    return memoria.read()


class Respuesta:
    def __init__(self, codigo=200, contenido=b"", cabeceras=None):
        self.status_code, self.content, self.headers = codigo, contenido, cabeceras or {}

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(self.status_code)


@pytest.fixture(autouse=True)
def sin_esperas(monkeypatch):
    monkeypatch.setattr(cc, "_esperar_turno", lambda: None)
    monkeypatch.setitem(cc._bloqueo, "hasta", 0.0)


def test_ndvi_mediano_arma_la_peticion_y_lee_el_tiff(monkeypatch):
    enviado = {}

    def post(url, json, headers, timeout):
        enviado.update(url=url, cuerpo=json, cabecera=headers)
        return Respuesta(contenido=tiff([0.7, 6.0]))

    monkeypatch.setattr(cc.requests, "post", post)
    r = cc.raster_ndvi_mediano("tok", [-73.8, -42.5, -73.79, -42.49], "2026-10-01", "2026-11-30", 5, 4)
    assert r["bandas"].shape == (2, 4, 5) and float(r["bandas"][0, 0, 0]) == pytest.approx(0.7) and r["crs"].to_epsg() == 4326
    c = enviado["cuerpo"]
    assert enviado["url"] == cc.URL_PROCESS and enviado["cabecera"]["Authorization"] == "Bearer tok"
    assert c["input"]["data"][0]["type"] == "sentinel-2-l2a" and c["input"]["data"][0]["dataFilter"]["maxCloudCoverage"] == 70
    assert c["input"]["data"][0]["dataFilter"]["timeRange"]["from"] == "2026-10-01T00:00:00Z"
    assert c["output"]["width"] == 5 and "SCL" in c["evalscript"] and "ORBIT" in c["evalscript"]


def test_radar_mediano_pide_gamma0_ortorrectificado(monkeypatch):
    enviado = {}
    monkeypatch.setattr(cc.requests, "post", lambda url, json, headers, timeout: enviado.update(c=json) or Respuesta(contenido=tiff([-9, -15, 4])))
    r = cc.raster_radar_mediano("tok", [-73.8, -42.5, -73.79, -42.49], "2026-10-01", "2026-11-30", 5, 4)
    f = enviado["c"]["input"]["data"][0]
    assert f["type"] == "sentinel-1-grd" and f["dataFilter"]["processing"]["backCoeff"] == "GAMMA0_TERRAIN"
    assert f["dataFilter"]["acquisitionMode"] == "IW" and r["bandas"].shape[0] == 3 and "log10" in enviado["c"]["evalscript"]


def test_tamano_fuera_de_rango_ni_se_envia(monkeypatch):
    monkeypatch.setattr(cc.requests, "post", lambda *a, **k: pytest.fail("no debia enviar"))
    for ancho, alto in ((0, 10), (10, 0), (cc.PIXELES_MAX_LADO + 1, 10)):
        with pytest.raises(ValueError):
            cc.raster_ndvi_mediano("tok", [0, 0, 1, 1], "2026-10-01", "2026-11-30", ancho, alto)


def test_un_429_bloquea_las_consultas_siguientes(monkeypatch):
    monkeypatch.setattr(cc.requests, "post", lambda *a, **k: Respuesta(429, cabeceras={"Retry-After": "30"}))
    with pytest.raises(cc.LimiteCopernicus):
        cc.raster_ndvi_mediano("tok", [0, 0, 1, 1], "2026-10-01", "2026-11-30", 5, 4)
    monkeypatch.setattr(cc.requests, "post", lambda *a, **k: pytest.fail("bloqueado: no debia consultar"))
    with pytest.raises(cc.LimiteCopernicus):
        cc.raster_radar_mediano("tok", [0, 0, 1, 1], "2026-10-01", "2026-11-30", 5, 4)


def test_viento_de_power_convierte_los_dias_sin_dato_en_nan(monkeypatch):
    class R:
        def raise_for_status(self):
            pass

        def json(self):
            return {"properties": {"parameter": {"WD10M": {"20260101": 200.5, "20260102": -999.0}, "WS10M": {"20260101": 3.1, "20260102": 2.0}}}}

    visto = {}
    monkeypatch.setattr(cp.requests, "get", lambda url, params, timeout: visto.update(p=params) or R())
    df = cp.consultar_viento(-42.5, -73.8, "2026-01-01", "2026-01-02")
    assert visto["p"]["parameters"] == "WD10M,WS10M" and visto["p"]["start"] == "20260101"
    assert df["dir"].iloc[0] == 200.5 and np.isnan(df["dir"].iloc[1]) and df["vel"].iloc[1] == 2.0
