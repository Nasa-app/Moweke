"""Cambios fuertes de clima en el predio, mirando de hoy hacia adelante (pronostico incluido).

Es independiente del cultivo: avisa que el tiempo va a cambiar o a ser extremo, no que algo se dañe (eso lo dicen
los eventos de dano de la fenologia). Calor, lluvia fuerte y salto brusco se miden contra la historia del propio
predio (`umbrales_locales`: percentiles de los ultimos anos, con un piso fisico); la helada es 0 C en todas partes.
Sin historia suficiente quedan los valores por defecto de abajo, que son una referencia para el sur de Chile y no
estan calibrados con las tolerancias de cada especie.

Cada alerta junta los dias seguidos con la misma condicion: {tipo, primer_dia, ultimo_dia, valor, horizonte}.
`valor` es el extremo del tramo (minima mas baja, maxima mas alta, lluvia mas fuerte o el salto mayor entre dos dias)."""
from __future__ import annotations

import pandas as pd

HELADA_C = 0.0              # minima igual o menor: helada
HELADA_FUERTE_C = -3.0      # minima igual o menor: helada fuerte
CALOR_C = 27.0              # maxima igual o mayor: calor fuerte para el sur de Chile
SALTO_C = 7.0               # cambio de la maxima de un dia al siguiente: calentamiento o enfriamiento brusco
LLUVIA_FUERTE_MM = 30.0     # lluvia de un dia igual o mayor

# Umbrales locales: percentil de la historia del predio y piso por debajo del cual no se avisa, porque el extremo
# local de un lugar templado o seco puede ser un dia comun para un cultivo o un animal. Percentiles tipo ETCCDI
# (TX95p, R95p de dias lluviosos); el salto usa el valor absoluto del cambio diario de la maxima.
ANIOS_UMBRALES = 15         # ultimos anos completos de la historia que cuentan
MIN_ANIOS_UMBRALES = 5      # con menos, se usan los valores por defecto
PCT_CALOR, PCT_LLUVIA, PCT_SALTO = 95, 95, 99
CALOR_PISO_C = 25.0
LLUVIA_PISO_MM = 10.0
SALTO_PISO_C = 5.0
DIA_LLUVIOSO_MM = 1.0

TIPOS = ("helada", "calor", "lluvia_fuerte", "calentamiento_brusco", "enfriamiento_brusco")


def umbrales_defecto() -> dict:
    return {"origen": "defecto", "anios": 0, "calor_c": CALOR_C, "lluvia_fuerte_mm": LLUVIA_FUERTE_MM, "salto_c": SALTO_C}


def umbrales_locales(historia: dict[int, pd.DataFrame] | None) -> dict:
    """Umbrales de calor, lluvia fuerte y salto brusco desde la historia diaria del predio ({ano: DataFrame con tmin,
    tmax, lluvia}; ver repositorio_clima.leer_historia). Usa los ultimos ANIOS_UMBRALES anos completos; con menos de
    MIN_ANIOS_UMBRALES devuelve los valores por defecto. Cada umbral nunca baja de su piso."""
    completos = sorted(a for a, d in (historia or {}).items() if len(d) >= 365 and d[["tmax", "lluvia"]].notna().all().all())
    anios = completos[-ANIOS_UMBRALES:]
    if len(anios) < MIN_ANIOS_UMBRALES:
        return umbrales_defecto()
    tmax = pd.concat([historia[a]["tmax"] for a in anios])
    lluvia = pd.concat([historia[a]["lluvia"] for a in anios])
    saltos = pd.concat([historia[a]["tmax"].diff().abs() for a in anios]).dropna()
    lluviosos = lluvia[lluvia >= DIA_LLUVIOSO_MM]
    medio = lambda x: round(float(x) * 2) / 2
    return {"origen": "local", "anios": len(anios), "periodo": [anios[0], anios[-1]],
            "calor_c": max(CALOR_PISO_C, medio(tmax.quantile(PCT_CALOR / 100))),
            "lluvia_fuerte_mm": max(LLUVIA_PISO_MM, round(float(lluviosos.quantile(PCT_LLUVIA / 100))) if len(lluviosos) else LLUVIA_FUERTE_MM),
            "salto_c": max(SALTO_PISO_C, medio(saltos.quantile(PCT_SALTO / 100)))}


def _tramos(dias: pd.Series) -> list[tuple[pd.Timestamp, pd.Timestamp]]:
    """Los dias en que `dias` es verdadero, juntando los consecutivos en tramos (primero, ultimo)."""
    tramos: list[tuple[pd.Timestamp, pd.Timestamp]] = []
    for fecha in dias.index[dias.to_numpy(dtype=bool)]:
        if tramos and fecha - tramos[-1][1] == pd.Timedelta(days=1):
            tramos[-1] = (tramos[-1][0], fecha)
        else:
            tramos.append((fecha, fecha))
    return tramos


def cambios_fuertes(clima: pd.DataFrame, hoy: str, umbrales: dict | None = None) -> list[dict]:
    """`clima`: un dia por fila (indice de fechas) con tmin, tmax, lluvia y horizonte ('observado' | 'pronostico').
    Devuelve las alertas desde `hoy` (el dia anterior solo sirve para medir el salto de la maxima), ordenadas por
    fecha. Los dias sin dato no alertan. `umbrales`: los de `umbrales_locales`; sin ellos, los de `umbrales_defecto`."""
    u = umbrales or umbrales_defecto()
    if clima is None or clima.empty:
        return []
    clima = clima.sort_index()
    salto = clima["tmax"].diff()
    desde = pd.Timestamp(hoy)
    condiciones = {
        "helada": (clima["tmin"] <= HELADA_C, clima["tmin"], "min"),
        "calor": (clima["tmax"] >= u["calor_c"], clima["tmax"], "max"),
        "lluvia_fuerte": (clima["lluvia"] >= u["lluvia_fuerte_mm"], clima["lluvia"], "max"),
        "calentamiento_brusco": (salto >= u["salto_c"], salto, "max"),
        "enfriamiento_brusco": (salto <= -u["salto_c"], salto, "min"),
    }
    alertas = []
    for tipo, (cumple, medida, extremo) in condiciones.items():
        cumple = (cumple & (clima.index >= desde)).fillna(False)
        for primero, ultimo in _tramos(cumple):
            valores = medida.loc[primero:ultimo]
            alertas.append({
                "tipo": tipo,
                "primer_dia": primero.date().isoformat(), "ultimo_dia": ultimo.date().isoformat(),
                "valor": round(float(valores.min() if extremo == "min" else valores.max()), 1),
                "horizonte": str(clima.loc[primero, "horizonte"]),
                "fuerte": bool(tipo == "helada" and valores.min() <= HELADA_FUERTE_C),
            })
    return sorted(alertas, key=lambda a: (a["primer_dia"], a["tipo"]))
