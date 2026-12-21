"""
Pastoreo rotativo -- cuantos potreros, de que tamano y cuantos dias en cada uno, para un solo rebano.

Funciones puras. Los numeros viven en `regla_ganado` (database/seed_ganado.sql) y llegan como `reglas`:
equivalencias de unidad animal (UA), la curva NDVI -> pasto, el residuo, los segmentos, el agua de bebida y el
techo de la v1. El consumo sale de la misma regla por peso vivo que usa la tarjeta de ganado (consumo_ms_bovino),
aplicada al peso de una UA.

Pocos potreros permanentes, los que pide la primavera (el descanso mas corto), y franjas con cerco electrico dentro de
cada uno cuando el descanso se alarga. Asi el cerco fijo no cambia con la estacion y el rebano nunca se queda en un
mismo pedazo mas dias que la ocupacion maxima de su segmento: despues de eso se come el rebrote.

  descanso            = (pasto de entrada - residuo) / tasa de crecimiento, dentro del rango de INIA para la estacion
  n de potreros       = descanso de primavera / ocupacion maxima + 1
  dias en cada uno    = descanso / (n de potreros - 1)
  franjas por potrero = dias en cada uno / ocupacion maxima

El pasto sale del NDVI con una curva lineal calibrable: el NDVI se satura en praderas densas, asi que sobre ~0,8
subestima. La tasa de crecimiento es el cambio de pasto entre dos pasadas del satelite, llevada a los dias que
vienen con el deficit hidrico (Ks). Sin dos pasadas utiles se usa una tasa de modelo climatico (temperatura y Ks).
Es una estimacion para planificar, no una medicion: calibrar con un corte de pasto en terreno.
"""
from __future__ import annotations

import math

import numpy as np
import pandas as pd

ESTACIONES = ("primavera", "verano", "otono", "invierno")
# Valores de partida si la base todavia no tiene la regla (database/migracion_pastoreo_estacional.sql).
DESCANSO_POR_DEFECTO = {"primavera": [18, 21], "verano": [40, 40], "otono": [35, 35], "invierno": [50, 60]}
POTREROS_MIN, POTREROS_MAX = 2, 8      # 8: el piso del rango de 8 a 12 del NRCS; las franjas hacen el resto
USO_BAJO = 0.5                         # si el rebano come menos de esta parte del pasto, sobra para heno o ensilaje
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


def estacion(mes: int, lat: float) -> str:
    """Estacion del ano del mes (1-12) en el hemisferio de `lat`."""
    m = mes if lat < 0 else (mes + 5) % 12 + 1
    return "verano" if m in (12, 1, 2) else "otono" if m <= 5 else "invierno" if m <= 8 else "primavera"


def descanso_estacion(nombre: str, reglas: dict) -> list[int]:
    """[minimo, maximo] de dias de descanso de la pradera en esa estacion."""
    regla = reglas.get("pastoreo_descanso")
    return (regla["valor"] if regla else DESCANSO_POR_DEFECTO)[nombre]


def descanso_hoy(nombre: str, tasa: float | None, metodo: str, reglas: dict) -> tuple[int, str]:
    """(dias, metodo). Con crecimiento medido por satelite manda la medicion, entre el minimo de primavera y el maximo de
    invierno. Con el del modelo climatico, que no esta calibrado, no se sale del rango de la estacion. Sin tasa, el
    punto medio de la estacion."""
    lo, hi = descanso_estacion(nombre, reglas)
    if not tasa or tasa <= 0:
        return round((lo + hi) / 2), "estacion"
    pasto = _r(reglas, "pastoreo_pasto")
    if metodo == "satelite":
        lo, hi = descanso_estacion("primavera", reglas)[0], descanso_estacion("invierno", reglas)[1]
    dias = math.ceil((pasto["entrada_kg_ms_ha"] - pasto["residuo_kg_ms_ha"]) / tasa)
    return int(min(max(dias, lo), hi)), "tasa"


def n_potreros_permanentes(superficie_ha: float, ocupacion_max: int, reglas: dict) -> int:
    """Cuantos potreros con cerco fijo: los que pide el descanso de primavera, sin bajar del potrero minimo."""
    ideal = math.ceil(descanso_estacion("primavera", reglas)[1] / ocupacion_max) + 1
    caben = math.floor(superficie_ha / _r(reglas, "pastoreo_limites")["potrero_min_ha"] + 0.25)   # 1,9 ha da 4 de 0,48
    return max(POTREROS_MIN, min(ideal, POTREROS_MAX, caben))


def turno(descanso: int, ocupacion_max: int, areas: list[float]) -> list[dict]:
    """Dias del rebano en cada potrero, repartidos segun su area, y en cuantas franjas se divide para no pasar de
    `ocupacion_max` dias en ninguna."""
    ciclo = descanso * len(areas) / (len(areas) - 1)
    salida = []
    for a in areas:
        dias = ciclo * a / sum(areas)
        franjas = max(1, math.ceil(dias / ocupacion_max - 0.05))      # 7,2 dias no justifica otra franja
        salida.append({"dias": round(dias, 1), "franjas": franjas, "dias_por_franja": round(dias / franjas, 1)})
    return salida


def plan_pastoreo(cabezas: dict, superficie_ha: float, pasto_kg_ms_ha: float | None, tasa: float | None,
                  reglas: dict, estacion_hoy: str, metodo_tasa: str = "modelo_clima",
                  ocupacion_dias: int | None = None, n_potreros: int | None = None) -> dict:
    """El plan de rotacion de un rebano sobre `superficie_ha`. `pasto_kg_ms_ha`: lo que hay hoy (None: se usa la
    entrada de referencia). `tasa`: crecimiento kg MS/ha/dia y de donde salio. `ocupacion_dias`: maximo de dias en una
    franja (None: el del segmento). `n_potreros`: los que ya estan dibujados. Nunca bloquea: lo que no cuadra sale en
    `avisos`."""
    ua = unidades_animal(cabezas, reglas)
    if ua["ua"] <= 0:
        raise ValueError("el rebano no tiene animales")
    pasto, lim = _r(reglas, "pastoreo_pasto"), _r(reglas, "pastoreo_limites")
    seg = segmento(ua["ua"], reglas)
    lo, hi = seg["ocupacion_dias"]
    ocup = int(ocupacion_dias or hi)
    avisos: list[dict] = []
    if not lo <= ocup <= hi:
        avisos.append({"tipo": "ocupacion_fuera_de_rango", "rango": [lo, hi]})

    residuo = pasto["residuo_kg_ms_ha"]
    disponible = pasto["entrada_kg_ms_ha"] if pasto_kg_ms_ha is None else pasto_kg_ms_ha
    utilizable = disponible - residuo
    consumo = consumo_ua_kg(reglas)
    demanda_dia = {"min": round(ua["ua"] * consumo["min"], 1), "max": round(ua["ua"] * consumo["max"], 1)}

    descanso, metodo_descanso = descanso_hoy(estacion_hoy, tasa, metodo_tasa, reglas)
    n = max(POTREROS_MIN, n_potreros or n_potreros_permanentes(superficie_ha, ocup, reglas))
    potrero = superficie_ha / n
    t = turno(descanso, ocup, [potrero] * n)[0]
    if potrero < 0.9 * lim["potrero_min_ha"]:
        avisos.append({"tipo": "potrero_bajo_minimo", "minimo_ha": lim["potrero_min_ha"]})
    if utilizable <= 0:
        avisos.append({"tipo": "sin_pasto_utilizable", "pasto_kg_ms_ha": round(disponible), "residuo": residuo})
    else:
        # Lo que el rebano come en una vuelta completa, con el consumo alto: mejor que sobre a que baje del residuo.
        necesaria = demanda_dia["max"] * t["dias"] * n / utilizable
        if necesaria > superficie_ha:
            avisos.append({"tipo": "superficie_insuficiente", "necesaria_ha": round(necesaria, 2),
                           "ua_sostenibles": round(ua["ua"] * superficie_ha / necesaria, 1)})
        elif necesaria < USO_BAJO * superficie_ha:
            avisos.append({"tipo": "sobra_pasto", "necesaria_ha": round(necesaria, 2)})
    if ua["ua"] > lim["ua_max"] or superficie_ha > lim["ha_max"]:
        avisos.append({"tipo": "dividir_rebano", "ua_max": lim["ua_max"], "ha_max": lim["ha_max"]})

    return {"ua": ua, **seg, "ocupacion_max_dias": ocup, "consumo_ms_kg_ua_dia": consumo,
            "demanda_ms_kg_dia": demanda_dia, "pasto_kg_ms_ha": round(disponible),
            "pasto_medido": pasto_kg_ms_ha is not None, "residuo_kg_ms_ha": residuo,
            "tasa_crecimiento_kg_ms_ha_dia": tasa, "estacion": estacion_hoy, "descanso_dias": descanso,
            "descanso_metodo": metodo_descanso, "n_potreros": n, "potrero_ha": round(potrero, 2),
            "dias_por_potrero": t["dias"], "franjas_por_potrero": t["franjas"], "dias_por_franja": t["dias_por_franja"],
            "superficie_ha": round(superficie_ha, 2), "agua_bebida": agua_bebida(ua["ua"], reglas), "avisos": avisos}
