"""Agua subterranea: indicio termico, cruce con el mapa de agua somera, DGA y Landsat sin red."""
from datetime import date

import numpy as np
import pytest
from rasterio import Affine

import cliente_dga as dga
import cliente_landsat as ls
import services.agua_somera as somera
import services.infra_agua_subterranea as ias


def test_ventana_de_verano():
    assert ias.ventana_verano(date(2026, 12, 16)) == ("2026-01-01", "2026-03-31")
    assert ias.ventana_verano(date(2026, 3, 31)) == ("2025-01-01", "2025-03-31")
    assert ias.ventana_verano(date(2026, 4, 1)) == ("2026-01-01", "2026-03-31")
    assert ias.ventana_verano(date(2027, 1, 10)) == ("2026-01-01", "2026-03-31")


def _escena(valor, shape=(40, 40)):
    # utm 30 m: pixeles con origen en (0, 1200) y y decreciente
    return {"lst": np.full(shape, valor, "float32"), "transform": Affine(30, 0, 500000, 0, -30, 6000000), "crs": "EPSG:32719"}


def test_temperatura_por_celda_toma_el_3x3_y_descarta_celdas_con_pocos_pixeles():
    e = _escena(25.0)
    e["lst"][10:13, 10:13] = 20.0
    e["lst"][30:33, 30:33] = np.nan
    from rasterio.warp import transform as tr
    lon, lat = tr("EPSG:32719", "EPSG:4326", [500000 + 11.5 * 30], [6000000 - 11.5 * 30])
    lon2, lat2 = tr("EPSG:32719", "EPSG:4326", [500000 + 31.5 * 30], [6000000 - 31.5 * 30])
    lon3, lat3 = tr("EPSG:32719", "EPSG:4326", [500000 - 90000], [6000000])
    r = ias.temperatura_por_celda(e, {(0, 0): (lon[0], lat[0]), (1, 1): (lon2[0], lat2[0]), (2, 2): (lon3[0], lat3[0])})
    assert r[(0, 0)] == pytest.approx(20.0) and (1, 1) not in r and (2, 2) not in r


def _escenas_con(frio, n=10, base=28.0, dias=3):
    salida = []
    for d in range(dias):
        salida.append({(i, 0): base + d * 2 - (4 if i in frio else 0) + 0.1 * (i % 3) for i in range(n)})
    return salida


def test_anomalia_resta_la_mediana_de_cada_dia():
    a = ias.anomalia_termica(_escenas_con({1, 2}))
    assert a["celdas"][(1, 0)]["fria"] and a["celdas"][(2, 0)]["fria"] and not a["celdas"][(7, 0)]["fria"]
    assert a["celdas"][(1, 0)]["dif_c"] == pytest.approx(-4.1, abs=0.3)   # un dia fresco y uno caluroso pesan igual


def test_sin_contraste_o_pocas_celdas_no_inventa_nada():
    plano = [{(i, 0): 30.0 + 0.05 * i for i in range(10)}]
    assert ias.anomalia_termica(plano)["motivo"] == "sin_contraste"
    assert ias.anomalia_termica([{(i, 0): 30.0 for i in range(3)}])["motivo"] == "pocas_celdas"
    assert ias.anomalia_termica([])["motivo"] == "pocas_celdas"


def test_celdas_que_no_estan_en_todas_las_escenas_se_descartan():
    escenas = _escenas_con({1})
    del escenas[1][(5, 0)]
    a = ias.anomalia_termica(escenas)
    assert (5, 0) not in a["celdas"] and (1, 0) in a["celdas"]


def _celdas_somera(n=4, verdor=True):
    celdas = []
    for i in range(n):
        for j in range(n):
            celdas.append({"i": i, "j": j, "altitud_m": 100 + 5 * j, "hand_m": 1.0 + 4 * j, "ndvi_verano": (0.8 if (j == 0 and i < 2) else 0.4) if verdor else None})
    return celdas


def _somera(verdor=True, ha=10.0):
    return somera.evaluar(_celdas_somera(verdor=verdor), ha)


def _termico(frias):
    return {"celdas": {(i, j): {"dif_c": -3.0 if (i, j) in frias else 0.2, "z": -2.0 if (i, j) in frias else 0.1, "fria": (i, j) in frias}
                       for i in range(4) for j in range(4)}, "rango_c": 5.0}


POZO = {"nombre": "Pozo X", "tipo": "pozo", "vigente": True, "distancia_km": 4.2, "punto": [0, 0], "cuenca": "c", "altitud_m": None, "actualizada": None}
SECTOR_ABIERTO = {"acuifero": "A", "sector": "S", "estado": "Abierto", "restringido": False, "resolucion": None, "fecha_resolucion": None, "capa_actualizada": "2026-07-01"}


def test_cruza_termico_con_el_mapa_sin_cambiar_niveles():
    s = _somera()
    antes = {(c["i"], c["j"]): c["nivel"] for c in s["celdas"]}
    r = ias.evaluar(s, _termico({(0, 0), (1, 0), (3, 3)}), [{"fecha": "2026-02-19"}], [POZO], [SECTOR_ABIERTO], 10.0)
    assert r["disponible"] and {(c["i"], c["j"]): c["nivel"] for c in r["celdas"]} == antes
    t = r["termico"]
    assert t["disponible"] and t["celdas_frias"] == 3 and t["coinciden_con_primero"] >= 1
    assert r["pozos_dga"]["mas_cercano_km"] == 4.2 and r["confianza"] == "media"
    assert r["geologia"] == {"disponible": False, "motivo": "sernageomin_no_responde"}


def test_confianza_nunca_es_alta_y_baja_sin_verdor_o_sin_termico():
    assert ias.evaluar(_somera(), _termico(set()), [], [], [], 10.0)["confianza"] == "media"
    r = ias.evaluar(_somera(verdor=False), _termico(set()), [], [], [], 10.0)
    assert r["confianza"] == "baja" and "sin_verdor_verano" in r["avisos"]
    r = ias.evaluar(_somera(), None, [], [], [], 10.0)
    assert r["confianza"] == "baja" and "sin_termico" in r["avisos"] and r["termico"]["motivo"] == "sin_escena_despejada"


def test_sector_restringido_pasa_primero_en_la_lista_de_terreno():
    prohibido = {**SECTOR_ABIERTO, "estado": "Zona de Prohibicion", "restringido": True, "resolucion": 193}
    r = ias.evaluar(_somera(), _termico(set()), [], [], [prohibido], 10.0)
    assert r["sector_hidrogeologico"]["restringido"] and "sector hidrogeológico" in r["verificar_en_terreno"][0]
    r2 = ias.evaluar(_somera(), _termico(set()), [], [], [SECTOR_ABIERTO], 10.0)
    assert not r2["sector_hidrogeologico"]["restringido"] and "sector hidrogeológico" not in r2["verificar_en_terreno"][0]


def test_dga_que_no_responde_se_distingue_de_no_hay_pozos():
    caido = ias.evaluar(_somera(), _termico(set()), [], None, None, 10.0)
    vacio = ias.evaluar(_somera(), _termico(set()), [], [], [], 10.0)
    assert caido["pozos_dga"]["disponible"] is False and caido["sector_hidrogeologico"]["disponible"] is False
    assert vacio["pozos_dga"]["disponible"] is True and vacio["pozos_dga"]["pozos"] == []


def test_predio_chico_no_entrega_celdas():
    r = ias.evaluar(_somera(ha=1.0), _termico(set()), [], [], [], 1.0)
    assert r["disponible"] and not r["por_celda"] and r["celdas"] == [] and r["motivo"] == "predio_chico"


def test_sin_relieve_no_hay_plan():
    assert ias.evaluar({"disponible": False, "motivo": "sin_relieve"}, None, [], [], [], 10.0) == {"disponible": False, "motivo": "sin_relieve"}


# ---------------------------------------------------------------- DGA

class _Resp:
    def __init__(self, j):
        self._j = j

    def raise_for_status(self):
        pass

    def json(self):
        return self._j


def test_dga_filtra_por_radio_y_ordena(monkeypatch):
    filas = [{"NOM_ESTACION": "lejos", "LUGAR": "pozo", "VIGENCIA": "Vigentes", "LATITUD": -39.60, "LONGITUD": -73.2, "ALTITUD": 0},
             {"NOM_ESTACION": "cerca", "LUGAR": "noria", "VIGENCIA": "Suspendidas", "LATITUD": -39.82, "LONGITUD": -73.24, "ALTITUD": 20},
             {"NOM_ESTACION": "sin punto", "LUGAR": "pozo", "VIGENCIA": "Vigentes", "LATITUD": None, "LONGITUD": None}]
    pedidos = []

    def post(url, data, timeout):
        pedidos.append(data)
        return _Resp({"features": [{"attributes": f} for f in filas]})

    monkeypatch.setattr(dga.requests, "post", post)
    r = dga.pozos_de_control(-73.2452, -39.8196, 15)
    assert [p["nombre"] for p in r] == ["cerca"] and r[0]["vigente"] is False and r[0]["altitud_m"] == 20
    assert pedidos[0]["geometryType"] == "esriGeometryEnvelope" and "Control de Nivel" in pedidos[0]["where"]


def test_dga_error_del_servidor_levanta(monkeypatch):
    monkeypatch.setattr(dga.requests, "post", lambda *a, **k: _Resp({"error": {"message": "x" * 300}}))
    with pytest.raises(RuntimeError) as e:
        dga.pozos_de_control(-73, -40)
    assert len(str(e.value)) < 130


def test_dga_sectores_recorta_vertices_y_cierra_el_anillo(monkeypatch):
    import json
    pedidos = []

    def post(url, data, timeout):
        pedidos.append(data)
        return _Resp({"features": [{"attributes": {"NOM_ACUIF": "Rio Copiapo", "SHAC": "Sector 4", "TIPO_LIMIT": "Zona de Prohibicion",
                                                    "RES_DGA": 193, "F_RES_DGA": 738460800000, "FECHA_ACTUALIZACION": 1782864000000}},
                                     {"attributes": {"NOM_ACUIF": "B", "SHAC": "S", "TIPO_LIMIT": "Abierto", "RES_DGA": 0}}]})

    monkeypatch.setattr(dga.requests, "post", post)
    anillo = [[-70 + i * 1e-4, -27 + (i % 2) * 1e-4] for i in range(500)]
    r = dga.sectores_hidrogeologicos(anillo)
    anillo_enviado = json.loads(pedidos[0]["geometry"])["rings"][0]
    assert len(anillo_enviado) <= dga.VERTICES_MAX + 2 and anillo_enviado[0] == anillo_enviado[-1]
    assert r[0]["restringido"] and r[0]["fecha_resolucion"] == "1993-05-27" and r[0]["resolucion"] == 193
    assert not r[1]["restringido"] and r[1]["resolucion"] is None


# ---------------------------------------------------------------- Landsat

def test_landsat_convierte_a_celsius_y_enmascara(monkeypatch, tmp_path):
    import rasterio
    from rasterio.crs import CRS
    perfil = dict(driver="GTiff", height=10, width=10, count=1, dtype="uint16", crs=CRS.from_epsg(32719), transform=Affine(30, 0, 500000, 0, -30, 6000000))
    dn = np.full((10, 10), int((300.0 - 149.0) / ls.ESCALA_K), "uint16")      # 300 K = 26,85 C
    dn[0, 0] = 0
    qa = np.zeros((10, 10), "uint16")
    qa[1, 1] = 0b1000          # nube
    qa[2, 2] = 0b10000         # sombra de nube
    qa[3, 3] = 0b1000000       # bit 6 (confianza de nube): no se enmascara
    with rasterio.open(tmp_path / "lst.tif", "w", **perfil) as f:
        f.write(dn, 1)
    with rasterio.open(tmp_path / "qa.tif", "w", **perfil) as f:
        f.write(qa, 1)
    from rasterio.warp import transform as tr
    lon, lat = tr("EPSG:32719", "EPSG:4326", [500000, 500300], [6000000, 5999700])
    bbox = [min(lon), min(lat), max(lon), max(lat)]
    abrir = rasterio.open   # la URL lleva el token como query: se prueba con un archivo local sin query
    monkeypatch.setattr(ls.rasterio, "open", lambda ruta: abrir(ruta.split("?")[0]))
    r = ls.leer_lst({"lst": str(tmp_path / "lst.tif"), "qa": str(tmp_path / "qa.tif")}, "sas", bbox)
    assert r["lst"][5, 5] == pytest.approx(26.85, abs=0.05)
    assert np.isnan(r["lst"][0, 0]) and np.isnan(r["lst"][1, 1]) and np.isnan(r["lst"][2, 2]) and np.isfinite(r["lst"][3, 3])
    assert 90 <= r["validos_pct"] <= 100


def test_landsat_busca_solo_escenas_con_banda_termica(monkeypatch):
    f = lambda i, assets: {"id": i, "assets": assets, "properties": {"datetime": "2026-02-19T14:34:00Z", "platform": "landsat-9", "eo:cloud_cover": 3.6}}
    ok = {"lwir11": {"href": ls.ALMACEN + "a/lst.tif"}, "qa_pixel": {"href": ls.ALMACEN + "a/qa.tif"}}
    ajeno = {"lwir11": {"href": "https://otro.example/lst.tif"}, "qa_pixel": {"href": ls.ALMACEN + "c/qa.tif"}}
    cuerpo = {"features": [f("a", ok), f("a", ok), f("b", {"qa_pixel": {"href": ls.ALMACEN + "x"}}), f("c", ajeno)]}
    visto = {}

    def post(url, json, timeout):
        visto.update(json)
        return _Resp(cuerpo)

    monkeypatch.setattr(ls.requests, "post", post)
    r = ls.buscar_escenas([0, 0, 1, 1], "2026-01-01", "2026-03-31")
    assert [e["id"] for e in r] == ["a"] and r[0]["nubes"] == 4
    assert visto["query"]["platform"]["in"] == ["landsat-8", "landsat-9"] and visto["datetime"] == "2026-01-01/2026-03-31"
