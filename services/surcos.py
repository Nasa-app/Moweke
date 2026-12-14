"""
Riego por surcos sin estanque -- el agua llega por canal y se reparte en grupos de surcos.

  n de surcos         = ancho regado / distancia entre surcos (ancho = superficie / largo del surco)
  surcos a la vez     = caudal del canal / caudal por surco
  grupos              = n de surcos / surcos a la vez
  horas por grupo     = lamina bruta x largo x distancia / caudal por surco
  rotacion            = canal comun que pasa de grupo en grupo cada dia habil; la lluvia se descuenta por grupo y su
                        exceso se saca por el mismo canal (desague)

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


SALTO_FRACCION_RAW = 0.3     # un grupo con menos deficit que esto (fraccion de RAW) se salta: la lluvia ya lo cubrio


def _rangos(grupos: list[int]) -> str:
    """[1, 2, 3, 7, 8] -> '1–3, 7–8'."""
    partes, ini = [], None
    for i, g in enumerate(grupos):
        ini = g if ini is None else ini
        if i + 1 == len(grupos) or grupos[i + 1] != g + 1:
            partes.append(str(ini) if ini == g else f"{ini}–{g}")
            ini = None
    return ", ".join(partes)


def rotacion(etc: pd.Series, lluvia: pd.Series, dr0_mm: float, taw_mm: float, raw_mm: float, dim: dict,
             horas_dia: float, dias_semana: int, eficiencia: float, superficie_m2: float) -> dict:
    """Canal comun que va pasando de grupo en grupo, dia a dia, en las horas habiles.

    Cada grupo lleva su balance (ETc menos la lluvia que cabe en su zona de raices). Al llegar su turno se le repone
    el deficit (bruto, con la eficiencia); si es menor que SALTO_FRACCION_RAW x RAW se salta y el agua pasa al
    siguiente. Un grupo que pasa RAW antes de su turno sufre: se avisa. La lluvia que no cabe en el suelo es exceso:
    hay que sacarla, y el canal principal hace de desague (horas = volumen / caudal del canal). Un grupo se riega
    cuando no aguanta hasta su proximo turno (RAW - ETc x dias del ciclo), nunca con menos de SALTO_FRACCION_RAW."""
    g_total, a_la_vez = dim["grupos"], dim["surcos_a_la_vez"]
    area_grupo = superficie_m2 / g_total
    canal_m3_h = dim["caudal_canal_l_s"] * 3.6
    dr = [float(dr0_mm)] * g_total
    turno, dias, estres = 0, [], {}
    # Cuantos dias tarda el canal en volver a un grupo regando laminas de RAW: un grupo se riega si no aguanta hasta
    # su proximo turno; si aguanta, se salta y el canal avanza.
    h_raw = horas_por_grupo(raw_mm / eficiencia, dim["largo_m"], dim["distancia_m"], dim["caudal_surco_l_s"])
    por_dia = max(1, math.floor(horas_dia / h_raw)) if h_raw > 0 else g_total
    ciclo = math.ceil(g_total / por_dia) * 7 / dias_semana
    for fecha in etc.index:
        p = float(lluvia.get(fecha, 0.0) or 0.0)
        e = float(etc.loc[fecha])
        exceso = 0.0
        for g in range(g_total):
            entra = min(p, dr[g])
            exceso += (p - entra) / g_total
            dr[g] = min(taw_mm, dr[g] - entra + e)
            if dr[g] > raw_mm:
                estres.setdefault(g + 1, fecha.date().isoformat())
        regados, saltados, horas = [], [], 0.0
        if fecha.day_of_week < dias_semana:
            revisados = 0
            while revisados < g_total:
                g = turno
                if dr[g] < max(SALTO_FRACCION_RAW * raw_mm, raw_mm - e * ciclo):
                    saltados.append(g + 1)
                else:
                    mm = dr[g] / eficiencia
                    h = horas_por_grupo(mm, dim["largo_m"], dim["distancia_m"], dim["caudal_surco_l_s"])
                    if horas + h > horas_dia and regados:
                        break                          # no cabe hoy: sigue manana desde este grupo
                    regados.append({"grupo": g + 1, "mm": round(mm), "horas": round(h, 2)})
                    horas += h
                    dr[g] = 0.0
                turno = (turno + 1) % g_total
                revisados += 1
        exceso_m3 = exceso * superficie_m2 / 1000.0
        dias.append({"fecha": fecha.date().isoformat(), "habil": fecha.day_of_week < dias_semana,
                     "lluvia_mm": round(p, 1), "grupos": [r["grupo"] for r in regados],
                     "texto_grupos": _rangos(sorted(r["grupo"] for r in regados)), "regados": regados,
                     "saltados": saltados, "horas": round(horas, 1),
                     "exceso_mm": round(exceso, 1), "exceso_m3": round(exceso_m3),
                     "horas_desague": round(exceso_m3 / canal_m3_h, 1) if exceso_m3 >= 1 and canal_m3_h > 0 else 0.0})
    semanas: dict[str, dict] = {}
    for d in dias:
        f = pd.Timestamp(d["fecha"])
        lunes = (f - pd.Timedelta(days=f.day_of_week)).date().isoformat()
        s = semanas.setdefault(lunes, {"semana": lunes, "dias": [], "horas": 0.0, "exceso_m3": 0})
        s["dias"].append(d)
        s["horas"] = round(s["horas"] + d["horas"], 1)
        s["exceso_m3"] += d["exceso_m3"]
    avisos = [{"tipo": "grupo_sufre", "grupo": g, "fecha": f} for g, f in sorted(estres.items())]
    return {"semanas": [semanas[k] for k in sorted(semanas)], "area_grupo_m2": round(area_grupo),
            "salto_fraccion_raw": SALTO_FRACCION_RAW, "avisos_rotacion": avisos}
