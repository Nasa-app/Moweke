"""
Riego por surcos sin estanque -- el agua llega por canal y se reparte en grupos de surcos.

  n de surcos         = ancho regado / distancia entre surcos (ancho = superficie / largo del surco)
  surcos a la vez     = caudal del canal / caudal por surco
  grupos              = n de surcos / surcos a la vez
  horas por grupo     = lamina bruta x largo x distancia / caudal por surco
  programa            = los grupos repartidos en las horas habiles de cada dia habil, desde la fecha del riego

El caudal por surco se limita al maximo no erosivo de Criddle (0,63 / pendiente %, L/s; FAO) si se da la pendiente.
Supone canal continuo durante las horas habiles y riego que infiltra parejo a lo largo del surco (no modela avance ni
escurrimiento al pie): es una estimacion para organizar la jornada.
"""
from __future__ import annotations

import math

import pandas as pd

DISTANCIA_DEFECTO_M = 0.7
CAUDAL_SURCO_DEFECTO_L_S = 1.0
CRIDDLE_C = 0.63


def caudal_por_surco(caudal_l_s: float | None, pendiente_pct: float | None) -> dict:
    q = caudal_l_s or CAUDAL_SURCO_DEFECTO_L_S
    if pendiente_pct and pendiente_pct > 0:
        maximo = CRIDDLE_C / pendiente_pct
        if q > maximo:
            return {"l_s": round(maximo, 2), "limitado_por_pendiente": True}
    return {"l_s": q, "limitado_por_pendiente": False}


def dimensionar(superficie_m2: float, caudal_canal_l_s: float, largo_m: float | None = None,
                distancia_m: float | None = None, caudal_surco_l_s: float | None = None,
                pendiente_pct: float | None = None) -> dict:
    """Surcos, cuantos a la vez y cuantos grupos. Sin largo, el de un predio cuadrado."""
    largo = largo_m or math.sqrt(superficie_m2)
    distancia = distancia_m or DISTANCIA_DEFECTO_M
    q = caudal_por_surco(caudal_surco_l_s, pendiente_pct)
    n = max(1, math.ceil(superficie_m2 / largo / distancia))
    a_la_vez = min(n, math.floor(caudal_canal_l_s / q["l_s"]))
    avisos = []
    if a_la_vez < 1:
        avisos.append({"tipo": "canal_menor_que_un_surco", "caudal_canal_l_s": caudal_canal_l_s, "caudal_surco_l_s": q["l_s"]})
        a_la_vez = 1
    if q["limitado_por_pendiente"]:
        avisos.append({"tipo": "caudal_limitado_por_pendiente", "caudal_surco_l_s": q["l_s"]})
    return {"largo_m": round(largo, 1), "distancia_m": distancia, "caudal_surco_l_s": q["l_s"],
            "caudal_canal_l_s": caudal_canal_l_s, "n_surcos": n, "surcos_a_la_vez": a_la_vez,
            "grupos": math.ceil(n / a_la_vez), "avisos": avisos}


def horas_por_grupo(lamina_bruta_mm: float, largo_m: float, distancia_m: float, caudal_surco_l_s: float) -> float:
    """1 mm = 1 L/m2: litros de un surco / caudal del surco, en horas."""
    return lamina_bruta_mm * largo_m * distancia_m / caudal_surco_l_s / 3600.0


def programar(fecha, grupos: int, horas_grupo: float, horas_dia: float, dias_semana: int) -> dict:
    """Reparte los grupos en dias habiles desde `fecha` (lunes a sabado con 6, lunes a viernes con 5...). Un grupo no
    se corta entre dias: si no cabe en la jornada, se le da el dia entero y se avisa."""
    dia = pd.Timestamp(fecha).normalize()
    por_dia = max(1, math.floor(horas_dia / horas_grupo)) if horas_grupo > 0 else grupos
    dias, siguiente = [], 1
    while siguiente <= grupos:
        if dia.day_of_week < dias_semana:
            hasta = min(grupos, siguiente + por_dia - 1)
            dias.append({"fecha": dia.date().isoformat(), "grupos": [siguiente, hasta],
                         "horas": round((hasta - siguiente + 1) * horas_grupo, 1)})
            siguiente = hasta + 1
        dia += pd.Timedelta(days=1)
    return {"grupos_por_dia": por_dia, "horas_grupo": round(horas_grupo, 2),
            "grupo_excede_jornada": horas_grupo > horas_dia, "dias": dias,
            "termina": dias[-1]["fecha"] if dias else None}


def programa_semanal(riegos: list[dict], dim: dict, horas_dia: float, dias_semana: int) -> dict:
    """Para cada riego del calendario [{fecha, bruta_mm}], su programa de grupos; agrupado por semana (lunes) de los
    dias en que se riega. Marca el riego que no termina antes del siguiente."""
    programas = []
    for i, r in enumerate(riegos):
        h = horas_por_grupo(r["bruta_mm"], dim["largo_m"], dim["distancia_m"], dim["caudal_surco_l_s"])
        p = programar(r["fecha"], dim["grupos"], h, horas_dia, dias_semana)
        siguiente = riegos[i + 1]["fecha"] if i + 1 < len(riegos) else None
        p.update(riego=r["fecha"], bruta_mm=r["bruta_mm"], no_alcanza=bool(siguiente and p["termina"] >= siguiente))
        programas.append(p)
    semanas: dict[str, dict] = {}
    for p in programas:
        for d in p["dias"]:
            lunes = (pd.Timestamp(d["fecha"]) - pd.Timedelta(days=pd.Timestamp(d["fecha"]).day_of_week)).date().isoformat()
            s = semanas.setdefault(lunes, {"semana": lunes, "dias": [], "horas": 0.0})
            s["dias"].append({**d, "riego": p["riego"]})
            s["horas"] = round(s["horas"] + d["horas"], 1)
    return {"semanas": [semanas[k] for k in sorted(semanas)], "programas": programas}
