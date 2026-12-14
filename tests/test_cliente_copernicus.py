"""El cliente de Copernicus: espacia las consultas y, cuando el servicio limita, deja de insistir en este proceso."""
from types import SimpleNamespace

import pytest

from services import cliente_copernicus as c


class Respuesta:
    def __init__(self, estado, cabeceras=None):
        self.status_code, self.headers = estado, cabeceras or {}

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}")

    def json(self):
        return {"data": []}


@pytest.fixture(autouse=True)
def sin_bloqueo_ni_esperas(monkeypatch):
    monkeypatch.setitem(c._bloqueo, "hasta", 0.0)
    monkeypatch.setitem(c._ultima_consulta, "t", 0.0)
    reloj = {"t": 1000.0}
    esperas = []

    def dormir(segundos):
        esperas.append(segundos)
        reloj["t"] += segundos

    monkeypatch.setattr(c, "time", SimpleNamespace(monotonic=lambda: reloj["t"], sleep=dormir))
    return esperas


def consulta():
    return c._estadistica_agregada("token", "sentinel-2-l2a", "//VERSION=3", [0, 0, 1, 1], "2026-12-01", "2026-12-10", 5,
                                    None, 5)


def test_las_consultas_se_espacian_aunque_las_pidan_seguidas(monkeypatch, sin_bloqueo_ni_esperas):
    monkeypatch.setattr(c.requests, "post", lambda *a, **k: Respuesta(200))
    consulta()
    consulta()
    consulta()
    # La primera sale sin espera; las dos siguientes esperan el hueco completo desde la anterior.
    assert sin_bloqueo_ni_esperas == [pytest.approx(c.ESPACIO_ENTRE_CONSULTAS_S)] * 2


def test_un_429_que_sobrevive_a_los_reintentos_bloquea_las_consultas_siguientes(monkeypatch):
    enviadas = []

    def post(*a, **k):
        enviadas.append(1)
        return Respuesta(429, {"Retry-After": "2924"})

    monkeypatch.setattr(c.requests, "post", post)
    with pytest.raises(c.LimiteCopernicus):
        consulta()
    assert len(enviadas) == c.REINTENTOS_429 + 1
    assert c.segundos_de_bloqueo() == pytest.approx(c.BLOQUEO_429_S)

    # Con el bloqueo vigente no sale ninguna consulta mas: ni la primera de la siguiente celda.
    with pytest.raises(c.LimiteCopernicus, match="sigue limitando"):
        consulta()
    assert len(enviadas) == c.REINTENTOS_429 + 1


def test_pasado_el_bloqueo_se_vuelve_a_consultar(monkeypatch):
    monkeypatch.setitem(c._bloqueo, "hasta", c.time.monotonic() + 10)
    monkeypatch.setattr(c.requests, "post", lambda *a, **k: Respuesta(200))
    with pytest.raises(c.LimiteCopernicus):
        consulta()
    c.time.sleep(11)
    assert consulta() == []


def test_un_429_suelto_que_se_levanta_en_un_reintento_no_bloquea(monkeypatch):
    respuestas = iter([Respuesta(429, {"Retry-After": "1"}), Respuesta(200)])
    monkeypatch.setattr(c.requests, "post", lambda *a, **k: next(respuestas))
    assert consulta() == []
    assert c.segundos_de_bloqueo() == 0
