"""
Canal de desague -- el canal de tierra que saca del predio la lluvia de un dia fuerte, para cualquier forma de riego
(secano, canal o estanque).

  lluvia de diseno  = maximo diario que se supera en promedio 1 vez cada T anos (Gumbel sobre los maximos anuales
                      de la serie del predio, CR2MET)
  caudal            = C x lluvia de diseno x superficie / 24 h   (se evacua en un dia, criterio de drenaje agricola)
  seccion           = trapecio de tierra por Manning: Q = (1/n) A R^(2/3) S^(1/2), con fondo = altura de agua
                      (seccion eficiente), mas un borde libre

C (fraccion de la lluvia que escurre con el suelo saturado), n y el talud son criterio de diseno: viven aca como
constantes con nombre, no son medidos. Sobre el techo de la v1 (50 ha) calcula igual y avisa que conviene dividir
en sectores con su propio canal.
"""
from __future__ import annotations

import math

import numpy as np
import pandas as pd

PERIODO_RETORNO_ANOS = 10
MIN_ANOS = 2                  # lo que pide la cuenta: la desviacion de los maximos anuales necesita al menos dos
ANOS_RECOMENDADOS = 10        # bajo esto la lluvia de diseno es una estimacion gruesa y se avisa, pero se calcula
COEF_ESCORRENTIA = 0.6        # suelo saturado de invierno: escurre la mayor parte
MANNING_N_TIERRA = 0.03       # canal de tierra limpio
TALUD = 1.0                   # horizontal : vertical
BORDE_LIBRE_FRACCION = 0.2
BORDE_LIBRE_MIN_M = 0.10
FONDO_MIN_M = 0.30            # lo minimo que se excava con pala
VEL_MAX_TIERRA_M_S = 0.8      # sobre esto erosiona
VEL_MIN_M_S = 0.3             # bajo esto se embanca
PENDIENTE_DEFECTO_PCT = 0.3
HA_MAX_V1 = 50


def gumbel(maximos: np.ndarray, periodo: int = PERIODO_RETORNO_ANOS) -> float:
    """Valor de periodo de retorno T por momentos (Gumbel): media + K_T x desviacion."""
    k = -(math.sqrt(6) / math.pi) * (0.5772 + math.log(math.log(periodo / (periodo - 1))))
    return float(np.mean(maximos) + k * np.std(maximos, ddof=1))


def lluvia_diseno(historia: dict[int, pd.DataFrame], periodo: int = PERIODO_RETORNO_ANOS) -> dict:
    """Maximo diario de cada ano completo de la serie y su valor de T anos."""
    maximos = {a: float(d["lluvia"].max()) for a, d in historia.items() if len(d) >= 365 and d["lluvia"].notna().all()}
    if len(maximos) < MIN_ANOS:
        return {"disponible": False, "motivo": "pocos_anios", "anios": len(maximos), "minimo": MIN_ANOS}
    valores = np.array(list(maximos.values()))
    ano_max = max(maximos, key=maximos.get)
    return {"disponible": True, "periodo_anos": periodo, "mm": round(gumbel(valores, periodo), 1),
            "anios": len(maximos), "maximo_registrado_mm": round(maximos[ano_max], 1), "ano_maximo": ano_max,
            "confianza": "normal" if len(maximos) >= ANOS_RECOMENDADOS else "baja", "anios_recomendados": ANOS_RECOMENDADOS}


def caudal_l_s(lluvia_mm: float, superficie_m2: float, coef: float = COEF_ESCORRENTIA, horas: float = 24.0) -> float:
    return coef * lluvia_mm * superficie_m2 / (horas * 3600.0)


def _manning(b: float, y: float, z: float, s: float, n: float) -> float:
    """Caudal (m3/s) de un trapecio con fondo b, altura de agua y, talud z."""
    area = (b + z * y) * y
    perimetro = b + 2 * y * math.sqrt(1 + z * z)
    return area * (area / perimetro) ** (2 / 3) * math.sqrt(s) / n


def seccion(q_l_s: float, pendiente_pct: float = PENDIENTE_DEFECTO_PCT, z: float = TALUD,
            n: float = MANNING_N_TIERRA) -> dict:
    """Trapecio de tierra para llevar q: fondo = altura de agua (no menos que FONDO_MIN_M), por biseccion."""
    q, s = q_l_s / 1000.0, pendiente_pct / 100.0
    bajo, alto = 0.0, 5.0
    for _ in range(60):
        y = (bajo + alto) / 2
        if _manning(max(y, FONDO_MIN_M), y, z, s, n) < q:
            bajo = y
        else:
            alto = y
    y = alto
    b = max(y, FONDO_MIN_M)
    borde = max(BORDE_LIBRE_MIN_M, BORDE_LIBRE_FRACCION * y)
    h = y + borde
    area = (b + z * y) * y
    v = q / area if area > 0 else 0.0
    avisos = []
    if v > VEL_MAX_TIERRA_M_S:
        avisos.append({"tipo": "erosiona", "velocidad_m_s": round(v, 2), "maximo": VEL_MAX_TIERRA_M_S})
    elif v < VEL_MIN_M_S:
        avisos.append({"tipo": "se_embanca", "velocidad_m_s": round(v, 2), "minimo": VEL_MIN_M_S})
    return {"fondo_m": round(b, 2), "altura_agua_m": round(y, 2), "profundidad_m": round(h, 2),
            "ancho_superior_m": round(b + 2 * z * h, 2), "talud": z, "pendiente_pct": pendiente_pct,
            "velocidad_m_s": round(v, 2), "avisos": avisos}


def excavacion_m3(sec: dict, largo_m: float) -> float:
    h = sec["profundidad_m"]
    return round((sec["fondo_m"] + sec["talud"] * h) * h * largo_m, 1)


def proximos_excesos(exceso_mm: pd.Series, superficie_m2: float, q_canal_l_s: float, minimo_mm: float = 1.0) -> list[dict]:
    """Dias del pronostico con lluvia que el suelo no guarda: m3 que hay que sacar y horas del canal."""
    salida = []
    for fecha, mm in exceso_mm.items():
        if mm >= minimo_mm:
            m3 = mm * superficie_m2 / 1000.0
            salida.append({"fecha": pd.Timestamp(fecha).date().isoformat(), "exceso_mm": round(float(mm), 1),
                           "m3": round(m3), "horas": round(m3 / (q_canal_l_s * 3.6), 1) if q_canal_l_s > 0 else None})
    return salida


def disenar(historia: dict[int, pd.DataFrame], superficie_m2: float, pendiente_pct: float | None = None,
            largo_m: float | None = None) -> dict:
    lluvia = lluvia_diseno(historia)
    avisos = []
    if superficie_m2 / 10000 > HA_MAX_V1:
        avisos.append({"tipo": "dividir_sectores", "ha_max": HA_MAX_V1})
    if not lluvia["disponible"]:
        return {"lluvia_diseno": lluvia, "avisos": avisos}
    q = caudal_l_s(lluvia["mm"], superficie_m2)
    sec = seccion(q, pendiente_pct or PENDIENTE_DEFECTO_PCT)
    return {"lluvia_diseno": lluvia, "coef_escorrentia": COEF_ESCORRENTIA, "manning_n": MANNING_N_TIERRA, "caudal_l_s": round(q, 1),
            "volumen_m3": round(COEF_ESCORRENTIA * lluvia["mm"] * superficie_m2 / 1000.0), "seccion": sec,
            "largo_m": largo_m, "excavacion_m3": excavacion_m3(sec, largo_m) if largo_m else None,
            "avisos": avisos + sec["avisos"]}
