"""Endpoint de pastoreo: arma la serie NDVI, el Ks y el plan sin base de datos."""
from datetime import timedelta

import pandas as pd
import pytest
from pydantic import ValidationError

import main
from test_ganado_api import HOY, PARCELA, USUARIO, Resultado, SesionFalsa, correr
from test_motor_ganado import REGLAS


@pytest.fixture(autouse=True)
def entorno(monkeypatch):
    async def autorizada(id_parcela, usuario, session):
        return {**PARCELA, "id": id_parcela}

    async def reglas(session):
        return REGLAS

    async def ndvi(session, id_parcela, desde):
        return [{"fecha": HOY - timedelta(days=20), "ndvi": 0.55, "visible": 1, "fuente": "Sentinel-2"},
                {"fecha": HOY - timedelta(days=5), "ndvi": 0.70, "visible": 1, "fuente": "Sentinel-2"}]

    async def clima(session, id_parcela, desde):
        idx = pd.date_range(HOY - timedelta(days=30), HOY + timedelta(days=6), freq="D")
        return pd.DataFrame({"tmin": 6.0, "tmax": 16.0, "lluvia": 3.0, "rh": 80.0,
                             "horizonte": ["observado" if d < pd.Timestamp(HOY) else "pronostico" for d in idx]},
                            index=idx)

    async def nada(*a, **k):
        return None

    monkeypatch.setattr(main, "_parcela_autorizada", autorizada)
    monkeypatch.setattr(main, "_reglas_ganado", reglas)
    monkeypatch.setattr(main, "hoy_local", lambda lon=None: HOY)
    monkeypatch.setattr(main, "leer_ndvi", ndvi)
    monkeypatch.setattr(main, "leer_clima_diario", clima)
    monkeypatch.setattr(main, "_awc_parcela", nada)
    monkeypatch.setattr(main, "leer_factores_et0", nada)


def test_rebano_vacio_no_valida():
    with pytest.raises(ValidationError):
        main.RebanoPastoreo()


def test_plan_desde_satelite():
    r = correr(main.pastoreo(3, main.RebanoPastoreo(vaca=8, ternero=4), SesionFalsa([Resultado([])]), USUARIO))
    assert r["ua"]["ua"] == 9.6 and r["segmento"] == "comercial"
    assert r["pasto_medido"] and r["pasto_kg_ms_ha"] == 2500
    assert r["crecimiento"]["metodo"] == "satelite" and 18 <= r["descanso_dias"] <= 60
    assert r["superficie_ha"] == PARCELA["hectareas"] and r["n_potreros"] >= 2


def test_techo_v1_avisa():
    r = correr(main.pastoreo(3, main.RebanoPastoreo(vaca=65, superficie_ha=60), SesionFalsa([Resultado([])]), USUARIO))
    assert "dividir_rebano" in {a["tipo"] for a in r["avisos"]}
