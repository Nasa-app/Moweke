"""Vocacion productiva del predio: para que sirve este terreno, en cuatro notas (cultivos, frutales, bosque y ganado).

No calcula nada nuevo: junta la aptitud de cada especie (catalogo_especies / multianual) y el crecimiento del pasto
(motor_pastoreo). La regla, acordada con producto (docs: "Regla para la nota de cada vocacion del terreno"):

- Cultivos, frutales y bosque: promedio del puntaje de las 3 mejores especies aptas de la vocacion. Si hay menos de 3,
  las que faltan cuentan como 0. El promedio se pasa a nivel con los cortes de `regla_vocacion`.
- Ganado: dos partes y manda la mas baja. Forrajeras con la misma regla, y la carga del pasto del predio: el
  crecimiento de un ano tipico (tasa por temperatura y agua del suelo) x la parte que se puede comer, sobre el consumo
  anual de una unidad animal.
- Que la frena: el factor limitante que mas se repite entre las 3 especies. Que la subiria: el nivel con riego, si sube.

Los cortes son valores de partida sin validacion agronomica: toda nota sale con confianza 'aproximada'.
"""
from collections import Counter

import pandas as pd

import services.motor_pastoreo as motor_pastoreo

VOCACIONES = {
    "cultivos": frozenset({"vegetables", "roots/tubers", "pulses (grain legumes)", "cereals & pseudocereals"}),
    "frutales": frozenset({"fruits & nuts"}),
    "bosque": frozenset({"forest/wood"}),
    "ganado": frozenset({"forage/pasture"}),
}
TODAS_LAS_CATEGORIAS = frozenset().union(*VOCACIONES.values())
NIVELES = ("dificil", "regular", "bueno", "muy_bueno")
ESPECIES_POR_NOTA = 3
DIAS_MINIMOS = 300

# Valores de partida. Si la tabla regla_vocacion tiene la clave, manda la tabla.
CORTES_POR_DEFECTO = {
    "cortes_puntaje": [0.30, 0.50, 0.70],          # desde regular, bueno y muy bueno
    "cortes_ua_ha": [0.2, 0.5, 1.0],
    "utilizacion_pasto": 0.5,                      # parte del pasto que crece en el ano que el animal come
}


def nivel(valor: float | None, cortes: list[float]) -> str | None:
    if valor is None:
        return None
    return NIVELES[sum(1 for c in cortes if valor >= c)]


def _de_la_vocacion(ranking: list[dict], categorias: frozenset) -> list[dict]:
    return [r for r in ranking if set(r.get("categorias") or []) & categorias]


def mejores(ranking: list[dict], categorias: frozenset, n: int = ESPECIES_POR_NOTA) -> list[dict]:
    """Las n especies aptas de la vocacion con mayor puntaje. El ranking ya viene ordenado de mayor a menor."""
    return [r for r in _de_la_vocacion(ranking, categorias) if r.get("apta") and r.get("puntaje") is not None][:n]


def puntaje_vocacion(top: list[dict], n: int = ESPECIES_POR_NOTA) -> float:
    return round(sum(r["puntaje"] for r in top) / n, 3)


def limitante(top: list[dict]) -> str | None:
    factores = [r.get("factor_limitante") for r in top if r.get("factor_limitante")]
    return Counter(factores).most_common(1)[0][0] if factores else None


def nota_por_especies(ranking: list[dict], ranking_riego: list[dict] | None, categorias: frozenset,
                      cortes: list[float]) -> dict:
    top = mejores(ranking, categorias)
    puntaje = puntaje_vocacion(top)
    nota = {
        "nivel": nivel(puntaje, cortes), "puntaje": puntaje,
        "especies": [r["especie"] for r in top], "frena": limitante(top),
        "evaluadas": len(_de_la_vocacion(ranking, categorias)),
        "nivel_con_riego": None,
    }
    if ranking_riego is not None:
        con_riego = nivel(puntaje_vocacion(mejores(ranking_riego, categorias)), cortes)
        if NIVELES.index(con_riego) > NIVELES.index(nota["nivel"]):
            nota["nivel_con_riego"] = con_riego
    return nota


def produccion_pasto_anual(clima: pd.DataFrame | None, ks: pd.Series | None, reglas: dict) -> float | None:
    """kg MS/ha que crece la pradera en un ano: la tasa por temperatura y agua del suelo de cada dia de la ventana de
    doce meses del clima del predio, llevada a 365 dias. Con menos de DIAS_MINIMOS con dato, None."""
    if clima is None:
        return None
    ultimo = clima.tail(365)
    tmedia = ((ultimo["tmin"].astype(float) + ultimo["tmax"].astype(float)) / 2).dropna()
    if len(tmedia) < DIAS_MINIMOS:
        return None
    agua = ks.reindex(tmedia.index).fillna(1.0) if ks is not None else pd.Series(1.0, index=tmedia.index)
    total = sum(motor_pastoreo.tasa_modelo(t, k, reglas) for t, k in zip(tmedia, agua))
    return round(float(total) * 365 / len(tmedia), 0)


def carga_ua_ha(produccion_kg_ha: float | None, reglas: dict, utilizacion: float) -> float | None:
    """Unidades animal por hectarea que sostiene ese pasto todo el ano, con el consumo medio de una UA."""
    if produccion_kg_ha is None:
        return None
    consumo = motor_pastoreo.consumo_ua_kg(reglas)
    anual = (consumo["min"] + consumo["max"]) / 2 * 365
    return round(produccion_kg_ha * utilizacion / anual, 2) if anual > 0 else None


def nota_ganado(ranking: list[dict], ranking_riego: list[dict] | None, ua_ha: float | None,
                hectareas: float | None, cortes: dict) -> dict:
    forraje = nota_por_especies(ranking, ranking_riego, VOCACIONES["ganado"], cortes["cortes_puntaje"])
    nivel_pasto = nivel(ua_ha, cortes["cortes_ua_ha"])
    niveles = [n for n in (forraje["nivel"], nivel_pasto) if n is not None]
    final = min(niveles, key=NIVELES.index)
    frena = "pasto" if nivel_pasto is not None and NIVELES.index(nivel_pasto) < NIVELES.index(forraje["nivel"]) \
        else forraje["frena"]
    return {**forraje, "nivel": final, "frena": frena, "nivel_forraje": forraje["nivel"], "nivel_pasto": nivel_pasto,
            "ua_ha": ua_ha,
            "animales": None if ua_ha is None or not hectareas else int(ua_ha * hectareas)}


def vocaciones(ranking: list[dict], ranking_riego: list[dict] | None, ua_ha: float | None,
               hectareas: float | None, cortes: dict, faltan: list[str]) -> dict:
    """Las cuatro notas, ordenadas de la mejor a la peor. Con datos del sitio faltantes, la nota igual sale pero
    `confianza` lo dice: 'falta_informacion' en vez de 'aproximada'."""
    notas = {v: nota_por_especies(ranking, ranking_riego, VOCACIONES[v], cortes["cortes_puntaje"])
             for v in ("cultivos", "frutales", "bosque")}
    notas["ganado"] = nota_ganado(ranking, ranking_riego, ua_ha, hectareas, cortes)
    confianza = "falta_informacion" if faltan else "aproximada"
    lista = [{"vocacion": v, **n, "confianza": confianza} for v, n in notas.items()]
    lista.sort(key=lambda n: (NIVELES.index(n["nivel"]), n["puntaje"]), reverse=True)
    return {"vocaciones": lista, "faltan": faltan}
