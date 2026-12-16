"""
Agua por cosecha -- cuanta agua de riego pide un cultivo de la siembra a la cosecha, en un ano normal y en uno
seco, y cuanto conviene acumular (estanque, tranque) para cubrirlo.

El riego de cada dia sale del mismo balance de la zona de raices que el resto de la app (FAO-56, cap. 8): cuando el
agotamiento llega a RAW se repone la zona entera. La lluvia efectiva es la que queda en la zona de raices; la que se
pierde por drenaje no cuenta. Bruta = neta / eficiencia del sistema de riego.

Ano normal = la mediana de los anos de la serie del predio (CR2MET). Ano seco = el que se supera 1 de cada 5 anos
(percentil 80 de la necesidad). Volumen a acumular = el maximo deficit acumulado (metodo de Rippl) entre lo que se
riega y lo que entra a la fuente (aporte continuo, 0 si no se conoce) mas un margen. Sin aporte, el volumen es la
bruta de toda la temporada. No calcula costo de obra ni usa relieve: funciona igual en un predio de 0,3 ha.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

MARGEN_VOLUMEN = 0.25          # +20 a 30 % sobre el maximo deficit: evaporacion, filtracion, fondo muerto
PERCENTIL_SECO = 80            # 1 de cada 5 anos se necesita mas que esto
MIN_ANIOS = 5


def riego_diario(etc: np.ndarray, lluvia: np.ndarray, taw: float, raw: float, dr0: float = 0.0) -> dict:
    """Balance con riego: cada dia que el agotamiento pasa RAW se riega lo que falta para llenar la zona.
    Devuelve arrays diarios de riego neto (mm) y agotamiento al final del dia, y la lluvia efectiva total."""
    n = len(etc)
    riego, dr_fin = np.zeros(n), np.empty(n)
    dr, efectiva = float(dr0), 0.0
    for i in range(n):
        entra = min(float(lluvia[i]), dr)              # la lluvia solo llena lo que falta; el resto drena
        efectiva += entra
        dr = dr - entra + float(etc[i])
        if dr > raw:
            riego[i], dr = dr, 0.0
        dr_fin[i] = min(dr, taw)
    return {"riego_mm": riego, "agotamiento_mm": dr_fin, "lluvia_efectiva_mm": efectiva}


def volumen_a_acumular(bruta_m3_dia: np.ndarray, aporte_m3_dia: float = 0.0, margen: float = MARGEN_VOLUMEN) -> float:
    """Rippl: el mayor deficit acumulado de (demanda - aporte), sin que el excedente acumule sobre el estanque lleno."""
    deficit, maximo = 0.0, 0.0
    for d in bruta_m3_dia:
        deficit = max(0.0, deficit + float(d) - aporte_m3_dia)
        maximo = max(maximo, deficit)
    return maximo * (1.0 + margen)


def capacidad_estanque_m3(largo_m: float | None = None, ancho_m: float | None = None, diametro_m: float | None = None,
                          profundidad_m: float = 0.0) -> float:
    """Volumen util: rectangular (largo x ancho) o circular (diametro), por la profundidad de agua util."""
    if diametro_m:
        return float(np.pi * (diametro_m / 2) ** 2 * profundidad_m)
    return float((largo_m or 0) * (ancho_m or 0) * profundidad_m)


def balance_estanque(m3_dia: np.ndarray, capacidad_m3: float, aporte_m3_dia: float = 0.0) -> dict:
    """El estanque parte lleno; cada dia entra el aporte (pozo, vertiente) hasta llenarlo y sale lo que se riega.
    Lo que no alcanza es `falta_m3`."""
    nivel, falta, dias_falta, primero = capacidad_m3, 0.0, 0, None
    for i, d in enumerate(m3_dia):
        nivel = min(capacidad_m3, nivel + aporte_m3_dia) - float(d)
        if nivel < 0:
            falta += -nivel
            dias_falta += 1
            primero = i if primero is None else primero
            nivel = 0.0
    return {"falta_m3": round(falta, 1), "dias_con_falta": dias_falta, "primer_dia_falta": primero}


def aporte_necesario_m3_dia(m3_dia: np.ndarray, capacidad_m3: float) -> float:
    """El menor aporte diario constante con el que el estanque nunca se vacia (busqueda binaria, 0,01 m3/dia)."""
    alto = float(np.max(m3_dia)) if len(m3_dia) else 0.0
    if balance_estanque(m3_dia, capacidad_m3)["falta_m3"] == 0:
        return 0.0
    bajo = 0.0
    while alto - bajo > 0.01:
        medio = (alto + bajo) / 2
        bajo, alto = (bajo, medio) if balance_estanque(m3_dia, capacidad_m3, medio)["falta_m3"] == 0 else (medio, alto)
    return alto


def necesidad_temporada(etc: pd.Series, lluvia: pd.Series, siembra, cosecha, taw: float, raw: float,
                        eficiencia: float, superficie_m2: float, bebida_m3_dia: float = 0.0,
                        aporte_m3_dia: float = 0.0, capacidad_m3: float | None = None) -> dict:
    """Una temporada: ETc, lluvia efectiva, riego neto y bruto (mm y m3) y volumen a acumular (m3).
    `bebida_m3_dia` (agua de animales) se suma a la demanda diaria de la fuente."""
    if not 0 < eficiencia <= 1:
        raise ValueError("la eficiencia debe estar entre 0 y 1")
    s, c = pd.Timestamp(siembra).normalize(), pd.Timestamp(cosecha).normalize()
    etc, lluvia = etc.loc[s:c], lluvia.loc[s:c].fillna(0.0)
    r = riego_diario(etc.to_numpy(float), lluvia.to_numpy(float), taw, raw)
    neta = float(r["riego_mm"].sum())
    bruta_mm_dia = r["riego_mm"] / eficiencia
    m3_dia = bruta_mm_dia * superficie_m2 / 1000.0 + bebida_m3_dia
    return {"siembra": s.date().isoformat(), "cosecha": c.date().isoformat(), "dias": int(len(etc)),
            "etc_mm": round(float(etc.sum())), "lluvia_mm": round(float(lluvia.sum())),
            "lluvia_efectiva_mm": round(r["lluvia_efectiva_mm"]), "neta_mm": round(neta),
            "bruta_mm": round(neta / eficiencia), "bruta_m3": round(float(bruta_mm_dia.sum()) * superficie_m2 / 1000.0, 1),
            "bebida_m3": round(bebida_m3_dia * len(etc), 1), "n_riegos": int((r["riego_mm"] > 0).sum()),
            "volumen_acumular_m3": round(volumen := volumen_a_acumular(m3_dia, aporte_m3_dia), 1),
            # 1 mm = 1 L/m2: lo que hay que guardar por cada m2 regado (incluye bebida y margen)
            "acumular_l_m2": round(volumen * 1000.0 / superficie_m2),
            **({} if not capacidad_m3 else {
                **balance_estanque(m3_dia, capacidad_m3, aporte_m3_dia),
                "aporte_necesario_m3_dia": round(aporte_necesario_m3_dia(m3_dia, capacidad_m3), 2)})}


def resumen_anios(temporadas: dict[int, dict]) -> dict:
    """{ano: necesidad_temporada} -> ano normal (mediana) y seco (percentil 80) de neta, bruta y volumen."""
    if len(temporadas) < MIN_ANIOS:
        return {"disponible": False, "motivo": "pocos_anios", "anios": len(temporadas), "minimo": MIN_ANIOS}
    claves = ("etc_mm", "lluvia_efectiva_mm", "neta_mm", "bruta_mm", "bruta_m3", "volumen_acumular_m3", "acumular_l_m2",
              "n_riegos", "dias", "falta_m3", "dias_con_falta", "aporte_necesario_m3_dia")
    datos = {k: np.array([t[k] for t in temporadas.values()], float) for k in claves
             if all(k in t for t in temporadas.values())}
    normal = {k: round(float(np.median(v)), 1) for k, v in datos.items()}
    # En el ano seco la necesidad es alta y la lluvia efectiva baja: esta va con el percentil opuesto.
    seco = {k: round(float(np.percentile(v, 100 - PERCENTIL_SECO if k == "lluvia_efectiva_mm" else PERCENTIL_SECO)), 1)
            for k, v in datos.items()}
    # el ano real mas parecido al seco, para poder nombrarlo
    anios = list(temporadas)
    ano_seco = anios[int(np.argmin(np.abs(datos["neta_mm"] - seco["neta_mm"])))]
    return {"disponible": True, "anios": len(temporadas), "normal": normal, "seco": seco,
            "ano_parecido_al_seco": ano_seco, "margen_volumen": MARGEN_VOLUMEN}
