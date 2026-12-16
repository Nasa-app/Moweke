"""
Planificar infraestructura -- materiales y normativa. Que tipo de obra y de material pide cada pieza del plan segun el
suelo y la pendiente del predio, y que tramite exige la ley para un estanque.

Funcion pura: parte del plan hidrico y el de energia ya guardados. Los umbrales de ingenieria son criterio de diseno,
no medidas del predio; viven aca como constantes con nombre y cada resultado dice que se verifica en terreno.

Normativa: Ley 21.759 (art. unico, que reemplaza la letra a del inciso primero del art. 294 del Codigo de Aguas y le
agrega un inciso final). Texto leido y citado en el MCP `normas` el 2026-12-16 (LeyChile, idNorma 1215651). Solo se
modelan estos umbrales; otros permisos (ambientales, sectoriales, municipales) no se evaluan aca.
"""
from __future__ import annotations

import math

ARCILLA_MIN_COMPACTADA_PCT = 30.0      # sobre esto la arcilla compactada sella el estanque
ARENA_MIN_GEOMEMBRANA_PCT = 50.0       # con tanta arena el suelo no retiene: geomembrana
HDPE_ESPESOR_MM = 1.0
ARCILLA_ESPESOR_M = 0.30               # capa compactada en tongadas
PENDIENTE_EXCAVADO_MAX_PCT = 5.0       # hasta aca el estanque se excava casi todo
PENDIENTE_LADERA_MAX_PCT = 20.0        # sobre esto el estanque de tierra deja de ser sensato
FACTOR_GOLPE_ARIETE = 1.5              # presion de trabajo sobre la estatica: golpe de ariete y operacion
METROS_POR_BAR = 10.197
CLASES_PN_BAR = (4, 6, 10, 16, 25)     # series comerciales de PVC y PE
PENDIENTE_PANELES_SUELO_MAX_PCT = 15.0
ARCILLA_EXPANSIVA_PCT = 40.0           # sobre esto el suelo se mueve: fundacion profunda
M2_POR_KWP = 5.5

LEY_21759 = {"norma": "Ley 21759", "norma_id": "cl/bcn/1215651", "unidad_id": "cl/bcn/1215651/10557815",
             "fuente": "LeyChile (BCN)", "leida": "2026-12-16",
             "huella_version": "e2e611e608340ecc72490a13df2d3d0ac27a0a8e960384268f237f3ac055e439"}
EN_CAUCE = {"capacidad_m3": 50_000, "muro_m": 5}
FUERA_CAUCE = {"capacidad_m3": 150_000, "muro_m": 7}
DECLARACION_FUERA_CAUCE = {"capacidad_m3": 50_000, "muro_m": 5}
VIGENCIA_NOTA = "inicio de vigencia 2 de marzo de 2026 segun el resumen de LeyChile; el texto leido no trae el articulo transitorio"


def _supera(valor: float, tope: float) -> bool:
    return valor > tope


def normativa_estanque(capacidad_m3: float, muro_m: float, en_cauce: bool | None) -> dict:
    """Tramite ante la Direccion General de Aguas para el estanque o tranque. `muro_m` es la altura del muro sobre el
    terreno (maximo: profundidad + borde libre si se construye sobre el suelo). `en_cauce` None = no se sabe: se
    evalua la peor de las dos situaciones y se pide verificar."""
    def aprobacion(cauce: bool) -> bool:
        t = EN_CAUCE if cauce else FUERA_CAUCE
        return _supera(capacidad_m3, t["capacidad_m3"]) or _supera(muro_m, t["muro_m"])

    def declaracion(cauce: bool) -> bool:
        return (not cauce and not aprobacion(False)
                and (_supera(capacidad_m3, DECLARACION_FUERA_CAUCE["capacidad_m3"])
                     or _supera(muro_m, DECLARACION_FUERA_CAUCE["muro_m"])))

    casos = (True, False) if en_cauce is None else (en_cauce,)
    if any(aprobacion(c) for c in casos):
        tramite = "aprobacion_dga"
    elif any(declaracion(c) for c in casos):
        tramite = "declaracion_jurada_dga"
    else:
        tramite = "sin_tramite_art_294"
    detalle = {
        "aprobacion_dga": "Requiere aprobación del Director General de Aguas (art. 294, letra a).",
        "declaracion_jurada_dga": ("Obra fuera de cauce exceptuada de aprobación: declaración jurada a la DGA antes de construir "
                                   "(responsable, dimensiones, fechas estimadas, ubicación georreferenciada) y copia del proyecto "
                                   "definitivo dentro de 6 meses de terminada la obra. El incumplimiento se sanciona según el "
                                   "art. 173 N° 1."),
        "sin_tramite_art_294": "Bajo los umbrales del art. 294; este artículo no exige trámite. Pueden aplicar otros permisos.",
    }[tramite]
    return {"tramite": tramite, "detalle": detalle, "capacidad_m3": round(capacidad_m3), "muro_m": round(muro_m, 1),
            "en_cauce": en_cauce, "umbrales": {"en_cauce": EN_CAUCE, "fuera_de_cauce": FUERA_CAUCE,
                                               "declaracion_fuera_de_cauce": DECLARACION_FUERA_CAUCE},
            "cita": LEY_21759, "vigencia": VIGENCIA_NOTA,
            "verificar_en_terreno": (["si_el_estanque_cae_en_un_cauce_natural"] if en_cauce is None else [])
                                    + ["otros_permisos_ambientales_y_municipales"]}


def obra_y_material_estanque(pendiente_pct: float | None, arcilla_pct: float | None, arena_pct: float | None) -> dict:
    """Tipo de obra (por pendiente) y material de sello (por suelo)."""
    if pendiente_pct is None:
        obra = {"tipo": None, "motivo": "sin_pendiente"}
    elif pendiente_pct <= PENDIENTE_EXCAVADO_MAX_PCT:
        obra = {"tipo": "excavado"}
    elif pendiente_pct <= PENDIENTE_LADERA_MAX_PCT:
        obra = {"tipo": "semi_excavado_con_muro", "nota": "corte y relleno compactado en la ladera"}
    else:
        obra = {"tipo": "no_recomendado", "motivo": "pendiente_alta",
                "alternativa": "estanque prefabricado o varios estanques chicos en terraza"}
    if arcilla_pct is not None and arcilla_pct > ARCILLA_MIN_COMPACTADA_PCT:
        sello = {"material": "arcilla_compactada", "espesor_m": ARCILLA_ESPESOR_M,
                 "razon": f"arcilla sobre {ARCILLA_MIN_COMPACTADA_PCT:g} %"}
    elif arena_pct is not None and arena_pct >= ARENA_MIN_GEOMEMBRANA_PCT:
        sello = {"material": "geomembrana_hdpe", "espesor_mm": HDPE_ESPESOR_MM,
                 "razon": f"arena desde {ARENA_MIN_GEOMEMBRANA_PCT:g} %: el suelo no retiene"}
    elif arcilla_pct is None or arena_pct is None:
        sello = {"material": None, "motivo": "sin_textura"}
    else:
        sello = {"material": "geomembrana_hdpe", "espesor_mm": HDPE_ESPESOR_MM,
                 "razon": "suelo intermedio: la arcilla no alcanza para sellar; geomembrana por prudencia"}
    verificar = ["calicata_y_prueba_de_permeabilidad", "napa_freatica_en_el_fondo"]
    if sello["material"] == "geomembrana_hdpe":
        verificar.append("anclaje_y_proteccion_de_la_geomembrana_contra_ganado_y_roedores")
    if obra.get("tipo") in (None, "semi_excavado_con_muro"):
        verificar.append("estabilidad_del_talud_y_del_muro")
    confianza = "alta" if obra.get("tipo") and sello["material"] and arcilla_pct is not None and pendiente_pct is not None else "media"
    if obra.get("tipo") is None or sello["material"] is None:
        confianza = "baja"
    return {"obra": obra, "sello": sello, "confianza": confianza, "verificar_en_terreno": verificar}


def clase_tuberia(desnivel_m: float | None, altura_bombeo_m: float = 0.0) -> dict:
    """Clase de presion (PN, bar): la mayor presion estatica de la red (desnivel entre el estanque y el punto mas bajo,
    mas la altura de bombeo si la hay) por FACTOR_GOLPE_ARIETE, redondeada a la serie comercial."""
    if desnivel_m is None and not altura_bombeo_m:
        return {"clase_pn": None, "motivo": "sin_desnivel", "confianza": "baja",
                "verificar_en_terreno": ["desnivel_real_de_la_red_con_nivel_topografico"]}
    estatica_m = max(0.0, desnivel_m or 0.0) + max(0.0, altura_bombeo_m)
    bar = estatica_m / METROS_POR_BAR * FACTOR_GOLPE_ARIETE
    pn = next((c for c in CLASES_PN_BAR if c >= bar), None)
    return {"presion_estatica_m": round(estatica_m, 1), "presion_trabajo_bar": round(bar, 1), "clase_pn": pn,
            "motivo": None if pn else "sobre_la_serie_comercial",
            "material": "PE100" if pn and pn >= 10 else "PVC_o_PE", "factor_seguridad": FACTOR_GOLPE_ARIETE,
            "confianza": "media" if desnivel_m is not None else "baja",
            "verificar_en_terreno": ["desnivel_real_de_la_red_con_nivel_topografico", "valvulas_de_aire_y_purga_en_los_altos"]}


def estructura_paneles(kwp: float, lat: float, pendiente_pct: float | None, arcilla_pct: float | None,
                       arena_pct: float | None) -> dict:
    """Estructura de los paneles: inclinacion fija (~ latitud, hacia el ecuador) y fundacion segun suelo y pendiente."""
    if kwp <= 0:
        return {"disponible": False, "motivo": "sin_paneles"}
    inclinacion = round(min(60.0, max(10.0, abs(lat))))
    if pendiente_pct is not None and pendiente_pct > PENDIENTE_PANELES_SUELO_MAX_PCT:
        montaje = "techo_o_terraza"
    else:
        montaje = "suelo_estructura_fija"
    if arcilla_pct is not None and arcilla_pct > ARCILLA_EXPANSIVA_PCT:
        fundacion = "pilote_hincado_profundo"
    elif arena_pct is not None and arena_pct >= ARENA_MIN_GEOMEMBRANA_PCT:
        fundacion = "zapata_o_lastre_de_hormigon"      # la arena suelta no sujeta un hincado corto
    else:
        fundacion = "hincado_directo"
    return {"disponible": True, "kwp": round(kwp, 2), "area_m2": round(kwp * M2_POR_KWP, 1), "montaje": montaje,
            "inclinacion_grados": inclinacion, "orientacion": "norte" if lat < 0 else "sur", "fundacion": fundacion,
            "confianza": "media" if None not in (pendiente_pct, arcilla_pct, arena_pct) else "baja",
            "verificar_en_terreno": ["carga_de_viento_y_nieve_del_lugar", "sombras_de_arboles_y_relieve",
                                     "prueba_de_arrancamiento_de_los_pilotes"]}


def planificar(*, plan_hidrico: dict, plan_energia: dict | None, lat: float, indice: int = 0,
               en_cauce: bool | None = None) -> dict:
    """Materiales y normativa de la combinacion `indice` del plan hidrico. Todo sale de los planes ya guardados."""
    combos = (plan_hidrico or {}).get("combinaciones") or []
    if not (plan_hidrico or {}).get("disponible") or not combos:
        return {"disponible": False, "motivo": "sin_plan_hidrico"}
    if not 0 <= indice < len(combos):
        return {"disponible": False, "motivo": "combinacion_inexistente", "combinaciones": len(combos)}
    combo = combos[indice]
    est = combo["estanque"]
    terreno = plan_hidrico.get("terreno") or {}
    relieve = terreno.get("relieve") or {}
    pendiente, arcilla, arena = terreno.get("pendiente_pct"), terreno.get("arcilla_pct"), terreno.get("arena_pct")
    desnivel = relieve.get("desnivel_m") if relieve.get("confiable") else None
    muro = est["profundidad_util_m"] + est["borde_libre_m"]
    anegable = (terreno.get("anegable") or {}).get("evitar_estanque_y_bodega")
    salida = {"disponible": True, "combinacion": indice,
              "normativa": normativa_estanque(est["volumen_util_m3"], muro, en_cauce),
              "estanque": obra_y_material_estanque(pendiente, arcilla, arena),
              "tuberia": clase_tuberia(desnivel, (combo.get("bombeo") or {}).get("altura_dinamica_m", 0.0)),
              "advertencias": ["parte_del_predio_anegable_evitar_el_estanque"] if anegable else []}
    kwp = ((plan_energia or {}).get("fotovoltaica") or {}).get("kwp_total")
    salida["paneles"] = (estructura_paneles(kwp, lat, pendiente, arcilla, arena) if kwp
                         else {"disponible": False, "motivo": "sin_plan_de_energia"})
    return salida
