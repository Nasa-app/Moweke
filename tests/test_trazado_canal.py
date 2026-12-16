import math

import numpy as np
import pytest
from rasterio.transform import from_origin

import services.trazado_canal as tc

LON0, LAT0 = -73.5, -42.0
PX = 1 / 3600  # 1 segundo de arco


def cuadrado(lado_m):
    dlon = lado_m / (111_320 * math.cos(math.radians(LAT0)))
    dlat = lado_m / 110_540
    return {"type": "Polygon", "coordinates": [[[LON0, LAT0], [LON0 + dlon, LAT0], [LON0 + dlon, LAT0 + dlat],
                                                 [LON0, LAT0 + dlat], [LON0, LAT0]]]}


def baldosa_inclinada(pend_este, pend_norte, n=40):
    """Plano que sube hacia el este y hacia el norte (m/m), con origen al noroeste del predio."""
    t = from_origin(LON0 - 5 * PX, LAT0 + (n - 5) * PX, PX, PX)
    filas, cols = np.mgrid[0:n, 0:n]
    lon = LON0 - 5 * PX + (cols + 0.5) * PX
    lat = LAT0 + (n - 5) * PX - (filas + 0.5) * PX
    x = (lon - LON0) * 111_320 * math.cos(math.radians(LAT0))
    y = (lat - LAT0) * 110_540
    return [{"altitud": 50 + pend_este * x + pend_norte * y, "transform": t}]


def test_plano_cae_al_oeste():
    p = tc.plano(baldosa_inclinada(0.03, 0.0), cuadrado(300), 9.0)
    assert p["confiable"] and p["pendiente_pct"] == pytest.approx(3.0, abs=0.05)
    assert p["rumbo"] == "oeste" and p["bajada"][0] == pytest.approx(-1, abs=0.01)


def test_predio_chico_o_plano_no_es_confiable():
    assert tc.plano(baldosa_inclinada(0.03, 0.0), cuadrado(80), 0.64)["motivo"] == "predio_chico"
    assert tc.plano(baldosa_inclinada(0.002, 0.0), cuadrado(300), 9.0)["motivo"] == "muy_plano"


def test_trazado_va_por_el_borde_bajo():
    # Cae al sur con 2 % hacia el sur y 0,5 % hacia el este: canal por el borde sur, sale por el sureste.
    p = tc.plano(baldosa_inclinada(-0.005, 0.02), cuadrado(300), 9.0)
    tr = tc.trazar(cuadrado(300), tuple(p["bajada"]), p["pendiente_pct"])
    assert tr["largo_m"] == pytest.approx(300, abs=2)
    assert all(v[1] == pytest.approx(LAT0) for v in tr["trazado"])
    assert tr["salida"][0] > LON0
    assert tr["pendiente_canal_pct"] == pytest.approx(0.5, abs=0.05)


def test_punto_marcado_y_pendiente_minima():
    pol = cuadrado(80)
    b = tc.bajada_desde_punto(pol, LON0 + 0.0001, LAT0 - 0.0001)  # afuera, al sureste
    tr = tc.trazar(pol, b)
    assert tr["pendiente_canal_pct"] == tc.PENDIENTE_CANAL_DEFECTO_PCT
    assert tr["largo_m"] == pytest.approx(160, abs=2)  # bordes sur y este
    tr2 = tc.trazar(pol, (0.0, -1.0), 2.0)               # borde sur, plano a lo largo
    assert tr2["pendiente_canal_pct"] == tc.PENDIENTE_CANAL_MIN_PCT


class _Fila:
    def __init__(self, fila=None):
        self.fila = fila

    def mappings(self):
        return self

    def first(self):
        return self.fila


class SesionRelieve:
    """Guarda lo que se inserta en relieve_parcela y lo devuelve en la lectura siguiente."""
    def __init__(self):
        self.guardado, self.inserciones = None, 0

    async def execute(self, sentencia, parametros=None):
        sql = str(sentencia)
        if "INSERT INTO relieve_parcela" in sql:
            self.inserciones += 1
            self.guardado = {"huella_perimetro": parametros["h"], "plano": parametros["plano"],
                             "sistema_hidrico": parametros["sis"]}
            return _Fila()
        return _Fila(self.guardado)

    async def commit(self):
        pass


def test_relieve_canal_del_endpoint(monkeypatch):
    import asyncio
    import main
    monkeypatch.setattr(main, "_DEM_FALLIDO_HASTA", {})
    pol = cuadrado(300)
    parcela = {"id": 1, "perimetro": pol, "hectareas": 9.0, "origen_perimetro": "dibujado"}
    descargas = []
    monkeypatch.setattr(main.cliente_dem, "leer_relieve", lambda *a: descargas.append(a) or baldosa_inclinada(0.0, 0.02))
    ses = SesionRelieve()
    r = asyncio.run(main._relieve_canal(ses, parcela, None, None))
    assert r["fuente"] == "dem" and r["rumbo"] == "sur" and r["trazado"]["largo_m"] == pytest.approx(300, abs=2)
    r2 = asyncio.run(main._relieve_canal(ses, parcela, None, None))      # segunda vez: de la base, sin descargar
    assert r2 == r and len(descargas) == 1 and ses.inserciones == 1
    otro = {"id": 1, "perimetro": cuadrado(310), "hectareas": 9.6, "origen_perimetro": "dibujado"}         # cambio el poligono: se recalcula
    asyncio.run(main._relieve_canal(ses, otro, None, None))
    assert len(descargas) == 2
    chico = {"id": 2, "perimetro": cuadrado(80), "hectareas": 0.64, "origen_perimetro": "dibujado"}
    assert asyncio.run(main._relieve_canal(SesionRelieve(), chico, None, None))["motivo"] == "predio_chico"
    r = asyncio.run(main._relieve_canal(SesionRelieve(), chico, LON0 - 0.001, LAT0 + 0.0003))
    assert r["fuente"] == "productor" and r["rumbo"] == "oeste"

    def falla(*a):
        raise OSError("sin red")
    monkeypatch.setattr(main.cliente_dem, "leer_relieve", falla)
    ses = SesionRelieve()
    assert asyncio.run(main._relieve_canal(ses, parcela, None, None)) == {"fuente": "falta", "motivo": "sin_dem"}
    assert ses.inserciones == 0
