"""Mapa de energia: sol con sombra de cerros y arboles, bloque de paneles y sitios de molino, sobre escenas sinteticas."""
import math

import numpy as np
import pytest

import energia_predio as ep

LAT, LON = -42.5, -73.8


def escena(n=60, celda=6.0, alturas=None, suelo=None, viento=3.0, perimetro=None):
    """Escena plana de n x n celdas de dosel, relieve de 10 m de paso con el mismo origen."""
    lado = n * celda
    nr = int(lado / 10) + 1
    rel = np.zeros((nr, nr)) if suelo is None else suelo(nr)
    a = np.zeros((n, n)) if alturas is None else alturas
    m = {"desde_grados": 200, "sector": "SSO", "frecuencia_pct": 30, "velocidad_media_ms": viento, "dias": 90}
    return {"relieve": {"nx": nr, "ny": nr, "x0": 0.0, "y0": 0.0, "paso_m": 10.0, "base_msnm": 0, "alturas": list(rel.ravel())},
            "arboles": {"nx": n, "ny": n, "x0": 0.0, "y0": 0.0, "celda_m": celda, "alturas": list(a.ravel())},
            "perimetro": perimetro or [[30, 30], [lado - 30, 30], [lado - 30, lado - 30], [30, lado - 30], [30, 30]],
            "viento_mensual": None if viento is None else [m] * 12}


def test_plano_sin_arboles_todo_al_sol():
    r = ep.planificar(escena=escena(), lat=LAT, lon=LON, kwp=None, kwh_por_kwp_ano=1000)
    assert r["sol"]["pct_medio_predio"] == 100 and min(r["sol"]["pct"]) == 100
    p = r["paneles"]
    assert p["disponible"] and p["kwp"] == ep.KWP_POR_DEFECTO and p["kwp_origen"] == "por_defecto"
    assert p["mirando_a"] == "norte" and p["inclinacion_grados"] == 42 and p["kwh_ano"] == 3000
    assert p["lado_m"] == pytest.approx(math.sqrt(3 * ep.M2_PANEL_POR_KWP / ep.OCUPACION_SUELO), abs=0.1)


def test_la_hilera_de_arboles_quita_sol_hacia_el_sur_y_los_paneles_se_alejan():
    h = np.zeros((60, 60))
    h[30:32, :] = 20.0                      # hilera este-oeste a media altura del predio
    r = ep.planificar(escena=escena(alturas=h), lat=LAT, lon=LON, kwp=2.0, kwh_por_kwp_ano=1000)
    s = r["sol"]
    sol = np.array(s["pct"]).reshape(s["ny"], s["nx"])
    fila = int(31 * 6 / s["celda_m"])
    assert sol[fila - 2].mean() < 80 < sol[fila + 3].mean()      # al sur, a la sombra; al norte, al sol
    p = r["paneles"]
    assert p["kwp_origen"] == "plan_de_energia" and p["sol_pct"] >= 95 and p["kwh_ano"] >= 1900
    # El bloque no toca la hilera ni su sombra.
    assert abs(p["centro"][1] - 31 * 6) > p["lado_m"] / 2 + 10


def test_un_cerro_al_norte_quita_sol():
    def cerro(nr):
        z = np.zeros((nr, nr))
        z[nr // 2:nr // 2 + 3, :] = 80.0
        return z
    r = ep.planificar(escena=escena(suelo=cerro), lat=LAT, lon=LON, kwp=None, kwh_por_kwp_ano=None)
    s = r["sol"]
    sol = np.array(s["pct"]).reshape(s["ny"], s["nx"])
    assert sol[: s["ny"] // 2 - 3].mean() < sol[-3:].mean() and "kwh_ano" not in r["paneles"]


def test_molino_en_el_alto_y_con_torre_sobre_los_arboles():
    def loma(nr):
        jj, ii = np.indices((nr, nr))
        return 40.0 * np.exp(-((ii - nr * 0.7) ** 2 + (jj - nr * 0.3) ** 2) / 20.0)
    h = np.zeros((60, 60))
    h[5:8, 5:8] = 15.0
    r = ep.planificar(escena=escena(suelo=loma, alturas=h, viento=6.0), lat=LAT, lon=LON, kwp=None, kwh_por_kwp_ano=None)
    m = r["molinos"]
    x, y = m["sitios"][0]["punto"]
    assert m["disponible"] and m["veredicto"] == "bueno" and abs(x - 360 * 0.7) < 40 and abs(y - 360 * 0.3) < 40
    assert all(s["torre_m"] >= ep.TORRE_MIN_M for s in m["sitios"]) and len(m["sitios"]) <= ep.MOLINOS_MAX
    t = m["sitios"][0]["torre_m"]
    assert m["sitios"][0]["viento_rotor_ms"] == pytest.approx(6.0 * (t / 10) ** ep.ALFA_CORTE, abs=0.05)
    if len(m["sitios"]) == 2:
        (a, b), (c, d) = m["sitios"][0]["punto"], m["sitios"][1]["punto"]
        assert math.hypot(a - c, b - d) >= ep.SEPARACION_MOLINOS_M


def test_poco_viento_o_sin_viento():
    assert ep.planificar(escena=escena(viento=2.5), lat=LAT, lon=LON, kwp=None, kwh_por_kwp_ano=None)["molinos"]["veredicto"] == "poco_viento"
    assert ep.planificar(escena=escena(viento=None), lat=LAT, lon=LON, kwp=None, kwh_por_kwp_ano=None)["molinos"] == \
        {"disponible": False, "motivo": "sin_viento"}


def test_todo_bosque_no_hay_donde_poner_paneles():
    r = ep.planificar(escena=escena(alturas=np.full((60, 60), 18.0)), lat=LAT, lon=LON, kwp=None, kwh_por_kwp_ano=None)
    assert r["paneles"]["disponible"] is False and r["molinos"]["disponible"] is False


def test_kwh_por_kwp_desde_el_ghi():
    assert ep.kwh_por_kwp_ano([4.0] * 12) == pytest.approx(4.0 * 365.25 * 0.75)
    assert ep.kwh_por_kwp_ano(None) is None and ep.kwh_por_kwp_ano([4.0] * 11) is None
