"""
Planificar infraestructura -- vigilancia del entorno. Compara dos ventanas de Sentinel-2 (NDVI) y Sentinel-1 (radar) sobre las
zonas que rodean al predio y avisa de lo que cambio: tala, tranques, movimiento de tierra y anegamiento desde 0,5 ha.

Zonas (todas fuera del predio):
  - cuenca aguas arriba: lo que drena hacia el predio segun el DEM GLO-30 (con depresiones rellenadas), hasta 3 km del limite
    o 5 km2, lo que se alcance primero;
  - anillo de 500 m alrededor del limite;
  - franja de 300 m en el lado de donde sopla el viento dominante (POWER, MERRA-2), +-67,5 grados;
  - fuego a 2 km: lo trae FIRMS, no este modulo.

Funcion pura: recibe las grillas ya leidas. Los umbrales son criterio de diseno, no medidas; cada aviso lleva `confianza`
(nunca alta: son pasadas satelitales sin foto ni visita) y `verificar_en_terreno`. Una ventana nublada no detecta nada, y eso
no es lo mismo que "no paso nada": `cobertura` dice cuanto se pudo mirar.
"""
from __future__ import annotations

import heapq
import math
from collections import deque

import numpy as np
from rasterio.features import shapes
from rasterio.transform import Affine
from rasterio.transform import xy

ANILLO_M = 500.0
FRANJA_VIENTO_M = 300.0
FRANJA_VIENTO_ABERTURA_GRADOS = 67.5
CUENCA_TOPE_M = 3000.0
CUENCA_TOPE_KM2 = 5.0
FUEGO_M = 2000.0
AREA_MIN_M2 = 5000.0                  # 0,5 ha
DIAS_VENTANA_DESPUES = 30
DIAS_VENTANA_ANTES = 60               # los 60 dias previos a la ventana de despues
COBERTURA_MIN = 0.4                   # bajo esta fraccion de pixeles con dato en alguna ventana, no hay deteccion que valga

NDVI_VEG_ANTES_MIN = 0.45             # lo que habia era vegetacion
CAIDA_NDVI_TALA = 0.30
NDVI_SUELO_DESPUES_MAX = 0.25         # lo que hay despues es suelo o rastrojo
CAIDA_NDVI_TIERRA = 0.25
AGUA_VV_DB = -18.0                    # el agua abierta y calma devuelve muy poco al radar
AGUA_VH_DB = -24.0
AGUA_CAIDA_VV_DB = 5.0
HAND_ANEGABLE_M = 2.0
CLASE_ARBOLADO, CLASE_CULTIVO, CLASE_URBANO, CLASE_AGUA = 10, 40, 50, 80          # ESA WorldCover
SECTORES = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSO", "SO", "OSO", "O", "ONO", "NO", "NNO"]
DIAS_VIENTO_MIN = 120
LIMITE_PIXELES_DISTANCIA = 400

ZONAS = ("franja_viento", "anillo_500m", "cuenca_aguas_arriba")                       # de mas a menos prioridad
TIPOS = ("tala", "tranque", "movimiento_tierra", "anegamiento")

POR_QUE_IMPORTA = {
    "tala": "Menos cobertura aguas arriba aumenta la escorrentía y el arrastre de sedimentos hacia el predio.",
    "tranque": "Un tranque aguas arriba puede retener o desviar agua que hoy llega al predio y, si cede, soltarla de golpe.",
    "movimiento_tierra": "Suelo removido aguas arriba arrastra sedimento a canales y estanques, y puede alterar el drenaje.",
    "anegamiento": "Una zona baja anegada cerca del predio afecta caminos, desagües y la salud del ganado.",
}
VERIFICAR = {
    "tala": ["si_es_bosque_nativo_la_corta_exige_plan_de_manejo_aprobado_por_conaf_ley_20283_art_5",
             "si_fue_cosecha_de_plantacion_o_una_tala_ilegal"],
    "tranque": ["si_es_un_tranque_nuevo_un_embalse_natural_o_una_zona_inundada_temporalmente",
                "si_requiere_autorizacion_de_la_dga_ley_21759"],
    "movimiento_tierra": ["si_es_arado_cosecha_camino_o_excavacion", "hacia_donde_drena_el_suelo_removido"],
    "anegamiento": ["si_el_agua_persiste_o_fue_de_una_lluvia_fuerte", "por_donde_entra_y_por_donde_sale_el_agua"],
}
LIMITES = ["la_resolucion_es_10_m_y_el_minimo_de_cambio_0_5_ha",
           "una_ventana_con_nubes_no_detecta_nada_y_eso_no_equivale_a_que_no_haya_cambios",
           "el_tipo_de_cambio_es_una_hipotesis_a_partir_de_NDVI_y_radar_no_una_verificacion",
           "el_viento_es_el_regional_de_MERRA_2_a_50_km_no_el_del_predio"]


def _n(x: float, d: int = 1) -> str:
    return f"{x:.{d}f}".replace(".", ",")


def _mes_dia(iso: str) -> str:
    meses = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]
    return f"{int(iso[8:10])} {meses[int(iso[5:7]) - 1]}"


def _metros(transform, lat: float) -> tuple[float, float]:
    return abs(transform.a) * 111_320 * math.cos(math.radians(lat)), abs(transform.e) * 110_540


# ------------------------------------------------------------------ contornos

CONTORNO_FACTOR = 3                   # las zonas se dibujan a 30 m: el borde de 10 m pesa mucho y no se ve a esa escala


def contorno(mascara: np.ndarray, transform, lat: float, factor: int = CONTORNO_FACTOR, area_min_m2: float = AREA_MIN_M2) -> dict | None:
    """La mascara como MultiPolygon GeoJSON (lon/lat, 6 decimales), para dibujarla. Se agrupa en bloques de `factor` px (un
    bloque cuenta si tiene algun pixel marcado) y se descartan los trozos de menos de `area_min_m2`. Conserva los huecos: el
    anillo lleva el predio adentro. None si no queda nada."""
    m = np.asarray(mascara, bool)
    if not m.any():
        return None
    if factor > 1:
        alto, ancho = -(-m.shape[0] // factor) * factor, -(-m.shape[1] // factor) * factor
        relleno = np.zeros((alto, ancho), bool)
        relleno[:m.shape[0], :m.shape[1]] = m
        m = relleno.reshape(alto // factor, factor, ancho // factor, factor).any(axis=(1, 3))
        transform = transform @ Affine.scale(factor)
    dx, dy = _metros(transform, lat)
    poligonos = []
    for geom, valor in shapes(m.astype(np.uint8), mask=m, transform=transform, connectivity=8):
        if not valor:
            continue
        anillos = [[[round(x, 6), round(y, 6)] for x, y in anillo] for anillo in geom["coordinates"]]
        if _area_px(anillos[0], transform) * dx * dy < area_min_m2:
            continue
        poligonos.append(anillos)
    return {"type": "MultiPolygon", "coordinates": poligonos} if poligonos else None


def _area_px(anillo: list, transform) -> float:
    """Area de un anillo en pixeles de `transform` (formula del cordon)."""
    s = sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(anillo, anillo[1:]))
    return abs(s) / 2 / abs(transform.a * transform.e)


# ------------------------------------------------------------------ viento

def viento_dominante(dirs, vels, dias_min: int = DIAS_VIENTO_MIN) -> dict | None:
    """Sector (de 16) de donde sopla mas seguido y direccion media dentro de el. `dirs` en grados desde donde sopla."""
    d, v = np.asarray(dirs, float), np.asarray(vels, float)
    ok = np.isfinite(d) & np.isfinite(v)
    if ok.sum() < dias_min:
        return None
    d, v = d[ok], v[ok]
    sector = np.floor(((d + 11.25) % 360) / 22.5).astype(int)
    cuentas = np.bincount(sector, minlength=16)
    mejor = int(np.argmax(cuentas))
    en = sector == mejor
    ang = np.radians(d[en])
    media = math.degrees(math.atan2(np.sin(ang).mean(), np.cos(ang).mean())) % 360
    return {"desde_grados": round(media), "sector": SECTORES[mejor], "frecuencia_pct": round(100 * cuentas[mejor] / ok.sum()),
            "velocidad_media_ms": round(float(v.mean()), 1), "dias": int(ok.sum()),
            "fuente": "NASA POWER (MERRA-2), 0,5 x 0,625 grados"}


# ------------------------------------------------------------------ geometria

def distancia_al_predio(predio: np.ndarray, dx: float, dy: float) -> np.ndarray:
    """Metros desde cada celda hasta el borde del predio (0 dentro). Se mide contra los pixeles del borde, submuestreados
    a LIMITE_PIXELES_DISTANCIA como mucho: el error es de unos pocos metros."""
    arriba = np.zeros_like(predio)
    arriba[1:] = predio[:-1]
    abajo = np.zeros_like(predio)
    abajo[:-1] = predio[1:]
    izq = np.zeros_like(predio)
    izq[:, 1:] = predio[:, :-1]
    der = np.zeros_like(predio)
    der[:, :-1] = predio[:, 1:]
    borde = np.argwhere(predio & ~(arriba & abajo & izq & der))
    if not len(borde):
        return np.full(predio.shape, np.inf)
    if len(borde) > LIMITE_PIXELES_DISTANCIA:
        borde = borde[np.linspace(0, len(borde) - 1, LIMITE_PIXELES_DISTANCIA).astype(int)]
    filas, cols = np.indices(predio.shape)
    salida = np.full(predio.shape, np.inf, dtype=np.float32)
    for f, c in borde:
        np.minimum(salida, np.hypot((filas - f) * dy, (cols - c) * dx).astype(np.float32), out=salida)
    salida[predio] = 0.0
    return salida


def rellenar_depresiones(z: np.ndarray, valido: np.ndarray, eps: float = 1e-3) -> np.ndarray:
    """Priority-flood (Barnes et al.) con epsilon: toda celda queda con un camino cuesta abajo hasta el borde del dominio."""
    filas, cols = z.shape
    lleno = np.where(valido, z, np.inf).astype(float)
    visto = np.zeros(z.shape, bool)
    cola: list[tuple[float, int, int]] = []
    for f in range(filas):
        for c in range(cols):
            if valido[f, c] and (f in (0, filas - 1) or c in (0, cols - 1) or not valido[max(f - 1, 0):f + 2, max(c - 1, 0):c + 2].all()):
                heapq.heappush(cola, (lleno[f, c], f, c))
                visto[f, c] = True
    while cola:
        h, f, c = heapq.heappop(cola)
        for df in (-1, 0, 1):
            for dc in (-1, 0, 1):
                g, k = f + df, c + dc
                if (df or dc) and 0 <= g < filas and 0 <= k < cols and valido[g, k] and not visto[g, k]:
                    visto[g, k] = True
                    lleno[g, k] = max(lleno[g, k], h + eps)
                    heapq.heappush(cola, (lleno[g, k], g, k))
    return np.where(valido, lleno, np.nan)


def aguas_arriba(z: np.ndarray, dentro: np.ndarray, dx: float, dy: float) -> np.ndarray:
    """Celdas del DEM (fuera del predio) cuyo flujo D8 llega al predio, con las depresiones rellenadas. Sin topes todavia."""
    valido = np.isfinite(z) & (z > -100)
    lleno = rellenar_depresiones(np.where(valido, z, np.nan), valido)
    filas, cols = z.shape
    llega = dentro.copy()
    orden = np.argsort(np.where(valido, lleno, np.inf), axis=None)
    for idx in orden:
        f, c = divmod(int(idx), cols)
        if not valido[f, c] or llega[f, c]:
            continue
        mejor, dest = 0.0, None
        for df in (-1, 0, 1):
            for dc in (-1, 0, 1):
                g, k = f + df, c + dc
                if (df or dc) and 0 <= g < filas and 0 <= k < cols and valido[g, k]:
                    pend = (lleno[f, c] - lleno[g, k]) / math.hypot(df * dy, dc * dx)
                    if pend > mejor:
                        mejor, dest = pend, (g, k)
        if dest is not None and llega[dest]:
            llega[f, c] = True
    return llega & ~dentro


def zonas(predio: np.ndarray, dx: float, dy: float, transform, cuenca: np.ndarray | None, viento: dict | None) -> dict:
    """Mascaras de cada zona sobre la grilla de los rasters y datos de la cuenca. `cuenca` ya viene en esa grilla."""
    dist = distancia_al_predio(predio, dx, dy)
    anillo = (dist > 0) & (dist <= ANILLO_M)
    franja = np.zeros_like(predio)
    if viento is not None:
        filas, cols = np.nonzero(predio)
        cf, cc = filas.mean(), cols.mean()
        ff, cs = np.indices(predio.shape)
        rumbo = (np.degrees(np.arctan2((cs - cc) * dx, -(ff - cf) * dy))) % 360          # 0 = norte, horario
        dif = np.abs((rumbo - viento["desde_grados"] + 180) % 360 - 180)
        franja = (dist > 0) & (dist <= FRANJA_VIENTO_M) & (dif <= FRANJA_VIENTO_ABERTURA_GRADOS)
    cuenca_ok, truncada = np.zeros_like(predio), None
    if cuenca is not None:
        cand = cuenca & ~predio
        if (cand & (dist > CUENCA_TOPE_M)).any():
            truncada = "distancia"
        cand &= dist <= CUENCA_TOPE_M
        area_px = dx * dy
        if cand.sum() * area_px > CUENCA_TOPE_KM2 * 1e6:
            truncada = "area"
            idx = np.argwhere(cand)
            orden = np.argsort(dist[cand])[: int(CUENCA_TOPE_KM2 * 1e6 / area_px)]
            cand = np.zeros_like(cand)
            cand[idx[orden][:, 0], idx[orden][:, 1]] = True
        cuenca_ok = cand
    return {"franja_viento": franja, "anillo_500m": anillo, "cuenca_aguas_arriba": cuenca_ok, "distancia_m": dist,
            "cuenca": None if cuenca is None else {"area_km2": round(float(cuenca_ok.sum() * dx * dy / 1e6), 2),
                                                     "truncada_por": truncada, "tope_km": CUENCA_TOPE_M / 1000,
                                                     "tope_km2": CUENCA_TOPE_KM2}}


# ------------------------------------------------------------------ deteccion

def _mayoria(m: np.ndarray, minimo: int = 5) -> np.ndarray:
    """Un pixel queda si al menos `minimo` de los 9 de su vecindad estan marcados: quita el ruido de a un pixel."""
    p = np.pad(m.astype(np.int8), 1)
    suma = sum(p[i:i + m.shape[0], j:j + m.shape[1]] for i in range(3) for j in range(3))
    return suma >= minimo


def componentes(m: np.ndarray) -> list[np.ndarray]:
    """Grupos de pixeles contiguos (8 vecinos) de una mascara, como arreglos de (fila, col)."""
    visto = np.zeros(m.shape, bool)
    grupos = []
    for f0, c0 in np.argwhere(m):
        if visto[f0, c0]:
            continue
        cola, pix = deque([(f0, c0)]), []
        visto[f0, c0] = True
        while cola:
            f, c = cola.popleft()
            pix.append((f, c))
            for df in (-1, 0, 1):
                for dc in (-1, 0, 1):
                    g, k = f + df, c + dc
                    if 0 <= g < m.shape[0] and 0 <= k < m.shape[1] and m[g, k] and not visto[g, k]:
                        visto[g, k] = True
                        cola.append((g, k))
        grupos.append(np.array(pix))
    return grupos


def _cobertura(n: np.ndarray, zona: np.ndarray) -> float:
    return float((n[zona] > 0).mean()) if zona.any() else 0.0


def detectar(*, transform, lat: float, predio: np.ndarray, zona: dict, ndvi_antes, n_antes, ndvi_despues, n_despues,
             vv_antes, vh_antes, vv_despues, vh_despues, n_radar_antes, n_radar_despues, clase=None, hand=None,
             ventanas: dict) -> dict:
    """Cambios de las dos ventanas en las zonas de vigilancia. Todas las grillas tienen la misma forma."""
    dx, dy = _metros(transform, lat)
    px_ha = dx * dy / 1e4
    vigilada = zona["franja_viento"] | zona["anillo_500m"] | zona["cuenca_aguas_arriba"]
    cob = {"optico": round(min(_cobertura(n_antes, vigilada), _cobertura(n_despues, vigilada)), 2),
           "radar": round(min(_cobertura(n_radar_antes, vigilada), _cobertura(n_radar_despues, vigilada)), 2)}
    util = {"optico": cob["optico"] >= COBERTURA_MIN, "radar": cob["radar"] >= COBERTURA_MIN}
    clase_a = clase if clase is not None else np.zeros(predio.shape)
    d_ndvi = ndvi_despues - ndvi_antes
    hay_o = (n_antes > 0) & (n_despues > 0) & np.isfinite(d_ndvi) & vigilada
    hay_r = (n_radar_antes > 0) & (n_radar_despues > 0) & np.isfinite(vv_despues) & np.isfinite(vv_antes) & vigilada
    d_vv = vv_despues - vv_antes
    banderas: dict[str, np.ndarray] = {}
    agua = np.zeros(predio.shape, bool)
    if util["radar"]:
        agua = hay_r & (vv_despues <= AGUA_VV_DB) & (vh_despues <= AGUA_VH_DB) & (d_vv <= -AGUA_CAIDA_VV_DB) & (clase_a != CLASE_AGUA)
    if util["optico"]:
        perdida = hay_o & (ndvi_antes >= NDVI_VEG_ANTES_MIN) & (d_ndvi <= -CAIDA_NDVI_TALA)
        banderas["tala"] = perdida & (clase_a == CLASE_ARBOLADO) & ~agua
        # el agua nueva tambien baja el NDVI: si el radar la reconoce, no es suelo removido
        banderas["movimiento_tierra"] = (hay_o & (ndvi_antes >= NDVI_VEG_ANTES_MIN - 0.1) & (d_ndvi <= -CAIDA_NDVI_TIERRA) & ~agua
                                         & (ndvi_despues < NDVI_SUELO_DESPUES_MAX) & ~np.isin(clase_a, (CLASE_ARBOLADO, CLASE_CULTIVO, CLASE_URBANO, CLASE_AGUA)))
    if util["radar"]:
        en_bajo = (np.isfinite(hand) & (hand < HAND_ANEGABLE_M)) if hand is not None else np.zeros(predio.shape, bool)
        banderas["anegamiento"] = agua & en_bajo
        banderas["tranque"] = agua & ~en_bajo
    avisos = []
    for tipo, m in banderas.items():
        for grupo in componentes(_mayoria(m & vigilada & ~predio)):
            area_m2 = len(grupo) * dx * dy
            if area_m2 < AREA_MIN_M2:
                continue
            f, c = int(round(grupo[:, 0].mean())), int(round(grupo[:, 1].mean()))
            z = next((n for n in ZONAS if zona[n][f, c] or zona[n][grupo[:, 0], grupo[:, 1]].any()), None)
            if z is None:
                continue
            lon, la = xy(transform, f, c)
            idx = (grupo[:, 0], grupo[:, 1])
            av = _armar(tipo, z, area_m2 / 1e4, float(lon), float(la), float(zona["distancia_m"][idx].min()), idx, ndvi_antes, ndvi_despues,
                        vv_antes, vv_despues, hand, ventanas, px_ha, cob, util, banderas)
            huella = np.zeros(predio.shape, bool)
            huella[idx] = True
            av["contorno"] = contorno(huella, transform, lat, factor=1, area_min_m2=0)
            avisos.append(av)
    avisos.sort(key=lambda a: (-a["ha"], a["tipo"]))
    return {"avisos": avisos, "cobertura": cob, "ventanas": ventanas, "sensores_usados": [k for k, v in util.items() if v],
            "sin_cobertura_suficiente": [k for k, v in util.items() if not v]}


def _armar(tipo, zona_nombre, ha, lon, lat, dist_m, idx, ndvi_a, ndvi_d, vv_a, vv_d, hand, ventanas, px_ha, cob, util, banderas) -> dict:
    ndvi_antes = float(np.nanmedian(ndvi_a[idx])) if util["optico"] else None
    ndvi_desp = float(np.nanmedian(ndvi_d[idx])) if util["optico"] else None
    vv_ant = float(np.nanmedian(vv_a[idx])) if util["radar"] else None
    vv_des = float(np.nanmedian(vv_d[idx])) if util["radar"] else None
    ambos = tipo in ("tranque", "anegamiento") and util["optico"] and ndvi_desp is not None and ndvi_desp < 0.2
    if tipo == "tala":
        confianza = "media" if (cob["optico"] >= 0.7 and ndvi_antes - ndvi_desp >= 0.4) else "baja"
        detalle = f"El NDVI bajó de {_n(ndvi_antes, 2)} a {_n(ndvi_desp, 2)} sobre una cobertura de arbolado."
        nombre = "Posible tala"
    elif tipo == "movimiento_tierra":
        confianza = "baja"
        detalle = (f"El NDVI bajó de {_n(ndvi_antes, 2)} a {_n(ndvi_desp, 2)} y la superficie quedó sin vegetación; "
                   "puede ser arado, cosecha, camino o excavación.")
        nombre = "Posible movimiento de tierra"
    else:
        confianza = "media" if (ambos and cob["radar"] >= 0.7) else "baja"
        detalle = (f"La señal de radar (VV) bajó de {_n(vv_ant, 1)} a {_n(vv_des, 1)} dB, lo típico de una superficie de agua abierta"
                   + (f"; el NDVI quedó en {_n(ndvi_desp, 2)}." if ndvi_desp is not None else "."))
        nombre = "Posible tranque o represamiento" if tipo == "tranque" else "Posible anegamiento"
    ubic = {"cuenca_aguas_arriba": "en la cuenca aguas arriba", "anillo_500m": "en el anillo de 500 m",
            "franja_viento": "en la franja de 300 m hacia el viento dominante"}[zona_nombre]
    d = ventanas
    texto = (f"{nombre} de {_n(ha, 1)} ha {ubic}, a {round(dist_m / 10) * 10:.0f} m del límite del predio. {detalle} "
             f"Comparación de {_mes_dia(d['antes'][0])}–{_mes_dia(d['antes'][1])} con {_mes_dia(d['despues'][0])}–{_mes_dia(d['despues'][1])}. "
             f"{POR_QUE_IMPORTA[tipo]}")
    return {"tipo": tipo, "zona": zona_nombre, "ha": round(ha, 1), "centro": [round(lon, 6), round(lat, 6)],
            "distancia_m": round(dist_m), "confianza": confianza, "texto": texto,
            "huella": f"{tipo}:{round(lat, 3)}:{round(lon, 3)}",
            "indicadores": {"ndvi_antes": None if ndvi_antes is None else round(ndvi_antes, 2),
                            "ndvi_despues": None if ndvi_desp is None else round(ndvi_desp, 2),
                            "vv_antes_db": None if vv_ant is None else round(vv_ant, 1),
                            "vv_despues_db": None if vv_des is None else round(vv_des, 1)},
            "verificar_en_terreno": VERIFICAR[tipo]}


def aviso_fuego(incendios: dict | None, hoy_iso: str, dias: int = 7) -> list[dict]:
    """Focos de calor (FIRMS, VIIRS) a 2 km o menos del centro del predio en los ultimos `dias`. `incendios` es lo que entrega
    repositorio_clima.leer_incendios. La distancia es al CENTRO del predio: en uno grande, el foco puede estar mas cerca del limite."""
    if not incendios or not incendios.get("revisado"):
        return []
    from datetime import date, timedelta
    corte = (date.fromisoformat(hoy_iso) - timedelta(days=dias)).isoformat()
    cerca = [d for d in incendios["dias_con_focos"] if d["fecha"] >= corte and d["distancia_min_km"] is not None
             and d["distancia_min_km"] * 1000 <= FUEGO_M]
    avisos = []
    for d in cerca:
        confianza = "media" if (d["focos"] >= 2 or (d.get("frp_max_mw") or 0) >= 10) else "baja"
        km = d["distancia_min_km"]
        avisos.append({"tipo": "fuego", "zona": "fuego_2km", "ha": None, "centro": None, "distancia_m": round(km * 1000),
                       "confianza": confianza, "huella": f"fuego:{d['fecha']}",
                       "texto": (f"Foco de calor a {_n(km, 1)} km del centro del predio el {_mes_dia(d['fecha'])} "
                                 f"({d['focos']} detección{'es' if d['focos'] != 1 else ''} VIIRS"
                                 + (f", potencia hasta {_n(d['frp_max_mw'], 0)} MW" if d.get('frp_max_mw') else "") + "). "
                                 "Puede ser una quema agrícola o un incendio; confirma con la brigada local."),
                       "indicadores": {"focos": d["focos"], "frp_max_mw": d.get("frp_max_mw")},
                       "verificar_en_terreno": ["si_es_quema_controlada_o_incendio_forestal", "direccion_del_viento_hoy_hacia_el_predio"]})
    return avisos
