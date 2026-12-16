"""
Planificar infraestructura -- sistema hidrico. Dado un cultivo o un ganado, la superficie y lo que se sabe del terreno,
calcula la demanda de agua, descarta las combinaciones (metodo de riego x forma de llevar el agua) que el terreno no
permite y propone hasta 3, ordenadas por % del ano seco cubierto y, a igual cobertura, por trabajo exigido.

Funcion pura: no lee base de datos ni red. Los datos medidos (clima, relieve, suelo, HAND) llegan ya resueltos y cada
cifra que sale de ellos lleva su fuente. Todo umbral de diseno vive aca como constante con nombre: son criterio de
ingenieria agricola, no medidas del predio, y cada resultado dice que se verifica en terreno.

Supuestos que el resultado declara:
  - La demanda sale del balance FAO-56 de services/agua_cosecha.py (ano normal = mediana, seco = percentil 80).
  - El estanque parte lleno al inicio de la temporada y se rellena solo con la fuente declarada (aporte_m3_dia).
  - Cobertura del ano seco = (volumen util del estanque + aporte de la temporada) / demanda bruta seca, tope 100 %.
"""
from __future__ import annotations

import math

ESTANQUE_PROFUNDIDAD_UTIL_M = 2.5      # profundidad de agua util de un estanque de tierra o geomembrana
ESTANQUE_TALUD = 2.0                   # 2 horizontal : 1 vertical
ESTANQUE_AREA_MAX_FRAC = 0.05          # el espejo no pasa de esta fraccion del predio
ESTANQUE_MARGEN_CRESTA_M = 0.5         # borde libre sobre el agua

PRESION_M = {"surco": 0.0, "aspersion": 30.0, "goteo": 15.0}          # carga de operacion en el emisor, m.c.a.
EFICIENCIA = {"surco": 0.55, "aspersion": 0.75, "goteo": 0.90}
TRABAJO = {"surco": 4, "aspersion": 3, "goteo": 2}                     # 1 (poco) a 5 (mucho): mano de obra y manejo
TRABAJO_OBRA = {"gravedad": 1, "bombeo_solar": 2}                      # obra y mantencion de la forma de llevar el agua
PENDIENTE_MAX_PCT = {"surco": 3.0, "aspersion": 20.0, "goteo": 30.0}
ARENA_MAX_SURCO_PCT = 70.0             # en arena el agua se infiltra bajo el surco antes de llegar al final
ARCILLA_MIN_SURCO_PCT = 15.0           # con menos arcilla el surco pierde casi toda el agua por percolacion

PERDIDAS_FRIC_FRAC = 0.15              # perdidas por friccion y singularidades sobre la altura de bombeo
RENDIMIENTO_BOMBA = 0.50               # bomba + motor, punto de trabajo medio
RENDIMIENTO_SISTEMA_FV = 0.75          # performance ratio: temperatura, suciedad, cables, inversor
FACTOR_PICO = 1.8                      # dia de mayor demanda sobre el promedio de la temporada
RHO_G = 9.81                           # kN/m3 por cada m3 de agua: E[kWh] = V[m3] * H[m] * 9,81 / 3600

HAND_ANEGABLE_M = 2.0                  # bajo esta altura sobre el cauce la zona se inunda o tiene napa alta
DISTANCIA_MAX_BEBEDERO_M = 250.0       # un animal no debe caminar mas que esto para beber
HELADA_C = 0.0
CALOR_C = 32.0                         # tmax desde la que el calor ya estresa a la mayoria de los cultivos de hoja y fruto
MAX_COMBINACIONES = 3


def estanque(volumen_necesario_m3: float, hectareas: float) -> dict:
    """Volumen util, espejo aproximado (con taludes) y si cabe en el predio. Si el volumen necesario excede lo que
    cabe, se propone el maximo que cabe y se dice cuanto falta."""
    h = ESTANQUE_PROFUNDIDAD_UTIL_M
    espejo_max = hectareas * 10_000 * ESTANQUE_AREA_MAX_FRAC
    # volumen de un prisma rectangular de fondo f2 y espejo e2 (cuadrado), profundidad h: V = h/3 (A1 + A2 + sqrt(A1 A2))
    lado_fondo_max = max(0.0, math.sqrt(espejo_max) - 2 * ESTANQUE_TALUD * h)
    v_max = h / 3 * (lado_fondo_max ** 2 + espejo_max + lado_fondo_max * math.sqrt(espejo_max))
    volumen = min(volumen_necesario_m3, v_max)
    # lado del espejo cuadrado que da ese volumen (biseccion)
    lado = lado_fondo = 0.0
    if volumen > 0:
        alto, bajo = math.sqrt(espejo_max), 2 * ESTANQUE_TALUD * h
        for _ in range(60):
            medio = (alto + bajo) / 2
            f = max(0.0, medio - 2 * ESTANQUE_TALUD * h)
            v = h / 3 * (f * f + medio * medio + f * medio)
            alto, bajo = (medio, bajo) if v >= volumen else (alto, medio)
        lado = alto
        lado_fondo = max(0.0, lado - 2 * ESTANQUE_TALUD * h)
    return {"volumen_util_m3": round(volumen), "volumen_necesario_m3": round(volumen_necesario_m3),
            "falta_m3": round(max(0.0, volumen_necesario_m3 - volumen)), "cabe": volumen_necesario_m3 <= v_max,
            "profundidad_util_m": h, "talud": f"{ESTANQUE_TALUD:g}:1", "espejo_lado_m": round(lado, 1),
            "fondo_lado_m": round(lado_fondo, 1), "borde_libre_m": ESTANQUE_MARGEN_CRESTA_M}


def bombeo_solar(volumen_dia_m3: float, altura_m: float, ghi_kwh_m2_dia: float | None, presion_m: float = 0.0) -> dict:
    """Potencia fotovoltaica (kWp) para subir `volumen_dia_m3` en el dia de mayor demanda. Altura dinamica = altura
    estatica + presion en el emisor + perdidas. `ghi_kwh_m2_dia` (el mes de mayor demanda) equivale a las horas sol
    pico del dia. Sin ese dato no se dimensiona."""
    if not ghi_kwh_m2_dia or ghi_kwh_m2_dia <= 0:
        return {"disponible": False, "motivo": "sin_radiacion"}
    total = (max(0.0, altura_m) + presion_m) * (1 + PERDIDAS_FRIC_FRAC)
    kwh_dia = volumen_dia_m3 * total * RHO_G / 3600 / RENDIMIENTO_BOMBA
    kwp = kwh_dia / (ghi_kwh_m2_dia * RENDIMIENTO_SISTEMA_FV)
    return {"disponible": True, "altura_dinamica_m": round(total, 1), "energia_bomba_kwh_dia": round(kwh_dia, 2),
            "horas_sol_pico": round(ghi_kwh_m2_dia, 2), "kwp": round(kwp, 2)}


def bebederos(ua: float, litros_ua_dia: float, hectareas_pastoreo: float) -> dict:
    """Litros por dia y numero minimo de bebederos para que ningun punto quede a mas de DISTANCIA_MAX_BEBEDERO_M.
    Un circulo de ese radio cubre ~19,6 ha; en un predio de otra forma hacen falta mas, de ahi que sea un minimo."""
    cobertura_ha = math.pi * DISTANCIA_MAX_BEBEDERO_M ** 2 / 10_000
    return {"litros_dia": round(ua * litros_ua_dia), "litros_ua_dia": round(litros_ua_dia),
            "distancia_max_m": DISTANCIA_MAX_BEBEDERO_M,
            "n_minimo": max(1, math.ceil(hectareas_pastoreo / cobertura_ha))}


def zonas_anegables(cercania: dict | None) -> dict:
    """Parte del predio con HAND bajo HAND_ANEGABLE_M (repositorio_clima.leer_cercania_cauce)."""
    if not cercania or cercania.get("clase") is None:
        return {"disponible": False, "motivo": "sin_hand"}
    parte = cercania.get("parte_muy_cerca")
    return {"disponible": True, "umbral_m": HAND_ANEGABLE_M, "parte_predio": parte,
            "hand_minimo_m": cercania.get("hand_minimo_m"),
            "evitar_estanque_y_bodega": bool(parte and parte > 0)}


def clima_extremo(historia: dict) -> dict:
    """Dias por ano con tmin <= 0 C y con tmax >= CALOR_C en la serie corregida del predio ({ano: DataFrame})."""
    if len(historia) < 5:
        return {"disponible": False, "motivo": "pocos_anios", "anios": len(historia)}
    heladas = sorted(int((d["tmin"] <= HELADA_C).sum()) for d in historia.values())
    calor = sorted(int((d["tmax"] >= CALOR_C).sum()) for d in historia.values())
    med = lambda v: v[len(v) // 2]
    return {"disponible": True, "anios": len(historia), "helada_c": HELADA_C, "calor_c": CALOR_C,
            "dias_helada": {"mediana": med(heladas), "maximo": heladas[-1]},
            "dias_calor": {"mediana": med(calor), "maximo": calor[-1]},
            "proteger_helada": med(heladas) > 0, "proteger_calor": med(calor) > 0}


def metodos_posibles(pendiente_pct: float | None, arcilla_pct: float | None, arena_pct: float | None) -> tuple[list, list]:
    """(metodos que el terreno permite, descartados con motivo). Con pendiente desconocida no se descarta por pendiente
    y la confianza baja; el productor la verifica."""
    ok, fuera = [], []
    for m in ("goteo", "aspersion", "surco"):
        motivo = None
        if pendiente_pct is not None and pendiente_pct > PENDIENTE_MAX_PCT[m]:
            motivo = "pendiente_alta"
        elif m == "surco" and arena_pct is not None and arena_pct > ARENA_MAX_SURCO_PCT:
            motivo = "suelo_arenoso"
        elif m == "surco" and arcilla_pct is not None and arcilla_pct < ARCILLA_MIN_SURCO_PCT:
            motivo = "suelo_poco_retentivo"
        (fuera if motivo else ok).append({"metodo": m, **({"motivo": motivo} if motivo else {})})
    return [x["metodo"] for x in ok], fuera


def _nivel_confianza(puntos: list[bool]) -> str:
    """Mide cuantos datos hay, no si el diseno es solido: la carga de gravedad y el estanque lleno son supuestos, asi que el techo es 'media'."""
    falta = sum(1 for p in puntos if not p)
    return "media" if falta <= 2 else "baja"


def planificar(*, demanda: dict, hectareas: float, superficie_m2: float, relieve: dict | None, pendiente_pct: float | None,
               arcilla_pct: float | None, arena_pct: float | None, ghi_kwh_m2_dia: float | None,
               bebida_m3_dia: float = 0.0, aporte_m3_dia: float = 0.0, canal_l_s: float | None = None) -> dict:
    """`demanda`: resumen_anios de agua_cosecha calculado con eficiencia 1 (necesidad neta) y sin bebida; trae
    `normal` y `seco` con neta_mm, volumen_acumular_m3, dias. `relieve`: salida de sistema_hidrico.analizar o None.
    `aporte_m3_dia`: caudal declarado que entra al estanque o al riego (pozo, vertiente); `canal_l_s`: canal de riego."""
    if not demanda.get("disponible"):
        return {"disponible": False, "motivo": demanda.get("motivo", "sin_demanda")}
    seco, normal = demanda["seco"], demanda["normal"]
    dias = max(1.0, seco.get("dias") or 1.0)
    metodos, descartados = metodos_posibles(pendiente_pct, arcilla_pct, arena_pct)
    if not metodos:
        return {"disponible": False, "motivo": "ningun_metodo", "descartados": descartados}

    con_relieve = bool(relieve and relieve.get("disponible") and relieve.get("confiable"))
    desnivel = relieve.get("desnivel_m") if con_relieve else None
    alto_m = relieve["alto"]["altitud_m"] if con_relieve else None
    # Carga de gravedad: el estanque va en lo alto del predio y se riega la mitad inferior del desnivel (supuesto prudente).
    carga_gravedad = desnivel * 0.5 if desnivel is not None else None
    bebida_temp = bebida_m3_dia * dias

    combinaciones = []
    for metodo in metodos:
        ef = EFICIENCIA[metodo]
        d_normal = normal["neta_mm"] * superficie_m2 / 1000.0 / ef + bebida_temp
        d_seca = seco["neta_mm"] * superficie_m2 / 1000.0 / ef + bebida_temp
        v_seco = seco["volumen_acumular_m3"] / ef + bebida_temp * (1 + demanda.get("margen_volumen", 0.25))
        pico_m3_dia = d_seca / dias * FACTOR_PICO
        fuentes = ["gravedad", "bombeo_solar"]
        for fuente in fuentes:
            if fuente == "gravedad" and (carga_gravedad is None or carga_gravedad < PRESION_M[metodo]):
                continue          # sin desnivel confiable o insuficiente para la presion del emisor
            est = estanque(v_seco, hectareas)
            aporte_temp = aporte_m3_dia * dias + (canal_l_s * 86.4 * dias if canal_l_s else 0.0)
            cobertura = min(100.0, 100.0 * (est["volumen_util_m3"] + aporte_temp) / d_seca) if d_seca > 0 else 100.0
            combo = {"metodo_riego": metodo, "fuente_presion": fuente, "eficiencia": ef,
                     "demanda_m3": {"normal": round(d_normal), "seco": round(d_seca)},
                     "cobertura_ano_seco_pct": round(cobertura, 1), "estanque": est,
                     "trabajo": TRABAJO[metodo] + TRABAJO_OBRA[fuente]}
            if fuente == "bombeo_solar":
                altura = (desnivel * 0.5 if desnivel is not None else 0.0)   # de la fuente al estanque: se verifica en terreno
                combo["bombeo"] = bombeo_solar(pico_m3_dia, altura, ghi_kwh_m2_dia, PRESION_M[metodo])
            else:
                combo["cota_estanque_m"] = round(alto_m - ESTANQUE_MARGEN_CRESTA_M, 1)
                combo["carga_disponible_m"] = round(carga_gravedad, 1)
            combo["verificar_en_terreno"] = _verificar(metodo, fuente, con_relieve, est, aporte_temp)
            combo["confianza_limitada_por"] = _limites_confianza(fuente, aporte_temp)
            combo["confianza"] = _nivel_confianza([con_relieve, pendiente_pct is not None,
                                                   arcilla_pct is not None and arena_pct is not None,
                                                   fuente == "gravedad" or bool(ghi_kwh_m2_dia), est["cabe"]])
            combinaciones.append(combo)
    if not combinaciones:
        return {"disponible": False, "motivo": "sin_combinacion", "descartados": descartados}
    combinaciones.sort(key=lambda c: (-c["cobertura_ano_seco_pct"], c["trabajo"], c["demanda_m3"]["seco"]))
    return {"disponible": True, "demanda": {"normal": normal, "seco": seco, "anios": demanda["anios"],
                                           "ano_parecido_al_seco": demanda["ano_parecido_al_seco"]},
            "metodos_descartados": descartados, "combinaciones": combinaciones[:MAX_COMBINACIONES],
            "supuestos": ["estanque_parte_lleno", "carga_gravedad_mitad_del_desnivel", "cobertura_con_fuente_declarada"]}


def _limites_confianza(fuente: str, aporte_temp: float) -> list[str]:
    """Supuestos de los que depende la cobertura del ano seco: por eso la confianza no sube de 'media'."""
    lista = ["estanque_lleno_al_inicio_del_estiaje"]
    if fuente == "gravedad":
        lista.append("carga_de_gravedad_supuesta_la_mitad_del_desnivel")
    if aporte_temp <= 0:
        lista.append("fuente_que_llena_el_estanque_sin_declarar")
    return lista


def _verificar(metodo: str, fuente: str, con_relieve: bool, est: dict, aporte_temp: float) -> list[str]:
    lista = ["pendiente_real_con_nivel", "textura_con_calicata", "ubicacion_estanque_fuera_de_anegamiento"]
    if not con_relieve:
        lista.append("desnivel_del_predio_el_dem_de_30_m_no_alcanza")
    if not est["cabe"]:
        lista.append("terreno_para_estanque_mayor_o_segundo_estanque")
    if aporte_temp <= 0:
        lista.append("fuente_que_llena_el_estanque_caudal_medido")
    if fuente == "bombeo_solar":
        lista += ["altura_real_fuente_a_estanque", "sombra_en_los_paneles"]
    if metodo != "surco":
        lista.append("calidad_del_agua_para_filtros")
    return lista



ESTIAJE_DIAS = 120                     # dias seguidos sin otra agua que la acumulada (ene a abr en el centro y sur de Chile)
CARGA_BEBEDERO_M = 3.0                 # carga minima en el bebedero para que llene por gravedad
PRESION_BEBEDERO_M = 5.0


def planificar_ganado(*, ua: float, litros_ua_dia: float, hectareas: float, relieve: dict | None,
                      ghi_kwh_m2_dia: float | None, aporte_m3_dia: float = 0.0, margen: float = 0.25) -> dict:
    """Agua de bebida para `ua` unidades animal: estanque que cubre ESTIAJE_DIAS, llevado a los bebederos por gravedad
    o con bomba solar, y numero minimo de bebederos."""
    if ua <= 0 or litros_ua_dia <= 0:
        return {"disponible": False, "motivo": "sin_ganado"}
    dia_m3 = ua * litros_ua_dia / 1000.0
    d_estiaje = dia_m3 * ESTIAJE_DIAS
    con_relieve = bool(relieve and relieve.get("disponible") and relieve.get("confiable"))
    carga = relieve["desnivel_m"] * 0.5 if con_relieve else None
    est = estanque(d_estiaje * (1 + margen), hectareas)
    cobertura = min(100.0, 100.0 * (est["volumen_util_m3"] + aporte_m3_dia * ESTIAJE_DIAS) / d_estiaje)
    combinaciones = []
    for fuente in ("gravedad", "bombeo_solar"):
        if fuente == "gravedad" and (carga is None or carga < CARGA_BEBEDERO_M):
            continue
        combo = {"fuente_presion": fuente, "cobertura_ano_seco_pct": round(cobertura, 1), "estanque": est,
                 "trabajo": TRABAJO_OBRA[fuente]}
        if fuente == "bombeo_solar":
            combo["bombeo"] = bombeo_solar(dia_m3 * FACTOR_PICO, carga or 0.0, ghi_kwh_m2_dia, PRESION_BEBEDERO_M)
        else:
            combo["cota_estanque_m"] = round(relieve["alto"]["altitud_m"] - ESTANQUE_MARGEN_CRESTA_M, 1)
            combo["carga_disponible_m"] = round(carga, 1)
        combo["verificar_en_terreno"] = (["ubicacion_estanque_fuera_de_anegamiento", "altura_real_del_estanque_al_bebedero"]
                                         + ([] if con_relieve else ["desnivel_del_predio_el_dem_de_30_m_no_alcanza"])
                                         + ([] if aporte_m3_dia > 0 else ["fuente_que_llena_el_estanque_caudal_medido"]))
        combo["confianza"] = _nivel_confianza([con_relieve, fuente == "gravedad" or bool(ghi_kwh_m2_dia), est["cabe"]])
        combo["confianza_limitada_por"] = _limites_confianza(fuente, aporte_m3_dia * ESTIAJE_DIAS)
        combinaciones.append(combo)
    if not combinaciones:
        return {"disponible": False, "motivo": "sin_combinacion"}
    combinaciones.sort(key=lambda c: (-c["cobertura_ano_seco_pct"], c["trabajo"]))
    return {"disponible": True, "demanda": {"litros_dia": round(dia_m3 * 1000), "estiaje_dias": ESTIAJE_DIAS,
                                           "estiaje_m3": round(d_estiaje)},
            "bebederos": bebederos(ua, litros_ua_dia, hectareas), "combinaciones": combinaciones[:MAX_COMBINACIONES],
            "supuestos": ["estanque_parte_lleno", "carga_gravedad_mitad_del_desnivel", "estiaje_de_120_dias"]}


def horas_sol_pico(ghi_mensual: list | None, lat: float) -> float | None:
    """Promedio de la radiacion (kWh/m2/dia) de los tres meses de verano del hemisferio del predio, que es cuando se
    riega y se bombea. Equivale a las horas sol pico del dia."""
    if not ghi_mensual or len(ghi_mensual) != 12:
        return None
    meses = (11, 0, 1) if lat < 0 else (5, 6, 7)
    return round(sum(float(ghi_mensual[m]) for m in meses) / 3, 2)
