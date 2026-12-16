"""Ventana de siembra de una especie anual segun el clima historico del propio predio.

La fecha fija de rasgos_rotacion_especie (papa 15-oct, ajo 15-abr, haba 15-may) es el calendario de un lugar. Aqui se
prueba cada semana del ano como fecha de siembra sobre cada ano de la historia del predio y se cuenta en cuantos anos
el ciclo se cumple. Un ano cuenta si, durante el ciclo completo:
  - la minima nunca llega a la temperatura letal de la especie (KTMP de EcoCrop);
  - las tres primeras semanas tienen una media de al menos la temperatura base (establecimiento);
  - al menos el 70 % de los dias tienen la media de 7 dias entre la base y la temperatura maxima de la especie.
La ventana son las fechas con confiabilidad de al menos 80 % de los anos; la mejor es la mitad de las de mayor valor.

Es un criterio de requisitos por especie (EcoCrop, opinion de expertos), no una simulacion fenologica: no sabe de
fotoperiodo, vernalizacion ni variedad, y toma el ciclo como el punto medio entre el minimo y el maximo publicados.
Sirve para saber si una fecha tiene sentido en el lugar, no para fijar el dia exacto. Informativo: no cambia el
ranking ni la rotacion, que siguen con la fecha fija de la especie."""
from __future__ import annotations

import numpy as np
import pandas as pd

ANIOS_MAX = 15              # ultimos anos con un ano siguiente completo que cuentan
ANIOS_MIN = 5               # con menos, no se calcula
PASO_DIAS = 7               # una fecha candidata por semana
CICLO_MAX_DIAS = 300        # un ciclo mas largo no es anual: no se modela
DIAS_ESTABLECIMIENTO = 21
FRACCION_DIAS_EN_RANGO = 0.7
CONFIABLE = 0.8             # fraccion de anos que debe cumplir una fecha para entrar en la ventana
ANIO_REFERENCIA = 2001      # sin 29 de febrero: solo pone nombre mes-dia a una posicion del ano


def _mes_dia(posicion: int) -> str:
    return (pd.Timestamp(ANIO_REFERENCIA, 1, 1) + pd.Timedelta(days=int(posicion))).strftime("%m-%d")


def _anios_con_siguiente(historia: dict[int, pd.DataFrame] | None) -> list[int]:
    """Anos completos cuyo ano siguiente tambien lo esta: un ciclo sembrado en octubre termina el ano que viene."""
    ok = {a for a, d in (historia or {}).items() if len(d) >= 365 and d[["tmin", "tmax"]].notna().all().all()}
    return sorted(a for a in ok if a + 1 in ok)[-ANIOS_MAX:]


def _suma_movil(valores: np.ndarray, inicios: np.ndarray, largo: int) -> np.ndarray:
    c = np.concatenate([[0.0], np.cumsum(valores)])
    return c[inicios + largo] - c[inicios]


def _cumple(historia: dict[int, pd.DataFrame], anios: list[int], inicios: np.ndarray, ciclo: int,
            tb: float | None, tc: float | None, letal: float | None) -> np.ndarray:
    """Fraccion de `anios` en que una siembra en cada posicion de `inicios` (dias desde el 1 de enero) cumple el ciclo."""
    aciertos = np.zeros(len(inicios))
    for a in anios:
        d = pd.concat([historia[a], historia[a + 1]])
        tmin, tmax = d["tmin"].to_numpy(float), d["tmax"].to_numpy(float)
        media = (tmin + tmax) / 2
        ok = np.ones(len(inicios), bool)
        if letal is not None:
            ok &= _suma_movil((tmin <= letal).astype(float), inicios, ciclo) == 0
        if tb is not None:
            ok &= _suma_movil(media, inicios, DIAS_ESTABLECIMIENTO) / DIAS_ESTABLECIMIENTO >= tb
            m7 = pd.Series(media).rolling(7, min_periods=1).mean().to_numpy()
            en_rango = m7 >= tb if tc is None else (m7 >= tb) & (m7 <= tc)
            ok &= _suma_movil(en_rango.astype(float), inicios, ciclo) / ciclo >= FRACCION_DIAS_EN_RANGO
        aciertos += ok
    return aciertos / len(anios)


def _tramos_circulares(en_ventana: np.ndarray) -> list[list[int]]:
    """Tramos de posiciones seguidas donde `en_ventana` es verdadero; el ultimo y el primero se unen si el ano se cierra."""
    n = len(en_ventana)
    if not en_ventana.any():
        return []
    if en_ventana.all():
        return [list(range(n))]
    tramos, actual = [], []
    for i in range(n):
        if en_ventana[i]:
            actual.append(i)
        elif actual:
            tramos.append(actual)
            actual = []
    if actual:
        tramos.append(actual)
    if len(tramos) > 1 and tramos[0][0] == 0 and tramos[-1][-1] == n - 1:
        tramos[0] = tramos.pop() + tramos[0]
    return tramos


def ventana_siembra(req: dict | None, historia: dict[int, pd.DataFrame] | None,
                    fija: tuple[int, int] | None = None) -> dict:
    """req: fila de requisitos_especie (tb, tc, temperatura_letal, ciclo_min_dias, ciclo_max_dias). historia: {ano:
    DataFrame(tmin, tmax)} de repositorio_clima.leer_historia. fija: (mes, dia) de siembra por defecto de la especie, si
    la hay, para decir si cae dentro de la ventana del predio.

    Devuelve {estado, ...}: 'ok' (hay ventana), 'sin_ventana' (ninguna fecha cumple en el 80 % de los anos) o
    'no_modelado' con `motivo`. Nunca inventa una fecha: sin datos de la especie o del clima, no hay resultado."""
    if not req:
        return {"estado": "no_modelado", "motivo": "sin_requisitos"}
    cmin, cmax = req.get("ciclo_min_dias"), req.get("ciclo_max_dias")
    if not cmin:
        return {"estado": "no_modelado", "motivo": "sin_ciclo"}
    ciclo = round((cmin + cmax) / 2) if cmax and cmax >= cmin else int(cmin)
    if ciclo > CICLO_MAX_DIAS:
        return {"estado": "no_modelado", "motivo": "ciclo_largo", "ciclo_dias": ciclo}
    tb, tc, letal = req.get("tb"), req.get("tc"), req.get("temperatura_letal")
    if tb is None and letal is None:
        return {"estado": "no_modelado", "motivo": "sin_temperaturas", "ciclo_dias": ciclo}
    anios = _anios_con_siguiente(historia)
    if len(anios) < ANIOS_MIN:
        return {"estado": "no_modelado", "motivo": "sin_historia", "ciclo_dias": ciclo}

    inicios = np.arange(0, 365, PASO_DIAS)
    confiabilidad = _cumple(historia, anios, inicios, ciclo, tb, tc, letal)
    resultado = {"ciclo_dias": ciclo, "anios": len(anios), "periodo": [anios[0], anios[-1] + 1],
                 "confianza": "media" if tb is not None and letal is not None else "baja"}
    if fija and fija[0] and fija[1]:
        try:
            posicion = (pd.Timestamp(ANIO_REFERENCIA, fija[0], fija[1]) - pd.Timestamp(ANIO_REFERENCIA, 1, 1)).days
        except ValueError:
            posicion = None
        if posicion is not None:
            valor = float(_cumple(historia, anios, np.array([posicion]), ciclo, tb, tc, letal)[0])
            resultado["fija"] = {"fecha": f"{fija[0]:02d}-{fija[1]:02d}", "confiabilidad": round(valor, 2),
                                 "dentro": valor >= CONFIABLE}

    tramos = _tramos_circulares(confiabilidad >= CONFIABLE)
    if not tramos:
        return {**resultado, "estado": "sin_ventana", "mejor_confiabilidad": round(float(confiabilidad.max()), 2)}
    tramo = max(tramos, key=len)
    tope = confiabilidad[tramo].max()
    todo_el_ano = len(tramo) == len(inicios)
    mejores = [i for i in tramo if confiabilidad[i] >= tope - 1e-9]
    # Si cualquier semana sirve, el clima no ordena las fechas: una "mejor" seria un numero sin sentido.
    mejor = None if todo_el_ano else _mes_dia(inicios[mejores[len(mejores) // 2]])
    return {**resultado, "estado": "ok",
            "ventana": {"inicio": None if todo_el_ano else _mes_dia(inicios[tramo[0]]),
                        "fin": None if todo_el_ano else _mes_dia(inicios[tramo[-1]]),
                        "mejor": mejor, "confiabilidad": round(float(tope), 2), "todo_el_ano": todo_el_ano}}
