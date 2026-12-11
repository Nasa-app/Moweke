import sys

import pytest
import requests

sys.path.insert(0, "services")
import cliente_dem  # noqa: E402
import cliente_hand  # noqa: E402


class _Resp:
    def __init__(self, codigo):
        self.status_code = codigo


@pytest.mark.parametrize("modulo", [cliente_dem, cliente_hand])
def test_una_baldosa_404_es_mar_y_se_salta(monkeypatch, modulo):
    monkeypatch.setattr(requests, "head", lambda *a, **k: _Resp(404))
    assert modulo._baldosa_existe("http://x/y.tif") is False


@pytest.mark.parametrize("modulo", [cliente_dem, cliente_hand])
def test_una_baldosa_200_existe(monkeypatch, modulo):
    monkeypatch.setattr(requests, "head", lambda *a, **k: _Resp(200))
    assert modulo._baldosa_existe("http://x/y.tif") is True


@pytest.mark.parametrize("modulo", [cliente_dem, cliente_hand])
@pytest.mark.parametrize("codigo", [403, 429, 500, 503])
def test_un_error_del_servidor_no_se_confunde_con_mar(monkeypatch, modulo, codigo):
    monkeypatch.setattr(requests, "head", lambda *a, **k: _Resp(codigo))
    with pytest.raises(modulo.ErrorBaldosa):
        modulo._baldosa_existe("http://x/y.tif")


@pytest.mark.parametrize("modulo", [cliente_dem, cliente_hand])
def test_un_timeout_no_se_confunde_con_mar(monkeypatch, modulo):
    def cae(*a, **k):
        raise requests.Timeout("lento")
    monkeypatch.setattr(requests, "head", cae)
    with pytest.raises(modulo.ErrorBaldosa):
        modulo._baldosa_existe("http://x/y.tif")
