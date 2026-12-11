import pytest
import requests

import services.cliente_clsoilmaps as cc


class _Resp:
    def __init__(self, codigo=200, cabeceras=None, contenido=b""):
        self.status_code, self.headers, self.content = codigo, cabeceras or {}, contenido

    def raise_for_status(self):
        if self.status_code >= 400:
            raise requests.HTTPError(str(self.status_code))


def test_sin_content_length_se_niega_a_leer_por_tramos(monkeypatch):
    monkeypatch.setattr(cc.requests, "head", lambda *a, **k: _Resp(200, {}))
    with pytest.raises(RuntimeError, match="tamano"):
        cc._ArchivoZipRemoto("http://x/zip")


def test_un_200_en_vez_de_206_no_se_carga_a_memoria(monkeypatch):
    monkeypatch.setattr(cc.requests, "head", lambda *a, **k: _Resp(200, {"content-length": "100"}))
    monkeypatch.setattr(cc.requests, "get", lambda *a, **k: _Resp(200, contenido=b"x" * 100))
    archivo = cc._ArchivoZipRemoto("http://x/zip")
    with pytest.raises(RuntimeError, match="206"):
        archivo.read(10)


def test_un_206_se_lee_normal(monkeypatch):
    monkeypatch.setattr(cc.requests, "head", lambda *a, **k: _Resp(200, {"content-length": "100"}))
    monkeypatch.setattr(cc.requests, "get", lambda *a, **k: _Resp(206, contenido=b"a" * 100))
    assert cc._ArchivoZipRemoto("http://x/zip").read(10) == b"a" * 10
