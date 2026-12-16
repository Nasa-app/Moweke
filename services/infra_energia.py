"""
Planificar infraestructura -- energia. Cuanta electricidad y agua caliente da el sol en el predio y cuanto equipo pide
la casa y el bombeo del riego.

Funcion pura. La radiacion es la climatologia mensual horizontal (kWh/m2/dia) que la app ya guarda por predio
(NASA POWER, que se apoya en CERES y MERRA-2; en Chile, de respaldo el Explorador Solar): no se consulta GOES. Sin
radiacion de plano inclinado, los paneles se calculan sobre la horizontal: es una cota prudente (un panel bien inclinado
da mas en invierno), no un valor exacto.

Los umbrales de diseno (consumo por persona, rendimientos, autonomia) son criterio de ingenieria, no medidas del
predio: viven aca como constantes con nombre y el resultado dice que se verifica en terreno.
"""
from __future__ import annotations

DIAS_MES = (31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)
RENDIMIENTO_SISTEMA_FV = 0.75        # performance ratio: temperatura, suciedad, cables, inversor
CONSUMO_PERSONA_KWH_MES = 60.0       # casa rural austera (luz, refrigeracion, carga de equipos); si no se declara
BATERIA_DIAS_AUTONOMIA = 1.0
BATERIA_PROFUNDIDAD_DESCARGA = 0.8   # litio; con plomo-acido baja a 0,5
BATERIA_RENDIMIENTO = 0.90
FRACCION_NOCHE = 0.6                 # parte del consumo diario de la casa que cae sin sol
ACS_L_PERSONA_DIA = 40.0             # agua caliente sanitaria
ACS_TEMP_USO_C = 45.0
ACS_TEMP_RED_C = 12.0                # agua de entrada: supuesto, depende de la fuente
CALOR_ESPECIFICO_KWH_L_C = 4.186 / 3600
COLECTOR_RENDIMIENTO = 0.50          # colector plano, medio anual
FRACCION_SOLAR_TERMICA = 0.6         # lo que cubre el sol en el peor mes; el resto, apoyo
ACUMULADOR_L_POR_M2 = 60.0
MESES_RIEGO_HEMISFERIO_SUR = (10, 11, 0, 1, 2)    # nov a mar (indice desde 0)
MESES_RIEGO_HEMISFERIO_NORTE = (4, 5, 6, 7, 8)


def _validar(ghi: list | None) -> bool:
    return bool(ghi) and len(ghi) == 12 and all(isinstance(g, (int, float)) and g > 0 for g in ghi)


def fotovoltaica(ghi_mensual: list, *, consumo_casa_kwh_mes: float, kwp_bombeo: float = 0.0,
                 meses_bombeo: tuple[int, ...] = (), conectada: bool = False, horas_bombeo_dia: float | None = None) -> dict:
    """kWp de la casa, del bombeo y del conjunto, y lo que cada kWp genera por mes.
    Casa: aislada = cubre el peor mes; conectada = cubre el consumo del ano (el exceso se inyecta o se pierde).
    Bombeo: `kwp_bombeo` ya es la potencia que pide la bomba en el dia de mayor demanda (plan hidrico) y solo
    funciona en `meses_bombeo`. El conjunto comparte los mismos paneles: se dimensiona para el mes mas exigente."""
    if not _validar(ghi_mensual):
        return {"disponible": False, "motivo": "sin_radiacion"}
    pr = RENDIMIENTO_SISTEMA_FV
    kwh_kwp_mes = [g * d * pr for g, d in zip(ghi_mensual, DIAS_MES)]
    casa_dia = consumo_casa_kwh_mes / 30.0
    por_mes_casa = [casa_dia / (g * pr) for g in ghi_mensual]            # kWp para cubrir cada mes
    por_mes_total = [por_mes_casa[m] + (kwp_bombeo if m in meses_bombeo else 0.0) for m in range(12)]
    peor = max(range(12), key=lambda m: por_mes_total[m])
    kwp_casa_aislada = max(por_mes_casa)
    kwp_casa_conectada = consumo_casa_kwh_mes * 12 / sum(kwh_kwp_mes)
    kwp_casa = kwp_casa_conectada if conectada else kwp_casa_aislada
    kwp_total = (kwp_casa + kwp_bombeo) if conectada else por_mes_total[peor]
    bateria = 0.0 if conectada else (casa_dia * FRACCION_NOCHE * BATERIA_DIAS_AUTONOMIA
                                     / (BATERIA_PROFUNDIDAD_DESCARGA * BATERIA_RENDIMIENTO))
    return {"disponible": True, "modo": "conectada" if conectada else "aislada", "rendimiento_sistema": pr,
            "kwh_por_kwp_mes": [round(v, 1) for v in kwh_kwp_mes],
            "kwh_por_kwp_ano": round(sum(kwh_kwp_mes)),
            "casa": {"consumo_kwh_mes": round(consumo_casa_kwh_mes, 1), "kwp": round(kwp_casa, 2),
                     "generacion_kwh_mes": [round(kwp_casa * v, 1) for v in kwh_kwp_mes]},
            "bombeo": {"kwp": round(kwp_bombeo, 2), "meses": [m + 1 for m in meses_bombeo]},
            "kwp_total": round(kwp_total, 2), "mes_exigente": peor + 1,
            "bateria_util_kwh": round(bateria, 1) if not conectada else None,
            "area_paneles_m2": round(kwp_total * 5.5, 1)}


def termica(ghi_mensual: list, personas: int) -> dict:
    """Colector solar plano para agua caliente: area para cubrir FRACCION_SOLAR_TERMICA en el mes de menor sol, y
    acumulador. Es el area de colector sobre la horizontal; la inclinacion y las sombras se verifican en terreno."""
    if not _validar(ghi_mensual):
        return {"disponible": False, "motivo": "sin_radiacion"}
    litros = personas * ACS_L_PERSONA_DIA
    kwh_dia = litros * (ACS_TEMP_USO_C - ACS_TEMP_RED_C) * CALOR_ESPECIFICO_KWH_L_C
    ghi_min = min(ghi_mensual)
    area = kwh_dia * FRACCION_SOLAR_TERMICA / (ghi_min * COLECTOR_RENDIMIENTO)
    aporte_mes = [min(area * g * COLECTOR_RENDIMIENTO, kwh_dia) * d for g, d in zip(ghi_mensual, DIAS_MES)]
    return {"disponible": True, "litros_dia": round(litros), "energia_kwh_dia": round(kwh_dia, 2),
            "area_colector_m2": round(area, 1), "acumulador_l": round(area * ACUMULADOR_L_POR_M2),
            "mes_minimo_sol": ghi_mensual.index(ghi_min) + 1, "fraccion_solar_peor_mes": FRACCION_SOLAR_TERMICA,
            "aporte_kwh_mes": [round(v) for v in aporte_mes],
            "ahorro_electrico_kwh_ano": round(sum(aporte_mes))}


def meses_de_riego(lat: float) -> tuple[int, ...]:
    return MESES_RIEGO_HEMISFERIO_SUR if lat < 0 else MESES_RIEGO_HEMISFERIO_NORTE


def planificar(*, ghi_mensual: list | None, lat: float, personas: int, consumo_casa_kwh_mes: float | None = None,
               kwp_bombeo: float | None = None, conectada: bool = False, fuente_radiacion: str | None = None) -> dict:
    """Plan de energia: fotovoltaica (casa + bombeo) y termica. Dice que cifras son supuestos y que se verifica."""
    declarado = consumo_casa_kwh_mes is not None
    consumo = consumo_casa_kwh_mes if declarado else personas * CONSUMO_PERSONA_KWH_MES
    bombeo = kwp_bombeo or 0.0
    fv = fotovoltaica(ghi_mensual, consumo_casa_kwh_mes=consumo, kwp_bombeo=bombeo,
                      meses_bombeo=meses_de_riego(lat) if bombeo else (), conectada=conectada)
    if not fv["disponible"]:
        return {"disponible": False, "motivo": fv["motivo"]}
    verificar = ["sombras_sobre_el_techo_o_el_suelo_en_invierno", "orientacion_e_inclinacion_reales",
                 "consumo_real_de_la_casa_con_boleta_o_listado_de_equipos"]
    if conectada:
        verificar.append("factibilidad_de_conexion_con_la_distribuidora")
    if bombeo:
        verificar.append("altura_y_caudal_reales_de_la_bomba")
    confianza = "media" if declarado else "baja"
    return {"disponible": True, "fotovoltaica": fv, "termica": termica(ghi_mensual, personas),
            "supuestos": {"consumo_casa": "declarado" if declarado else f"estimado: {CONSUMO_PERSONA_KWH_MES:g} kWh/mes por persona",
                          "plano": "radiacion horizontal, sin ganancia por inclinacion",
                          "bombeo": "kWp del plan hidrico vigente" if bombeo else "sin bombeo"},
            "fuente_radiacion": fuente_radiacion, "confianza": confianza, "verificar_en_terreno": verificar}
