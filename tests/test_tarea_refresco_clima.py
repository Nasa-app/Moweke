"""El cron de refresco: quien recibe las fuentes diarias (las que alimentan las alertas) y quien solo las de sitio."""
import asyncio
from types import SimpleNamespace

from services import cliente_copernicus, ingesta_predio, tarea_refresco_clima as tarea


class SesionFalsa:
    def __init__(self, filas):
        self.filas, self.sentencias = filas, []

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_):
        return False

    async def execute(self, sentencia, parametros=None):
        self.sentencias.append(str(sentencia))
        return SimpleNamespace(all=lambda: self.filas)


def test_un_predio_con_lotes_de_ganado_cuenta_como_activo(monkeypatch):
    sesion = SesionFalsa([SimpleNamespace(id=1, activo=True), SimpleNamespace(id=2, activo=False)])
    monkeypatch.setattr(tarea.db, "SessionLocal", lambda: sesion)

    assert asyncio.run(tarea._predios()) == [(1, True), (2, False)]
    sql = sesion.sentencias[0]
    assert "predio_cultivos" in sql and "lote_ganado" in sql and " OR " in sql


def test_los_activos_reciben_todas_las_fuentes_y_el_resto_solo_las_de_sitio(monkeypatch):
    recibidas = {}

    async def predios():
        return [(1, True), (2, False)]

    async def refrescar_predio(id_parcela, fuentes, reintento):
        recibidas[id_parcela] = fuentes
        return [], []

    monkeypatch.setattr(tarea, "_predios", predios)
    monkeypatch.setattr(tarea, "_refrescar_predio", refrescar_predio)
    asyncio.run(tarea.refrescar(intentos=1, espera_s=0, pausa_s=0))

    assert recibidas[1] == ingesta_predio.FUENTES_AUTOMATICAS
    assert recibidas[2] == ingesta_predio.FUENTES_DE_SITIO
    assert "pronostico" in recibidas[1] and "pronostico" not in recibidas[2]


def test_si_no_puede_leer_los_predios_sale_con_codigo_2(monkeypatch):
    async def predios():
        raise ConnectionRefusedError("base caida")

    monkeypatch.setattr(tarea, "_predios", predios)
    monkeypatch.setattr(tarea.db, "SessionLocal", object())
    monkeypatch.setattr("sys.argv", ["tarea_refresco_clima"])
    assert tarea.main() == 2


def test_arranca_tambien_como_script():
    import os
    import subprocess
    import sys

    raiz = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    entorno = {k: v for k, v in os.environ.items() if k not in ("DATABASE_URL", "PYTHONPATH")}
    salida = subprocess.run([sys.executable, os.path.join(raiz, "services", "tarea_refresco_clima.py")],
                            cwd=os.path.join(raiz, "services"), env=entorno, capture_output=True, text=True)
    assert "ModuleNotFoundError" not in salida.stderr
    assert salida.returncode == 2  # sin DATABASE_URL: falla de configuracion, no de import

def _cron_con(monkeypatch, errores, bloqueo_s):
    llamadas = []

    async def predios():
        return [(1, True), (2, True)]

    async def refrescar_predio(id_parcela, fuentes, reintento):
        llamadas.append(id_parcela)
        return ["sentinel2_celdas"], list(errores)

    monkeypatch.setattr(tarea, "_predios", predios)
    monkeypatch.setattr(tarea, "_refrescar_predio", refrescar_predio)
    monkeypatch.setattr(cliente_copernicus, "segundos_de_bloqueo", lambda: bloqueo_s)
    return llamadas


def test_lo_que_copernicus_dejo_pendiente_por_su_tope_no_es_un_error_ni_se_reintenta(monkeypatch):
    llamadas = _cron_con(monkeypatch, ["sentinel2_celdas"], bloqueo_s=3000)
    resumen = asyncio.run(tarea.refrescar(intentos=3, espera_s=0, pausa_s=0))

    assert resumen["con_error"] == {}
    assert resumen["pendientes_copernicus"] == {1: ["sentinel2_celdas"], 2: ["sentinel2_celdas"]}
    assert llamadas == [1, 2]            # una sola pasada: esperar minutos no levanta el tope


def test_un_error_de_otra_fuente_se_reintenta_aunque_copernicus_este_limitando(monkeypatch):
    llamadas = _cron_con(monkeypatch, ["sentinel2_celdas", "pronostico"], bloqueo_s=3000)
    resumen = asyncio.run(tarea.refrescar(intentos=3, espera_s=0, pausa_s=0))

    assert resumen["con_error"] == {1: ["pronostico"], 2: ["pronostico"]}
    assert llamadas == [1, 2] * 3


def test_sin_bloqueo_un_error_de_copernicus_sigue_contando_como_error(monkeypatch):
    llamadas = _cron_con(monkeypatch, ["sentinel2_celdas"], bloqueo_s=0)
    resumen = asyncio.run(tarea.refrescar(intentos=2, espera_s=0, pausa_s=0))

    assert resumen["con_error"] == {1: ["sentinel2_celdas"], 2: ["sentinel2_celdas"]}
    assert resumen["pendientes_copernicus"] == {}
    assert llamadas == [1, 2] * 2


def test_las_celdas_de_sentinel2_no_se_refrescan_antes_de_que_pueda_haber_una_pasada_nueva():
    assert ingesta_predio.HORAS_VIGENCIA["sentinel2_celdas"] >= ingesta_predio.INTERVALO_NDVI_DIAS * 24
