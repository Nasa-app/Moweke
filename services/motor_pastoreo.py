"""
Pastoreo rotativo -- cuantos potreros, de que tamano y cuantos dias en cada uno, para un solo rebano.

Funciones puras. Los numeros viven en `regla_ganado` (database/seed_ganado.sql) y llegan como `reglas`:
equivalencias de unidad animal (UA), la curva NDVI -> pasto, el residuo, los segmentos, el agua de bebida y el
techo de la v1. El consumo sale de la misma regla por peso vivo que usa la tarjeta de ganado (consumo_ms_bovino),
aplicada al peso de una UA.

  area de potrero = UA x consumo por UA x dias de ocupacion / pasto utilizable (disponible - residuo)
  descanso        = (pasto de entrada - residuo) / tasa de crecimiento
  n de potreros   = descanso / ocupacion + 1

El pasto sale del NDVI con una curva lineal calibrable: el NDVI se satura en praderas densas, asi que sobre ~0,8
subestima. La tasa de crecimiento es el cambio de pasto entre dos pasadas del satelite, llevada a los dias que
vienen con el deficit hidrico (Ks). Sin dos pasadas utiles se usa una tasa de modelo climatico (temperatura y Ks).
Es una estimacion para planificar, no una medicion: calibrar con un corte de pasto en terreno.
"""
from __future__ import annotations

import math

import numpy as np
import pandas as pd

TIPOS_ANIMAL = ("vaca", "vaquilla_novillo", "ternero", "oveja")


class ReglaFaltante(KeyError):
    """Una regla de regla_ganado que el codigo necesita no esta cargada: falta correr database/seed_ganado.sql."""


def _r(reglas: dict, clave: str) -> dict:
    regla = reglas.get(clave)
    if regla is None:
        raise ReglaFaltante(f"falta la regla {clave} en regla_ganado")
    return regla["valor"]


def unidades_animal(cabezas: dict, reglas: dict) -> dict:
    """{tipo: n} -> UA total y por tipo. Tipos desconocidos levantan ValueError."""
    eq = _r(reglas, "pastoreo_ua")["equivalencia"]
    desconocidos = set(cabezas) - set(eq)
    if desconocidos:
        raise ValueError(f"tipo de animal desconocido: {', '.join(sorted(desconocidos))}")
    por_tipo = {t: round(n * eq[t], 2) for t, n in cabezas.items() if n}
    return {"ua": round(sum(por_tipo.values()), 2), "por_tipo": por_tipo,
            "cabezas": int(sum(n for n in cabezas.values() if n))}


def consumo_ua_kg(reglas: dict) -> dict:
    """Materia seca por UA por dia (kg), como rango: % del peso vivo (consumo_ms_bovino) sobre el peso de una UA."""
    peso = _r(reglas, "pastoreo_ua")["peso_kg"]
    pct = _r(reglas, "consumo_ms_bovino")["pct_pv"]
    return {"min": round(peso * pct[0] / 100, 1), "max": round(peso * pct[1] / 100, 1)}


def segmento(ua: float, reglas: dict) -> dict:
    """Autoconsumo (hasta ua_max) o comercial, con su rango de dias de ocupacion por potrero."""
    s = _r(reglas, "pastoreo_segmentos")
    nombre = "autoconsumo" if ua <= s["autoconsumo"]["ua_max"] else "comercial"
    return {"segmento": nombre, "ocupacion_dias": s[nombre]["ocupacion_dias"]}


def pasto_por_ndvi(ndvi: float, reglas: dict) -> float:
    """kg MS/ha de una pradera con ese NDVI: recta entre los dos puntos de la regla, sin bajar de cero."""
    (n0, k0), (n1, k1) = _r(reglas, "pastoreo_pasto")["curva_ndvi_kg_ms_ha"]
    return max(0.0, k0 + (ndvi - n0) * (k1 - k0) / (n1 - n0))


def ndvi_desde_radar(pares: list[dict], vv: float, minimo: int = 4) -> float | None:
    """NDVI estimado desde el retrodispersion VV de Sentinel-1 (dB) con una recta ajustada en el propio predio
    sobre las fechas en que hubo ambos datos. None si hay menos de `minimo` pares o la recta no explica nada."""
    if len(pares) < minimo:
        return None
    x = np.array([p["vv"] for p in pares], float)
    y = np.array([p["ndvi"] for p in pares], float)
    if np.ptp(x) == 0:
        return None
    pendiente, intercepto = np.polyfit(x, y, 1)
    r = np.corrcoef(x, y)[0, 1]
    if not math.isfinite(r) or r * r < 0.3:
        return None
    return float(np.clip(pendiente * vv + intercepto, 0.0, 1.0))


def serie_ndvi(opticos: list[dict], radar: list[dict]) -> list[dict]:
    """Une NDVI optico [{fecha, ndvi}] y radar [{fecha, vv}]: el radar solo rellena las fechas sin optico
    (nubes), con la recta del predio. Cada punto lleva su `fuente`."""
    por_fecha = {pd.Timestamp(o["fecha"]).normalize(): o for o in opticos}
    pares = []
    for r in radar:
        f = pd.Timestamp(r["fecha"]).normalize()
        vecino = next((por_fecha[d] for d in (f, f - pd.Timedelta(days=1), f + pd.Timedelta(days=1)) if d in por_fecha), None)
        if vecino is not None:
            pares.append({"vv": r["vv"], "ndvi": vecino["ndvi"]})
    serie = [{"fecha": f, "ndvi": float(o["ndvi"]), "fuente": "optico"} for f, o in por_fecha.items()]
    for r in radar:
        f = pd.Timestamp(r["fecha"]).normalize()
        if any(abs((f - p["fecha"]).days) <= 2 for p in serie if p["fuente"] == "optico"):
            continue
        ndvi = ndvi_desde_radar(pares, r["vv"])
        if ndvi is not None:
            serie.append({"fecha": f, "ndvi": ndvi, "fuente": "radar"})
    return sorted(serie, key=lambda p: p["fecha"])


def tasa_modelo(tmedia_c: float, ks: float, reglas: dict) -> float:
    """kg MS/ha/dia por clima: tasa maxima x factor de temperatura (0 bajo t_base, 1 en el optimo) x Ks."""
    m = _r(reglas, "pastoreo_crecimiento")
    t0, t1 = m["t_base_c"], m["t_optima_c"]
    f = min(1.0, max(0.0, (tmedia_c - t0) / (t1 - t0)))
    return m["tasa_max_kg_ms_ha_dia"] * f * max(0.0, min(1.0, ks))


def tasa_crecimiento(serie: list[dict], hoy, tmedia_c: float | None, ks_pasado: float, ks_proximo: float,
                     reglas: dict) -> dict:
    """Tasa de crecimiento (kg MS/ha/dia) para los dias que vienen. Con dos pasadas separadas por 5 a 45 dias en los
    ultimos 60, el cambio de pasto entre ellas (solo si crece) llevado al Ks que viene: tasa x Ks proximo / Ks pasado.
    Si no, la tasa del modelo climatico. Devuelve {tasa, metodo, desde, hasta}."""
    hoy = pd.Timestamp(hoy).normalize()
    recientes = [p for p in serie if 0 <= (hoy - pd.Timestamp(p["fecha"])).days <= 60]
    for i in range(len(recientes) - 1, 0, -1):
        b = recientes[i]
        a = next((p for p in reversed(recientes[:i]) if 5 <= (b["fecha"] - p["fecha"]).days <= 45), None)
        if a is None:
            continue
        dias = (b["fecha"] - a["fecha"]).days
        cambio = (pasto_por_ndvi(b["ndvi"], reglas) - pasto_por_ndvi(a["ndvi"], reglas)) / dias
        if cambio <= 0:
            break          # pastoreado o secandose: el cambio no mide el crecimiento
        ajuste = 1.0 if ks_pasado <= 0 else min(1.5, ks_proximo / ks_pasado)
        return {"tasa": round(cambio * ajuste, 1), "metodo": "satelite",
                "desde": a["fecha"].date().isoformat(), "hasta": b["fecha"].date().isoformat()}
    if tmedia_c is None:
        return {"tasa": None, "metodo": "sin_dato", "desde": None, "hasta": None}
    return {"tasa": round(tasa_modelo(tmedia_c, ks_proximo, reglas), 1), "metodo": "modelo_clima",
            "desde": None, "hasta": None}


def agua_bebida(ua: float, reglas: dict) -> dict:
    """Agua de bebida del rebano en un dia de calor: los litros por 100 kg de agua_bovino_l_100kg (los mismos que usa
    ganado) sobre el peso de una UA. Va de la vaca seca o el toro a la lactante o el animal en crecimiento. Esa regla solo
    cubre maximas desde `con_tmax_c`; bajo ella el valor es una demanda maxima, no la del dia."""
    por_100kg = _r(reglas, "agua_bovino_l_100kg")
    kg = ua * _r(reglas, "pastoreo_ua")["peso_kg"] / 100.0
    return {"min_l_dia": round(kg * por_100kg["seca_o_toro"]),
            "max_l_dia": round(kg * max(por_100kg["crecimiento"], por_100kg["lactante"])),
            "con_tmax_c": por_100kg["tmax_umbral_c"]}


def plan_pastoreo(cabezas: dict, superficie_ha: float, pasto_kg_ms_ha: float | None, tasa: float | None,
                  reglas: dict, ocupacion_dias: int | None = None) -> dict:
    """El plan de rotacion de un rebano sobre `superficie_ha`. `pasto_kg_ms_ha`: lo que hay hoy (None: se usa la
    entrada de referencia). `tasa`: crecimiento kg MS/ha/dia (None o <=0: descanso por defecto de la regla).
    Nunca bloquea: lo que no cuadra sale en `avisos`."""
    ua = unidades_animal(cabezas, reglas)
    if ua["ua"] <= 0:
        raise ValueError("el rebano no tiene animales")
    pasto, lim = _r(reglas, "pastoreo_pasto"), _r(reglas, "pastoreo_limites")
    seg = segmento(ua["ua"], reglas)
    lo, hi = seg["ocupacion_dias"]
    ocup = int(ocupacion_dias) if ocupacion_dias else round((lo + hi) / 2)
    avisos: list[dict] = []
    if ocupacion_dias and not lo <= ocupacion_dias <= hi:
        avisos.append({"tipo": "ocupacion_fuera_de_rango", "rango": [lo, hi]})

    entrada, residuo = pasto["entrada_kg_ms_ha"], pasto["residuo_kg_ms_ha"]
    disponible = entrada if pasto_kg_ms_ha is None else pasto_kg_ms_ha
    utilizable = disponible - residuo
    consumo = consumo_ua_kg(reglas)
    demanda_dia = {"min": round(ua["ua"] * consumo["min"], 1), "max": round(ua["ua"] * consumo["max"], 1)}

    if tasa and tasa > 0:
        descanso, metodo_descanso = math.ceil((entrada - residuo) / tasa), "tasa"
    else:
        descanso, metodo_descanso = pasto["descanso_defecto_dias"], "defecto"
    descanso = int(min(max(descanso, pasto["descanso_min_dias"]), pasto["descanso_max_dias"]))
    n_potreros = math.ceil(descanso / ocup) + 1

    area = None
    if utilizable <= 0:
        avisos.append({"tipo": "sin_pasto_utilizable", "pasto_kg_ms_ha": round(disponible), "residuo": residuo})
    else:
        # Se dimensiona con el consumo alto: mejor que sobre pasto a que el rebano baje del residuo.
        area = {"min": round(demanda_dia["min"] * ocup / utilizable, 2),
                "max": round(demanda_dia["max"] * ocup / utilizable, 2)}
        if area["max"] < lim["potrero_min_ha"]:
            # Potrero minimo: el rebano chico se queda mas dias en cada uno, y hacen falta menos potreros.
            ocup = max(1, math.floor(lim["potrero_min_ha"] * utilizable / demanda_dia["max"]))
            n_potreros = math.ceil(descanso / ocup) + 1
            area = {"min": lim["potrero_min_ha"], "max": lim["potrero_min_ha"]}
            avisos.append({"tipo": "potrero_bajo_minimo", "minimo_ha": lim["potrero_min_ha"],
                           "ocupacion_ajustada_dias": ocup})
        necesaria = round(area["max"] * n_potreros, 2)
        if necesaria > superficie_ha:
            # cuantas UA sostiene la superficie con este ciclo
            ua_max = superficie_ha / n_potreros * utilizable / (consumo["max"] * ocup)
            avisos.append({"tipo": "superficie_insuficiente", "necesaria_ha": necesaria,
                           "ua_sostenibles": round(ua_max, 1)})
    if ua["ua"] > lim["ua_max"] or superficie_ha > lim["ha_max"]:
        avisos.append({"tipo": "dividir_rebano", "ua_max": lim["ua_max"], "ha_max": lim["ha_max"]})

    return {"ua": ua, **seg, "ocupacion_elegida_dias": ocup, "consumo_ms_kg_ua_dia": consumo,
            "demanda_ms_kg_dia": demanda_dia, "pasto_kg_ms_ha": round(disponible),
            "pasto_medido": pasto_kg_ms_ha is not None, "residuo_kg_ms_ha": residuo,
            "tasa_crecimiento_kg_ms_ha_dia": tasa, "descanso_dias": descanso, "descanso_metodo": metodo_descanso,
            "n_potreros": n_potreros, "area_potrero_ha": area, "superficie_ha": round(superficie_ha, 2),
            "agua_bebida": agua_bebida(ua["ua"], reglas), "avisos": avisos}
