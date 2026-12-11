import time

import services.cliente_geocodificacion as cg


class _Resp:
    def raise_for_status(self):
        pass

    def json(self):
        return {"address": {"country": "Chile", "state": "Los Lagos"}}


def test_dos_consultas_seguidas_quedan_a_mas_de_un_segundo(monkeypatch):
    momentos = []
    monkeypatch.setattr(cg.requests, "get", lambda *a, **k: momentos.append(time.monotonic()) or _Resp())
    monkeypatch.setattr(cg, "_INTERVALO_S", 0.3)
    cg.referencia(-42.0, -73.0)
    cg.referencia(-41.0, -72.0)
    assert momentos[1] - momentos[0] >= 0.29
