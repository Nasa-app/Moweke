"""Cambios fuertes de clima del predio (services.alertas_clima)."""
import pandas as pd

import numpy as np

from services.alertas_clima import cambios_fuertes, umbrales_defecto, umbrales_locales


def serie(filas, inicio="2026-11-15"):
    df = pd.DataFrame(filas, columns=["tmin", "tmax", "lluvia"], dtype=float)
    df.index = pd.date_range(inicio, periods=len(df), freq="D")
    df["horizonte"] = "pronostico"
    return df


def tipos(alertas):
    return [(a["tipo"], a["primer_dia"], a["ultimo_dia"]) for a in alertas]


def test_dias_normales_no_alertan():
    assert cambios_fuertes(serie([(6, 13, 4), (7, 14, 2), (5, 12, 8)]), "2026-11-16") == []


def test_helada_junta_los_dias_seguidos_y_marca_la_fuerte():
    a = cambios_fuertes(serie([(5, 12, 0), (-1, 11, 0), (-4, 10, 0), (3, 12, 0)]), "2026-11-15")
    assert tipos(a) == [("helada", "2026-11-16", "2026-11-17")]
    assert a[0]["valor"] == -4.0 and a[0]["fuerte"] is True


def test_salto_brusco_de_la_maxima_usa_el_dia_anterior_a_hoy():
    # el 15 hace 16 y el 16 hace 8: el enfriamiento se mide contra el dia anterior a hoy
    a = cambios_fuertes(serie([(8, 16, 0), (4, 8, 0)]), "2026-11-16")
    assert tipos(a) == [("enfriamiento_brusco", "2026-11-16", "2026-11-16")] and a[0]["valor"] == -8.0


def test_lo_anterior_a_hoy_no_se_avisa():
    assert cambios_fuertes(serie([(-5, 10, 0), (4, 12, 0)]), "2026-11-16") == []


def test_calor_y_lluvia_fuerte():
    a = cambios_fuertes(serie([(10, 20, 0), (12, 27, 31)]), "2026-11-16")
    assert {t[0] for t in tipos(a)} == {"calor", "lluvia_fuerte", "calentamiento_brusco"}


def test_dias_sin_dato_no_alertan():
    assert cambios_fuertes(serie([(5, 12, 0), (None, None, None)]), "2026-11-15") == []
    assert cambios_fuertes(None, "2026-11-15") == []


def historia(tmax_base, lluvia_dia, anios=8, amplitud=4.0):
    """Anos de 365 dias con una maxima que oscila `amplitud` C en torno a `tmax_base` y una lluvia cada `lluvia_dia` dias."""
    out = {}
    for i, ano in enumerate(range(2010, 2010 + anios)):
        dias = np.arange(365)
        tmax = tmax_base + amplitud * np.sin(2 * np.pi * dias / 365) + (i % 3) * 0.1
        lluvia = np.where(dias % lluvia_dia == 0, 5.0 + (dias % 40), 0.0)
        out[ano] = pd.DataFrame({"tmin": tmax - 8, "tmax": tmax, "lluvia": lluvia},
                                index=pd.date_range(f"{ano}-01-01", periods=365, freq="D"))
    return out


def test_sin_historia_suficiente_quedan_los_umbrales_por_defecto():
    assert umbrales_locales(None) == umbrales_defecto()
    assert umbrales_locales(historia(20, 3, anios=4)) == umbrales_defecto()


def test_lugar_calido_sube_el_umbral_de_calor_y_uno_fresco_no_baja_del_piso():
    caliente = umbrales_locales(historia(34, 3))
    fresco = umbrales_locales(historia(14, 3))
    assert caliente["origen"] == "local" and caliente["anios"] == 8
    assert caliente["calor_c"] > 34
    assert fresco["calor_c"] == 25.0


def test_lluvia_fuerte_sigue_el_regimen_local_con_un_piso():
    assert umbrales_locales(historia(20, 3))["lluvia_fuerte_mm"] > 30
    seco = {a: d.assign(lluvia=d["lluvia"] * 0.05) for a, d in historia(20, 3).items()}
    assert umbrales_locales(seco)["lluvia_fuerte_mm"] == 10.0


def test_usa_solo_los_ultimos_anos_y_descarta_los_incompletos():
    h = historia(20, 3, anios=20)
    h[1990] = h[2010].iloc[:100]
    u = umbrales_locales(h)
    assert u["anios"] == 15 and u["periodo"] == [2015, 2029]


def test_cambios_fuertes_aplica_los_umbrales_dados():
    dias = serie([(10, 28, 0), (10, 36, 0)])
    assert [t[0] for t in tipos(cambios_fuertes(dias, "2026-11-15")) if t[0] == "calor"] == ["calor"]
    alto = cambios_fuertes(dias, "2026-11-15", {**umbrales_defecto(), "calor_c": 35.0})
    assert ("calor", "2026-11-16", "2026-11-16") in tipos(alto)
