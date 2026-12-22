"""
Ganado -- lo que el clima del predio le pide hoy a un lote: cuanto comen y beben, y cuando hay calor, frio o
esquila reciente que atender.

Son funciones puras sobre un lote y una serie diaria de clima; los numeros biologicos no estan aca sino en la tabla
`regla_ganado` (database/seed_ganado.sql), que llega como `reglas`: {clave: {valor, confianza, fuente}}. Cada alerta
nombra la regla que la origino, su confianza (C corroborada, U fuente unica, I inferida) y los datos que uso.

Lo que no se puede decir con un parametro verificado no se inventa: queda en `sin_parametro` y la app responde
"consultar" (al veterinario o a un extensionista). Todo es una estimacion para decidir el manejo del dia, no una
instruccion veterinaria. Los limites de las reglas estan en la `nota` de cada fila de regla_ganado.
"""
from __future__ import annotations

import math

import pandas as pd

MPH_POR_KMH = 0.621371
F_A_C = 5.0 / 9.0
ORDEN_SEVERIDAD = {"info": 0, "atencion": 1, "alta": 2, "critica": 3}
ORDEN_CONFIANZA = {"I": 0, "U": 1, "C": 2}


def thi(t_c: float, rh_pct: float) -> float:
    """Indice temperatura-humedad en grados F (NRC): T - 0,55 * (1 - HR) * (T - 58), con T en F y HR fraccion."""
    t_f = t_c * 1.8 + 32.0
    return t_f - 0.55 * (1.0 - rh_pct / 100.0) * (t_f - 58.0)


def temperatura_efectiva_c(t_c: float, viento_kmh: float, f_por_mph: float) -> float:
    """La temperatura que siente el animal: cada milla por hora de viento resta `f_por_mph` grados F (regla gruesa)."""
    return t_c - f_por_mph * viento_kmh * MPH_POR_KMH * F_A_C


def estacion(fecha, lat: float) -> str:
    """'verano' | 'otono' | 'invierno' | 'primavera' segun el mes y el hemisferio."""
    mes = pd.Timestamp(fecha).month
    if lat >= 0:
        mes = (mes + 5) % 12 + 1      # el invierno del norte (dic-feb) cae en el slot del sur (jun-ago)
    if mes in (12, 1, 2):
        return "verano"
    if mes in (3, 4, 5):
        return "otono"
    if mes in (6, 7, 8):
        return "invierno"
    return "primavera"


def _regla(reglas: dict, clave: str) -> dict | None:
    return reglas.get(clave)


def _citar(regla: dict, clave: str) -> dict:
    return {"regla": clave, "confianza": regla["confianza"], "fuente": regla["fuente"]}


def _menor_confianza(*letras: str) -> str:
    """Una alerta que junta varias reglas vale lo que la mas debil."""
    return min(letras, key=ORDEN_CONFIANZA.__getitem__)


def _numero(valor) -> float | None:
    if valor is None:
        return None
    valor = float(valor)
    return None if math.isnan(valor) else valor


def consumo_ms(lote: dict, reglas: dict) -> dict | None:
    """Materia seca que come el lote por dia, como rango (kg). None si no hay regla para la especie o categoria."""
    clave = "consumo_ms_" + lote["especie"]
    regla = _regla(reglas, clave)
    if regla is None:
        return None
    pct = regla["valor"].get("pct_pv") if lote["especie"] == "bovino" else regla["valor"].get(lote["categoria"])
    if not pct:
        return None
    kg_pv = lote["n_animales"] * lote["peso_prom_kg"]
    return {"min": round(kg_pv * pct[0] / 100, 1), "max": round(kg_pv * pct[1] / 100, 1),
            "pct_pv": [pct[0], pct[1]], **_citar(regla, clave)}


def agua_l_dia(lote: dict, tmax_c: float | None, reglas: dict) -> dict | None:
    """Agua que bebe el lote por dia (litros), como rango. En bovinos solo hay parametro para dias de calor fuerte
    (maxima igual o mayor al umbral de la regla); en ovinos, por categoria. None si no hay parametro."""
    clave = "agua_" + lote["especie"] + ("_l_100kg" if lote["especie"] == "bovino" else "_l_dia")
    regla = _regla(reglas, clave)
    if regla is None:
        return None
    if lote["especie"] == "bovino":
        tmax = _numero(tmax_c)
        por_100kg = regla["valor"].get(lote["categoria"])
        if tmax is None or por_100kg is None or tmax < regla["valor"]["tmax_umbral_c"]:
            return None
        litros = lote["n_animales"] * lote["peso_prom_kg"] / 100.0 * por_100kg
        return {"min": round(litros), "max": round(litros), **_citar(regla, clave)}
    rango = regla["valor"].get(lote["categoria"])
    if not rango:
        return None
    return {"min": round(lote["n_animales"] * rango[0]), "max": round(lote["n_animales"] * rango[1]),
            **_citar(regla, clave)}


def _agrupar(dias: list[dict], tipo: str, regla: dict, clave: str) -> list[dict]:
    """Junta los dias seguidos con el mismo tipo y severidad en una alerta: {tipo, severidad, primer_dia, ultimo_dia,
    valor (el extremo del tramo), valores (uno por dia, en orden), horizonte del primer dia, datos del dia extremo, regla, confianza, fuente}."""
    alertas: list[dict] = []
    grupo: list[dict] = []

    def cerrar():
        if not grupo:
            return
        extremo = max(grupo, key=lambda d: d["valor"] if d["valor"] is not None else float("-inf"))
        alertas.append({"tipo": tipo, "severidad": grupo[0]["severidad"],
                        "primer_dia": grupo[0]["fecha"].date().isoformat(),
                        "ultimo_dia": grupo[-1]["fecha"].date().isoformat(),
                        "valor": extremo["valor"], "valores": [d["valor"] for d in grupo],
                        "horizonte": grupo[0]["horizonte"],
                        "datos": extremo["datos"], **_citar(regla, clave)})

    for d in sorted(dias, key=lambda d: d["fecha"]):
        if grupo and (d["fecha"] - grupo[-1]["fecha"] != pd.Timedelta(days=1) or d["severidad"] != grupo[0]["severidad"]):
            cerrar()
            grupo = []
        grupo.append(d)
    cerrar()
    return alertas


def _dia(fecha, fila, severidad: str, valor, datos: dict) -> dict:
    return {"fecha": fecha, "severidad": severidad, "valor": valor, "datos": datos,
            "horizonte": str(fila.get("horizonte", ""))}


def _calor_bovino(clima: pd.DataFrame, reglas: dict) -> list[dict]:
    clave = "calor_bovino_thi"
    regla = _regla(reglas, clave)
    if regla is None:
        return []
    u = regla["valor"]
    dias = []
    for fecha, fila in clima.iterrows():
        indice, fuente = _numero(fila.get("thi_max")), "horario"
        if indice is None and _numero(fila.get("tmax")) is not None and _numero(fila.get("rh")) is not None:
            # Sin el dato horario se aproxima con la humedad media del dia, que es mayor que la de la tarde: sobreestima.
            indice, fuente = thi(float(fila["tmax"]), float(fila["rh"])), "diario_aproximado"
        severidad = None
        if indice is not None:
            severidad = ("critica" if indice >= u["critica"] else "alta" if indice >= u["alta"]
                         else "atencion" if indice >= u["atencion"] else None)
        noche = _numero(fila.get("tmin"))
        motivo = "thi"
        if severidad is None and noche is not None and noche >= u["noche_calida_c"]:
            severidad, motivo = "atencion", "noche_calida"
        if severidad:
            dias.append(_dia(fecha, fila, severidad, None if indice is None else round(indice, 1),
                             {"thi": None if indice is None else round(indice, 1), "thi_fuente": fuente,
                              "tmax_c": _numero(fila.get("tmax")), "tmin_c": noche, "motivo": motivo}))
    return _agrupar(dias, "calor", regla, clave)


def _calor_ovino(clima: pd.DataFrame, reglas: dict) -> list[dict]:
    clave = "calor_ovino_tmax_c"
    regla = _regla(reglas, clave)
    if regla is None:
        return []
    u = regla["valor"]
    dias = []
    for fecha, fila in clima.iterrows():
        tmax = _numero(fila.get("tmax"))
        if tmax is None or tmax < u["atencion"]:
            continue
        dias.append(_dia(fecha, fila, "alta" if tmax >= u["alta"] else "atencion", round(tmax, 1),
                         {"tmax_c": round(tmax, 1)}))
    return _agrupar(dias, "calor", regla, clave)


def _frio_bovino(clima: pd.DataFrame, lat: float, reglas: dict) -> list[dict]:
    clave = "frio_bovino"
    regla, efectivo = _regla(reglas, clave), _regla(reglas, "frio_efectivo")
    niveles, pelaje = _regla(reglas, "frio_niveles_energia_pct"), _regla(reglas, "pelaje_mojado_lluvia_mm")
    if None in (regla, efectivo, niveles, pelaje):
        return []
    u = regla["valor"]
    dias = []
    for fecha, fila in clima.iterrows():
        tmin, tmax = _numero(fila.get("tmin")), _numero(fila.get("tmax"))
        if tmin is None:
            continue
        # La energia extra se gasta las 24 horas: se mide con la temperatura media del dia, no con la minima de la
        # madrugada (que en el sur de Chile en verano ya daria "alta" con 9 C de minima). Sin maxima, la minima.
        temperatura = tmin if tmax is None else (tmin + tmax) / 2.0
        viento = _numero(fila.get("viento_medio_kmh"))
        mojado = (_numero(fila.get("lluvia")) or 0.0) >= pelaje["valor"]["mm"]
        lct = u["lct_mojado_c"] if mojado else u["lct_seco_por_estacion_c"][estacion(fecha, lat)]
        tef = temperatura_efectiva_c(temperatura, viento or 0.0, efectivo["valor"]["f_por_mph"])
        if tef >= lct:
            continue
        extra = u["energia_pct_por_c"]["mojado" if mojado else "seco"] * (lct - tef)
        n = niveles["valor"]
        severidad = "alta" if extra >= n["alta"] else "atencion" if extra >= n["atencion"] else "info"
        dias.append(_dia(fecha, fila, severidad, round(extra, 1),
                         {"energia_extra_pct": round(extra, 1), "temperatura_efectiva_c": round(tef, 1),
                          "lct_c": lct, "pelaje_mojado": mojado, "temperatura_media_c": round(temperatura, 1),
                          "viento_medio_kmh": viento, "cc_minima": u["cc_minima"]}))
    alertas = _agrupar(dias, "frio", regla, clave)
    for a in alertas:
        a["confianza"] = _menor_confianza(a["confianza"], efectivo["confianza"])
    return alertas


def _post_esquila(lote: dict, clima: pd.DataFrame, reglas: dict) -> list[dict]:
    clave = "post_esquila_energia"
    regla, disparadores = _regla(reglas, clave), _regla(reglas, "post_esquila_disparadores")
    if regla is None or disparadores is None or not lote.get("fecha_esquila"):
        return []
    esquila = pd.Timestamp(lote["fecha_esquila"])
    d = disparadores["valor"]
    dias = []
    for fecha, fila in clima.iterrows():
        desde = (fecha - esquila).days
        if not 0 <= desde <= regla["valor"]["dias"]:
            continue
        tmin, lluvia, viento = (_numero(fila.get(c)) for c in ("tmin", "lluvia", "viento_max_kmh"))
        motivos = [m for m, activo in (("frio", tmin is not None and tmin <= d["tmin_c"]),
                                       ("lluvia", lluvia is not None and lluvia >= d["lluvia_mm"]),
                                       ("viento", viento is not None and viento >= d["viento_max_kmh"])) if activo]
        if motivos:
            dias.append(_dia(fecha, fila, "atencion", float(regla["valor"]["energia_extra_pct"]),
                             {"dias_desde_esquila": desde, "motivos": motivos, "tmin_c": tmin, "lluvia_mm": lluvia,
                              "viento_max_kmh": viento}))
    alertas = _agrupar(dias, "post_esquila", regla, clave)
    for a in alertas:
        a["confianza"] = _menor_confianza(a["confianza"], disparadores["confianza"])
    return alertas


def evaluar_lote(lote: dict, clima: pd.DataFrame, hoy, lat: float, reglas: dict) -> dict:
    """lote: {especie, categoria, n_animales, peso_prom_kg, fecha_esquila}. clima: un dia por fila (indice de fechas)
    con tmin, tmax, lluvia, rh y, si las hay, thi_max, viento_medio_kmh, viento_max_kmh y horizonte. Mira de `hoy`
    hacia adelante. Devuelve consumo y agua del dia, las alertas (de mayor a menor severidad) y `sin_parametro`:
    lo que el motor no puede estimar con una regla verificada."""
    clima = clima.sort_index()
    futuro = clima[clima.index >= pd.Timestamp(hoy)]
    fila_hoy = futuro.iloc[0] if len(futuro) and futuro.index[0] == pd.Timestamp(hoy) else None
    tmax_hoy = None if fila_hoy is None else _numero(fila_hoy.get("tmax"))

    consumo = consumo_ms(lote, reglas)
    agua = agua_l_dia(lote, tmax_hoy, reglas)
    sin_parametro: list[str] = []
    if consumo is None:
        sin_parametro.append("consumo_ms")
    if agua is None:
        if lote["especie"] == "bovino":
            sin_parametro.append("agua_bovino_bajo_umbral" if tmax_hoy is not None else "agua_sin_clima")
        else:
            sin_parametro.append("agua_ovino_" + lote["categoria"])

    if lote["especie"] == "bovino":
        alertas = _calor_bovino(futuro, reglas) + _frio_bovino(futuro, lat, reglas)
    else:
        alertas = _calor_ovino(futuro, reglas) + _post_esquila(lote, futuro, reglas)
        sin_parametro.append("frio_ovino")
    alertas.sort(key=lambda a: (-ORDEN_SEVERIDAD[a["severidad"]], a["primer_dia"]))
    return {"dia_evaluado": pd.Timestamp(hoy).date().isoformat(), "consumo_ms_kg_dia": consumo,
            "agua_l_dia": agua, "alertas": alertas, "sin_parametro": sin_parametro}
