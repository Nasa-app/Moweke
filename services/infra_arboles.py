"""
Planificar infraestructura -- arboles del predio. Con las alturas del dosel (Meta/WRI Canopy Height, services/cliente_canopy.py) y
el viento dominante (NASA POWER) calcula:
  - las cortinas existentes (hileras de arboles largas y angostas), su altura, si cruzan el viento y donde tienen huecos;
  - la zona protegida a sotavento: de 10 a 15 veces la altura de cada arbol;
  - cortinas nuevas perpendiculares al viento, separadas 10 veces la altura que alcanzaran, donde no llega la proteccion;
  - la sombra a las 14:00 del 15 de enero y cuantas vacas cubre (3,5 a 5 m2 por vaca), y una hilera de sombra si falta.

Funcion pura sobre una grilla isotropa (celda de ~3 m). Todo lo que sale es un anteproyecto: el dosel es de una imagen de hace
varios anos, con error de metros, y 'abrigo' es una regla geometrica (la proteccion real depende de la porosidad de la cortina,
que una imagen no mide). Las ESPECIES no se recomiendan aqui: faltaba la tabla de INFOR.
"""
from __future__ import annotations

import math
from datetime import date

import numpy as np

from services.infra_vigilancia import componentes

ALTURA_ARBOL_MIN_M = 3.0
CIERRE_HUECO_M = 12.0                 # dos tramos a menos de 24 m se leen como una sola cortina
CORTINA_LARGO_MIN_M = 30.0
CORTINA_ANCHO_MAX_M = 25.0
CORTINA_ELONGACION_MIN = 4.0
BOSQUETE_HA_MIN = 0.1
HUECO_MIN_M = 6.0
PROTECCION_FUERTE = 10.0              # veces la altura
PROTECCION_MAXIMA = 15.0
TRANSVERSAL_MIN_GRADOS = 45.0         # entre el eje de la cortina y el viento
BANDA_PROTEGIDA_MIN = 0.7
SEPARACION_NUEVAS = PROTECCION_FUERTE
ALTURA_OBJETIVO_M = 10.0
ALTURA_MAX_M = 30.0
ALTURA_REALISTA_M = 15.0              # techo de lo que se recomienda sin saber las especies: mas alto que esto es incierto de lograr
HILERAS_MAX_RECOMENDADA = 3           # mas hileras que esto ocupa demasiado predio: se prefiere subir la altura
ALTURAS_FIJAS_M = (6.0, 10.0, 15.0)    # alturas que se prueban siempre, ademas de las que salen del largo del predio
LARGO_MIN_NUEVA_M = 30.0
M2_VACA_MIN, M2_VACA_MAX = 3.5, 5.0
SOMBRA_FECHA = (1, 15)                # 15 de enero
SOMBRA_RADIO_M = 250.0                # el ganado usa la sombra que tiene cerca: la de un potrero lejano o la del bosque no cuenta
SOMBRA_HORA = 14.0                    # hora civil local
UTC_OFFSET_VERANO = -3.0              # Chile continental y Chiloe en verano
ELEVACION_MIN_GRADOS = 5.0
LIMITES = ["el_dosel_es_de_una_imagen_de_hace_anos_un_arbol_talado_o_plantado_despues_no_sale",
           "la_altura_tiene_error_de_varios_metros_y_el_dosel_incluye_matorral_alto_y_edificios",
           "la_proteccion_es_geometrica_10_a_15_alturas_no_mide_la_porosidad_de_la_cortina",
           "la_sombra_es_la_del_15_de_enero_a_las_14_00_hora_de_verano_sin_nubes_ni_relieve",
           "la_sombra_cuenta_tambien_la_de_bosque_denso_donde_el_ganado_puede_no_entrar",
           "no_se_recomiendan_especies_falta_la_tabla_de_INFOR"]
VERIFICAR = ["altura_y_estado_de_cada_cortina_existente",
             "especie_y_porosidad_adecuadas_para_la_zona_con_un_forestal_o_INFOR",
             "que_no_haya_lineas_electricas_cercos_o_servidumbres_bajo_las_hileras_nuevas",
             "agua_para_el_establecimiento_y_proteccion_de_las_plantas_jovenes_del_ganado"]


def _dir(az_grados: float) -> tuple[float, float]:
    """(d_fila, d_col) por celda hacia el azimut dado (0 = norte, horario); las filas crecen hacia el sur."""
    a = math.radians(az_grados)
    return -math.cos(a), math.sin(a)


def posicion_solar(lat: float, lon: float, mes: int, dia: int, hora_local: float, utc_offset: float) -> dict:
    """Azimut (grados desde el norte, horario) y elevacion del sol. Formulas de la NOAA (aproximacion de Spencer), error de decimas de grado."""
    n = date(2025, mes, dia).timetuple().tm_yday
    g = 2 * math.pi / 365 * (n - 1 + (hora_local - 12) / 24)
    ecuacion = 229.18 * (0.000075 + 0.001868 * math.cos(g) - 0.032077 * math.sin(g) - 0.014615 * math.cos(2 * g) - 0.040849 * math.sin(2 * g))
    decl = (0.006918 - 0.399912 * math.cos(g) + 0.070257 * math.sin(g) - 0.006758 * math.cos(2 * g) + 0.000907 * math.sin(2 * g)
            - 0.002697 * math.cos(3 * g) + 0.00148 * math.sin(3 * g))
    solar = hora_local * 60 + ecuacion + 4 * lon - 60 * utc_offset
    ha = math.radians(solar / 4 - 180)
    la = math.radians(lat)
    cos_cenit = math.sin(la) * math.sin(decl) + math.cos(la) * math.cos(decl) * math.cos(ha)
    elev = 90 - math.degrees(math.acos(max(-1.0, min(1.0, cos_cenit))))
    az = (math.degrees(math.atan2(math.sin(ha), math.cos(ha) * math.sin(la) - math.tan(decl) * math.cos(la))) + 180) % 360
    return {"azimut": round(az, 1), "elevacion": round(elev, 1)}


def _muestra(h: np.ndarray, filas: np.ndarray, cols: np.ndarray, d: float, dfila: float, dcol: float) -> np.ndarray:
    """h en el punto (fila, col) + d celdas en la direccion dada; 0 fuera de la grilla."""
    f = np.rint(filas + dfila * d).astype(np.int32)
    c = np.rint(cols + dcol * d).astype(np.int32)
    ok = (f >= 0) & (f < h.shape[0]) & (c >= 0) & (c < h.shape[1])
    salida = np.zeros(h.shape, dtype=h.dtype)
    salida[ok] = h[f[ok], c[ok]]
    return salida


def abrigo(h: np.ndarray, celda_m: float, viento_desde: float) -> dict:
    """Celdas a sotavento de algun arbol: a menos de 10 alturas (fuerte) o de 15 (maxima), en la direccion del viento."""
    arbol = h >= ALTURA_ARBOL_MIN_M
    fuerte, maxima = np.zeros(h.shape, bool), np.zeros(h.shape, bool)
    if not arbol.any():
        return {"fuerte": fuerte, "maxima": maxima}
    dfila, dcol = _dir(viento_desde)                      # hacia donde VIENE el viento: ahi esta el arbol que abriga
    filas, cols = np.indices(h.shape)
    ht = np.where(arbol, h, 0.0)
    for d in range(1, int(math.ceil(PROTECCION_MAXIMA * float(ht.max()) / celda_m)) + 1):
        alt = _muestra(ht, filas, cols, d, dfila, dcol)
        dist = d * celda_m
        fuerte |= (alt > 0) & (dist <= PROTECCION_FUERTE * alt)
        maxima |= (alt > 0) & (dist <= PROTECCION_MAXIMA * alt)
    return {"fuerte": fuerte, "maxima": maxima}


def sombra(h: np.ndarray, celda_m: float, az_sol: float, elevacion: float) -> np.ndarray:
    """Celdas a la sombra de algun arbol (o bajo su copa): el rayo hacia el sol topa con un arbol mas alto que la linea de vision."""
    arbol = h >= ALTURA_ARBOL_MIN_M
    sombreada = arbol.copy()
    if not arbol.any() or elevacion < ELEVACION_MIN_GRADOS:
        return sombreada
    tan_e = math.tan(math.radians(elevacion))
    dfila, dcol = _dir(az_sol)
    filas, cols = np.indices(h.shape)
    ht = np.where(arbol, h, 0.0)
    for d in range(1, int(math.ceil(float(ht.max()) / tan_e / celda_m)) + 1):
        alt = _muestra(ht, filas, cols, d, dfila, dcol)
        sombreada |= (alt > 0) & (alt >= d * celda_m * tan_e)
    return sombreada


def _dilatar(m: np.ndarray, n: int) -> np.ndarray:
    for _ in range(n):
        p = np.pad(m, 1)
        m = sum(p[i:i + m.shape[0], j:j + m.shape[1]] for i in range(3) for j in range(3)) > 0
    return m


def cerrar(m: np.ndarray, n: int) -> np.ndarray:
    """Cierre morfologico: une tramos separados por menos de 2n celdas."""
    return ~_dilatar(~_dilatar(m, n), n) if n else m


def _lonlat(transform, fila: float, col: float) -> list[float]:
    from services.cliente_canopy import de_mercator
    x = transform.c + (col + 0.5) * transform.a
    y = transform.f + (fila + 0.5) * transform.e
    lon, lat = de_mercator(x, y)
    return [round(lon, 6), round(lat, 6)]


def _angulo_entre_ejes(a: float, b: float) -> float:
    """Angulo agudo (0 a 90) entre dos rectas dadas por sus azimuts."""
    d = abs(a - b) % 180
    return min(d, 180 - d)


def cortinas_existentes(h: np.ndarray, celda_m: float, predio: np.ndarray, transform, viento_desde: float | None) -> dict:
    """Hileras de arboles largas y angostas dentro del predio (o que lo tocan), y los bosquetes mas anchos."""
    arbol = h >= ALTURA_ARBOL_MIN_M
    cerrado = cerrar(arbol, int(math.ceil(CIERRE_HUECO_M / celda_m)))
    cortinas, bosquetes = [], []
    for grupo in componentes(cerrado & _dilatar(predio, 1)):
        f, c = grupo[:, 0].astype(float), grupo[:, 1].astype(float)
        if not predio[grupo[:, 0], grupo[:, 1]].any():
            continue
        orig = arbol[grupo[:, 0], grupo[:, 1]]
        if orig.sum() < 3:
            continue
        x, y = c * celda_m, -f * celda_m
        cov = np.cov(np.vstack([x, y])) if len(x) > 2 else np.zeros((2, 2))
        valores, vectores = np.linalg.eigh(cov)
        largo, ancho = math.sqrt(12 * max(valores[1], 0)), math.sqrt(12 * max(valores[0], 0))
        area_ha = len(grupo) * celda_m ** 2 / 1e4
        altura = float(np.percentile(h[grupo[:, 0], grupo[:, 1]][orig], 90))
        eje = vectores[:, 1]
        azim = math.degrees(math.atan2(eje[0], eje[1])) % 180
        if largo >= CORTINA_LARGO_MIN_M and ancho <= CORTINA_ANCHO_MAX_M and largo / max(ancho, celda_m) >= CORTINA_ELONGACION_MIN:
            s = (x - x.mean()) * eje[0] + (y - y.mean()) * eje[1]
            so = s[orig]
            bins = np.arange(math.floor(so.min() / celda_m), math.floor(so.max() / celda_m) + 1)
            llenos = set(np.floor(so / celda_m).astype(int).tolist())
            huecos, corrida = [], []
            for b in range(int(bins[0]), int(bins[-1]) + 1):
                if b in llenos:
                    if corrida and len(corrida) * celda_m >= HUECO_MIN_M:
                        huecos.append(corrida)
                    corrida = []
                else:
                    corrida.append(b)
            cx, cy = x.mean(), y.mean()
            lista = []
            for corr in huecos:
                sm = (corr[0] + corr[-1] + 1) / 2 * celda_m
                px, py = cx + sm * eje[0], cy + sm * eje[1]
                lista.append({"largo_m": round(len(corr) * celda_m), "punto": _lonlat(transform, -py / celda_m, px / celda_m)})
            angulo = None if viento_desde is None else _angulo_entre_ejes(azim, viento_desde)
            cortinas.append({
                "centro": _lonlat(transform, f.mean(), c.mean()), "largo_m": round(largo), "ancho_m": round(ancho),
                "altura_m": round(altura, 1), "azimut_eje": round(azim), "continuidad_pct": round(100 * len(llenos) / len(bins)),
                "huecos": lista, "angulo_con_viento": None if angulo is None else round(angulo),
                "transversal_al_viento": None if angulo is None else angulo >= TRANSVERSAL_MIN_GRADOS,
                "proteccion_m": {"fuerte": round(PROTECCION_FUERTE * altura), "maxima": round(PROTECCION_MAXIMA * altura)}})
        elif area_ha >= BOSQUETE_HA_MIN:
            bosquetes.append({"centro": _lonlat(transform, f.mean(), c.mean()), "area_ha": round(area_ha, 2), "altura_m": round(altura, 1)})
    cortinas.sort(key=lambda k: -k["largo_m"])
    bosquetes.sort(key=lambda k: -k["area_ha"])
    return {"cortinas": cortinas, "bosquetes": bosquetes}


def cortinas_nuevas(h: np.ndarray, celda_m: float, predio: np.ndarray, transform, viento_desde: float, altura_m: float,
                    protegido: np.ndarray) -> dict:
    """Hileras perpendiculares al viento, la primera en el borde de donde viene y las siguientes cada 10 alturas, saltando las
    franjas que ya estan protegidas (>= 70 %). Devuelve las hileras y las celdas que ocuparian."""
    filas, cols = np.indices(h.shape)
    x, y = cols * celda_m, -filas * celda_m
    a = math.radians(viento_desde)
    w = -(x * math.sin(a) + y * math.cos(a))                       # crece a favor del viento
    s = x * math.cos(a) - y * math.sin(a)                          # a lo largo de la hilera
    libre = predio & (h < ALTURA_ARBOL_MIN_M)
    if not predio.any():
        return {"hileras": [], "celdas": np.zeros(h.shape, bool)}
    wmin, wmax = float(w[predio].min()), float(w[predio].max())
    ocupadas = np.zeros(h.shape, bool)
    hileras = []
    wc = wmin + celda_m
    while wc <= wmax:
        banda = predio & (np.abs(w - wc) <= celda_m / 2)
        if banda.sum() * celda_m < LARGO_MIN_NUEVA_M or protegido[banda].mean() >= BANDA_PROTEGIDA_MIN:
            wc += celda_m
            continue
        utiles = banda & libre
        orden = np.argsort(s[utiles])
        sf, ff, cc = s[utiles][orden], filas[utiles][orden], cols[utiles][orden]
        cortes = np.nonzero(np.diff(sf) > 3 * celda_m)[0] + 1
        for tramo in np.split(np.arange(len(sf)), cortes):
            if len(tramo) * celda_m < LARGO_MIN_NUEVA_M:
                continue
            i0, i1 = tramo[0], tramo[-1]
            hileras.append({"desde": _lonlat(transform, ff[i0], cc[i0]), "hasta": _lonlat(transform, ff[i1], cc[i1]),
                            "largo_m": round(len(tramo) * celda_m), "altura_objetivo_m": altura_m,
                            "arboles_aprox": int(len(tramo) * celda_m / 3)})
            ocupadas[ff[tramo], cc[tramo]] = True
        wc += SEPARACION_NUEVAS * altura_m
    return {"hileras": hileras, "celdas": ocupadas}


def sombra_ganado(h: np.ndarray, celda_m: float, predio: np.ndarray, transform, lat: float, lon: float, vacas: int | None,
                  altura_m: float, punto_animales: tuple[int, int] | None) -> dict:
    sol = posicion_solar(lat, lon, SOMBRA_FECHA[0], SOMBRA_FECHA[1], SOMBRA_HORA, UTC_OFFSET_VERANO)
    if sol["elevacion"] < ELEVACION_MIN_GRADOS:
        return {"disponible": False, "motivo": "sol_muy_bajo", "sol": sol}
    en_sombra = sombra(h, celda_m, sol["azimut"], sol["elevacion"]) & predio
    f0, c0 = np.argwhere(predio).mean(axis=0) if punto_animales is None else punto_animales
    ff, cc = np.indices(h.shape)
    cerca = np.hypot(ff - f0, cc - c0) * celda_m <= SOMBRA_RADIO_M
    util = en_sombra & (h < ALTURA_ARBOL_MIN_M) & cerca          # sombra sobre suelo abierto y cerca de los animales
    area = float(util.sum() * celda_m ** 2)
    r = {"disponible": True, "sol": {**sol, "fecha": "15 de enero", "hora_local": "14:00", "utc": UTC_OFFSET_VERANO},
         "area_sombra_m2": round(area), "area_sombra_predio_m2": round(float(en_sombra.sum() * celda_m ** 2)),
         "criterio": {"radio_m": SOMBRA_RADIO_M, "suelo": "abierto, sin contar la sombra dentro del bosque",
                      "referencia": "el punto de los animales" if punto_animales is not None else "el centro del predio"},
         "vacas_cubiertas": {"min": int(area // M2_VACA_MAX), "max": int(area // M2_VACA_MIN)},
         "m2_por_vaca": [M2_VACA_MIN, M2_VACA_MAX]}
    if vacas:
        falta_max, falta_min = max(0.0, vacas * M2_VACA_MAX - area), max(0.0, vacas * M2_VACA_MIN - area)
        r.update(vacas=vacas, necesario_m2={"min": round(vacas * M2_VACA_MIN), "max": round(vacas * M2_VACA_MAX)},
                 deficit_m2={"min": round(falta_min), "max": round(falta_max)}, cubre=falta_max == 0)
        if falta_max > 0:
            ancho = altura_m / math.tan(math.radians(sol["elevacion"]))                # sombra de una hilera perpendicular al sol
            largo = falta_max / ancho
            f, c = f0, c0
            dfila, dcol = _dir(sol["azimut"])
            fc, cc_ = f + dfila * (ancho / 2 + 3) / celda_m, c + dcol * (ancho / 2 + 3) / celda_m     # hacia el sol: su sombra cae sobre el animal
            pf, pc = _dir((sol["azimut"] + 90) % 360)
            mitad = largo / 2 / celda_m
            r["hilera_sugerida"] = {"desde": _lonlat(transform, fc - pf * mitad, cc_ - pc * mitad), "hasta": _lonlat(transform, fc + pf * mitad, cc_ + pc * mitad),
                                    "largo_m": round(largo), "altura_objetivo_m": altura_m, "ancho_sombra_m": round(ancho, 1),
                                    "orientada_a": "perpendicular al sol de las 14:00",
                                    "ubicada_en": "centro del predio" if punto_animales is None else "el punto de los animales"}
    return r


def _con_cortinas(h, celda_m, predio, transform, desde, altura, protegido_actual, base):
    """Las hileras nuevas de `altura` m y el abrigo que darian, en % de la parte del predio sin arbolado."""
    nuevas = cortinas_nuevas(h, celda_m, predio, transform, desde, altura, protegido_actual)
    a2 = abrigo(np.where(nuevas["celdas"], np.maximum(h, altura), h), celda_m, desde)
    pct = lambda m: round(100 * float((m & base).sum() / max(base.sum(), 1)), 1)
    return nuevas, {"fuerte_pct": pct(a2["fuerte"]), "maxima_pct": pct(a2["maxima"])}


def profundidad_al_viento(celda_m: float, predio: np.ndarray, viento_desde: float) -> float:
    """Cuantos metros mide el predio en la direccion del viento dominante."""
    filas, cols = np.indices(predio.shape)
    a = math.radians(viento_desde)
    w = -(cols * celda_m * math.sin(a) + (-filas * celda_m) * math.cos(a))
    return float(w[predio].max() - w[predio].min()) + celda_m if predio.any() else 0.0


def alturas_sugeridas(h, celda_m, predio, transform, desde, lat, lon, protegido_actual, base) -> dict:
    """Que altura de hilera haria falta. Para que una hilera en el borde de donde viene el viento abrigue todo el predio, el predio no
    puede medir mas de 10 a 15 alturas en esa direccion: la altura minima es profundidad / 15 (abrigo maximo) o / 10 (abrigo fuerte).
    Se prueban esas dos y unas fijas con la simulacion completa (hileras cada 10 alturas, descontando lo que ya esta abrigado) y se
    recomienda la menor que deja abrigado al menos el 70 % del predio sin arbolado. Es la altura que HACE FALTA, no la que se logra:
    cuanto crece cada especie en la zona queda para la tabla de INFOR."""
    fondo = profundidad_al_viento(celda_m, predio, desde)
    sol = posicion_solar(lat, lon, SOMBRA_FECHA[0], SOMBRA_FECHA[1], SOMBRA_HORA, UTC_OFFSET_VERANO)
    tan_sol = math.tan(math.radians(sol["elevacion"])) if sol["elevacion"] >= ELEVACION_MIN_GRADOS else None
    minimas = {"para_abrigo_fuerte_m": round(fondo / PROTECCION_FUERTE, 1), "para_abrigo_maximo_m": round(fondo / PROTECCION_MAXIMA, 1)}
    candidatas = sorted({float(min(ALTURA_MAX_M, max(ALTURA_ARBOL_MIN_M, round(v)))) for v in
                         (fondo / PROTECCION_MAXIMA, fondo / PROTECCION_FUERTE, *ALTURAS_FIJAS_M)})
    opciones = []
    for altura in candidatas:
        nuevas, a2 = _con_cortinas(h, celda_m, predio, transform, desde, altura, protegido_actual, base)
        opciones.append({"altura_m": altura, "hileras": len(nuevas["hileras"]), "metros_totales": sum(x["largo_m"] for x in nuevas["hileras"]),
                         "separacion_m": round(SEPARACION_NUEVAS * altura), "abrigo_fuerte_pct": a2["fuerte_pct"], "abrigo_maximo_pct": a2["maxima_pct"],
                         "sombra_largo_m": None if tan_sol is None else round(altura / tan_sol, 1)})
    for o in opciones:
        o["realista"] = o["altura_m"] <= ALTURA_REALISTA_M
    posibles = [o for o in opciones if o["realista"]] or opciones[:1]
    suficientes = [o for o in posibles if o["abrigo_maximo_pct"] >= 100 * BANDA_PROTEGIDA_MIN]
    pocas = [o for o in suficientes if o["hileras"] <= HILERAS_MAX_RECOMENDADA]
    recomendada = (min(pocas, key=lambda o: o["altura_m"]) if pocas
               else min(suficientes, key=lambda o: (o["hileras"], o["altura_m"])) if suficientes
               else max(posibles, key=lambda o: o["abrigo_maximo_pct"]))
    una_hilera = minimas["para_abrigo_maximo_m"] <= ALTURA_REALISTA_M
    return {"profundidad_al_viento_m": round(fondo), "minimas": minimas, "opciones": opciones,
            "recomendada_m": recomendada["altura_m"], "alcanza": bool(suficientes), "una_hilera_alcanza": una_hilera,
            "nota": ("Es la altura que haría falta, no la que se logra: cuánto crece cada especie en la zona se confirma con las especies. "
                     + ("" if una_hilera else f"El predio es muy profundo al viento: una sola hilera pediría {minimas['para_abrigo_maximo_m']} a "
                        f"{minimas['para_abrigo_fuerte_m']} m, más de lo que se recomienda ({ALTURA_REALISTA_M:.0f} m); se proponen {recomendada['hileras']} "
                        f"hileras de {recomendada['altura_m']:.0f} m.")),
            "tope_m": ALTURA_MAX_M, "altura_realista_m": ALTURA_REALISTA_M}


def planificar(*, h: np.ndarray, celda_m: float, predio: np.ndarray, transform, lat: float, lon: float, viento: dict | None,
               altura_objetivo_m: float | None = None, vacas: int | None = None,
               punto_animales: tuple[int, int] | None = None) -> dict:
    if predio.sum() < 20:
        return {"disponible": False, "motivo": "predio_muy_chico"}
    ha = float(predio.sum() * celda_m ** 2 / 1e4)
    arbol_en = (h >= ALTURA_ARBOL_MIN_M) & predio
    r: dict = {"disponible": True, "celda_m": round(celda_m, 1), "predio_ha": round(ha, 1),
               "arbolado_en_predio_pct": round(100 * float(arbol_en.sum() / predio.sum()), 1)}
    desde = None if viento is None else float(viento["desde_grados"])
    r["viento"] = viento
    r.update(cortinas_existentes(h, celda_m, predio, transform, desde))
    origen = "indicada" if altura_objetivo_m is not None else "por_defecto"
    if desde is not None:
        a = abrigo(h, celda_m, desde)
        base = predio & ~arbol_en
        pct = lambda m: round(100 * float((m & base).sum() / max(base.sum(), 1)), 1)
        r["alturas_sugeridas"] = alturas_sugeridas(h, celda_m, predio, transform, desde, lat, lon, a["maxima"], base)
        if altura_objetivo_m is None:
            altura_objetivo_m, origen = r["alturas_sugeridas"]["recomendada_m"], "sugerida"
        nuevas, con_nuevas = _con_cortinas(h, celda_m, predio, transform, desde, altura_objetivo_m, a["maxima"], base)
        r["proteccion"] = {"fuerte_pct": pct(a["fuerte"]), "maxima_pct": pct(a["maxima"]), "regla": "10 a 15 veces la altura a sotavento",
                           "con_cortinas_nuevas": con_nuevas}
        r["cortinas_nuevas"] = {"hileras": nuevas["hileras"], "metros_totales": sum(x["largo_m"] for x in nuevas["hileras"]),
                                "separacion_m": round(SEPARACION_NUEVAS * altura_objetivo_m), "altura_objetivo_m": altura_objetivo_m,
                                "orientacion": "perpendicular al viento dominante"}
    else:
        r["proteccion"] = {"disponible": False, "motivo": "sin_viento"}
        r["cortinas_nuevas"] = {"hileras": [], "motivo": "sin_viento"}
    if altura_objetivo_m is None:
        altura_objetivo_m = ALTURA_OBJETIVO_M
    r["altura_objetivo"] = {"metros": altura_objetivo_m, "origen": origen}
    r["sombra_ganado"] = sombra_ganado(h, celda_m, predio, transform, lat, lon, vacas, altura_objetivo_m, punto_animales)
    r["especies"] = {"disponible": False, "motivo": "falta_tabla_infor",
                     "detalle": "No encontré agroforesteria/tablas-arboles-del-predio.xlsx; sin esa tabla no recomiendo especies."}
    r["confianza"] = "media" if desde is not None and ha >= 2.0 else "baja"
    r["verificar_en_terreno"] = VERIFICAR
    r["limites"] = LIMITES
    return r
