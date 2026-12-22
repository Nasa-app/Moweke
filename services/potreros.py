"""
Potreros -- las partes en que el agricultor divide su predio y el verdor de cada una.

El dibujo a mano nunca calza con el deslinde ni con el potrero vecino: se recorta al predio y se le quita lo que ya ocupa
otro. Si con eso se pierde la mayor parte, no era un borde impreciso y se rechaza.

El verdor sale de las mismas celdas del mapa del predio (cache_celda). Cada celda pesa por los metros cuadrados que
comparte con el potrero. La celda mide 64 m o mas, asi que en un potrero chico el promedio incluye terreno de al lado:
`mezcla` lo dice.
"""
import json
from datetime import date, timedelta

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from services.zona_horaria import hoy_local
from services.repositorio_clima import (CAPAS_MAPA, CELDAS_COMUNES_MIN, DIAS_MAPA_MAX, FRACCION_MIN_CELDA,
                                        NDVI_POCO_VERDOR, VISIBLE_MIN)

HECTAREAS_MIN = 0.02          # 200 m2: menos que eso es un toque de mas
PARTE_MIN_CONSERVADA = 0.5    # si el recorte deja menos que esto del dibujo, se rechaza
PUREZA_MIN = 0.5              # bajo esto, la mitad o mas de lo que ven sus celdas es terreno de al lado


class DibujoInvalido(ValueError):
    pass


class TrasladoInvalido(ValueError):
    pass


async def recortar(session: AsyncSession, id_parcela: int, geojson: str) -> str:
    """El dibujo dentro del predio y sin lo que ocupan otros potreros, como GeoJSON. Levanta DibujoInvalido."""
    f = (await session.execute(text("""
        WITH d AS (SELECT ST_Force2D(ST_SetSRID(ST_GeomFromGeoJSON(:gj), 4326)) AS g),
             ok AS (SELECT g FROM d WHERE ST_IsValid(g) AND ST_IsSimple(g)),
             dentro AS (SELECT ST_Intersection(ok.g, p.geometria) AS g FROM ok, parcela p WHERE p.id = :p),
             otros AS (SELECT ST_Union(geometria) AS g FROM potrero WHERE id_parcela = :p),
             libre AS (SELECT CASE WHEN o.g IS NULL THEN dentro.g ELSE ST_Difference(dentro.g, o.g) END AS g FROM dentro, otros o),
             trozo AS (SELECT t.geom AS g FROM libre, LATERAL ST_Dump(ST_CollectionExtract(libre.g, 3)) t
                       ORDER BY ST_Area(t.geom) DESC LIMIT 1)
        SELECT EXISTS (SELECT 1 FROM ok) AS valido,
               (SELECT ST_Area(g::geography) FROM ok) AS dibujado, (SELECT ST_Area(g::geography) FROM dentro) AS dentro,
               (SELECT ST_Area(g::geography) FROM trozo) AS final,
               (SELECT ST_AsGeoJSON(ST_ForcePolygonCCW(g), 7) FROM trozo) AS geojson
    """), {"gj": geojson, "p": id_parcela})).mappings().one()
    if not f["valido"]:
        raise DibujoInvalido("El potrero se cruza a sí mismo; dibújalo de nuevo sin cruzar líneas")
    if (f["dentro"] or 0) < PARTE_MIN_CONSERVADA * f["dibujado"]:
        raise DibujoInvalido("El potrero queda fuera de tu predio; dibújalo dentro del borde")
    if (f["final"] or 0) < PARTE_MIN_CONSERVADA * f["dentro"]:
        raise DibujoInvalido("Ese lugar ya es de otro potrero; dibújalo al lado")
    if f["final"] < HECTAREAS_MIN * 10_000:
        raise DibujoInvalido("El potrero es muy chico; dibújalo más grande")
    return f["geojson"]


def _dia(d: date) -> str:
    return d.strftime("%d-%m-%Y")


async def registrar_traslados(session: AsyncSession, id_parcela: int, fecha: date) -> None:
    """Deja las estadias iguales a lo que dice `potrero`: cierra las de los lotes que ya no estan donde estaban y abre las de
    los que llegaron, todo con `fecha`. Va en la misma transaccion que el cambio. Levanta TrasladoInvalido si esa fecha
    contradice una entrada o una salida ya guardada."""
    p = {"p": id_parcela, "f": fecha}
    salen = "id_parcela = :p AND hasta IS NULL AND id_lote IS DISTINCT FROM (SELECT q.id_lote FROM potrero q WHERE q.id = id_potrero)"
    entrada = (await session.execute(text(f"SELECT max(desde) FROM potrero_estadia WHERE {salen}"), p)).scalar()
    if entrada is not None and entrada > fecha:
        raise TrasladoInvalido(f"Los animales entraron ahí el {_dia(entrada)}: elige ese día o uno posterior")
    # Entrar y salir el mismo dia es una correccion, no un traslado.
    await session.execute(text(f"DELETE FROM potrero_estadia WHERE desde = :f AND {salen}"), p)
    await session.execute(text(f"UPDATE potrero_estadia SET hasta = :f WHERE {salen}"), p)
    # Ni el lote ni el potrero pueden tener otra estadia que termine despues de esta entrada.
    llegan = "q.id_parcela = :p AND q.id_lote IS NOT NULL AND NOT EXISTS (SELECT 1 FROM potrero_estadia a WHERE a.id_potrero = q.id AND a.hasta IS NULL)"
    salida = (await session.execute(text(f"""
        SELECT max(e.hasta) FROM potrero q JOIN potrero_estadia e ON e.id_potrero = q.id OR e.id_lote = q.id_lote WHERE {llegan}
    """), p)).scalar()
    if salida is not None and salida > fecha:
        raise TrasladoInvalido(f"Ya hay un traslado guardado el {_dia(salida)}: elige ese día o uno posterior")
    # Volver el mismo dia al potrero de donde salieron deshace la salida.
    await session.execute(text(f"""
        UPDATE potrero_estadia e SET hasta = NULL FROM potrero q
        WHERE e.id_potrero = q.id AND e.id_lote = q.id_lote AND e.hasta = :f AND {llegan}
    """), p)
    await session.execute(text(f"""
        INSERT INTO potrero_estadia (id_parcela, id_potrero, id_lote, desde) SELECT q.id_parcela, q.id, q.id_lote, :f FROM potrero q WHERE {llegan}
    """), p)


async def corregir_entrada(session: AsyncSession, id_potrero: int, fecha: date) -> None:
    """Cambia desde cuando estan los animales que hay hoy en el potrero. Levanta TrasladoInvalido si pisa otra estadia."""
    p = {"q": id_potrero, "f": fecha}
    # Si venian de otro potrero, la salida de alla se corre junto con la entrada.
    await session.execute(text("""
        UPDATE potrero_estadia o SET hasta = :f FROM potrero_estadia a
        WHERE a.id_potrero = :q AND a.hasta IS NULL AND o.id_lote = a.id_lote AND o.hasta = a.desde AND o.desde < :f
    """), p)
    salida = (await session.execute(text("""
        SELECT max(e.hasta) FROM potrero_estadia a JOIN potrero_estadia e ON e.id_potrero = a.id_potrero OR e.id_lote = a.id_lote
        WHERE a.id_potrero = :q AND a.hasta IS NULL AND a.desde <> :f
    """), p)).scalar()
    if salida is not None and salida > fecha:
        raise TrasladoInvalido(f"Ya hay un traslado guardado el {_dia(salida)}: elige ese día o uno posterior")
    await session.execute(text("UPDATE potrero_estadia SET desde = :f WHERE id_potrero = :q AND hasta IS NULL"), p)


def resumir_verdor(celdas: list[dict], filas: list[dict]) -> dict[int, dict]:
    """{id de potrero: {pasadas, mezcla}}. `celdas`: id, i, j, m2 (compartidos con el potrero), dentro_m2 (celda dentro del
    predio) y lado_m2 (celda completa). `filas`: i, j, periodo_inicio, valor. Una pasada cuenta para un potrero si se vio
    la mayor parte de el."""
    por_fecha: dict[date, dict[tuple, float]] = {}
    for f in filas:
        por_fecha.setdefault(f["periodo_inicio"], {})[(f["i"], f["j"])] = f["valor"]
    por_potrero: dict[int, list[dict]] = {}
    for c in celdas:
        # Las celdas casi enteras fuera del predio no se consultan al satelite: nunca tendrian dato.
        if c["dentro_m2"] >= FRACCION_MIN_CELDA * c["lado_m2"]:
            por_potrero.setdefault(c["id"], []).append(c)
    salida = {}
    for id_potrero, suyas in por_potrero.items():
        total = sum(c["m2"] for c in suyas)
        pasadas = []
        for inicio in sorted(por_fecha):
            vistas = [(por_fecha[inicio][(c["i"], c["j"])], c["m2"]) for c in suyas if (c["i"], c["j"]) in por_fecha[inicio]]
            area = sum(m2 for _, m2 in vistas)
            if area <= 0 or area < CELDAS_COMUNES_MIN * total:
                continue
            pasadas.append({"fecha": (inicio + timedelta(days=2)).isoformat(),   # el dato se fecha al medio de sus 5 dias
                            "media": round(sum(v * m2 for v, m2 in vistas) / area, 3),
                            "parte_poco_verdor": round(sum(m2 for v, m2 in vistas if v < NDVI_POCO_VERDOR) / area, 3)})
        pureza = sum(c["m2"] ** 2 / c["dentro_m2"] for c in suyas) / total
        salida[id_potrero] = {"pasadas": pasadas, "mezcla": pureza < PUREZA_MIN}
    return salida


async def _verdor(session: AsyncSession, id_parcela: int, hoy: date) -> tuple[dict[int, dict], str]:
    celdas = (await session.execute(text("""
        WITH p AS (SELECT ST_Transform(geometria, srid_utm) AS g, lado_celda_m AS lado, srid_utm AS srid FROM parcela WHERE id = :p),
             c AS (SELECT s.i, s.j, p.lado, p.srid, ST_Intersection(s.geom, p.g) AS g
                   FROM p, LATERAL ST_SquareGrid(p.lado, p.g) s WHERE ST_Intersects(s.geom, p.g)),
             q AS (SELECT q.id, ST_Transform(q.geometria, p.srid) AS g FROM potrero q, p WHERE q.id_parcela = :p)
        SELECT q.id, c.i, c.j, ST_Area(ST_Intersection(c.g, q.g)) AS m2, ST_Area(c.g) AS dentro_m2, c.lado * c.lado AS lado_m2
        FROM c JOIN q ON ST_Intersects(c.g, q.g) WHERE ST_Area(ST_Intersection(c.g, q.g)) > 1
    """), {"p": id_parcela})).mappings().all()
    # Donde el servidor no tiene Copernicus, el verdor viene de las imagenes de la NASA: igual que en el mapa del predio.
    capa, filas = "ndvi", []
    for capa in ("ndvi", "ndvi_hls"):
        filas = (await session.execute(text("""
            SELECT celda_i AS i, celda_j AS j, periodo_inicio, valor FROM cache_celda
            WHERE id_parcela = :p AND capa = :capa AND valor IS NOT NULL AND visible >= :visible AND periodo_inicio >= :desde
        """), {"p": id_parcela, "capa": CAPAS_MAPA[capa]["capa_bd"], "visible": VISIBLE_MIN,
               "desde": hoy - timedelta(days=DIAS_MAPA_MAX)})).mappings().all()
        if filas:
            break
    return resumir_verdor(celdas, filas), CAPAS_MAPA[capa]["fuente"]


async def listar(session: AsyncSession, id_parcela: int, hoy: date | None = None) -> dict:
    """Los potreros del predio con su forma, lo que hay en cada uno y su verdor en cada pasada del satelite."""
    filas = (await session.execute(text("""
        SELECT q.id, q.nombre, ST_AsGeoJSON(q.geometria, 6) AS perimetro, ST_AsGeoJSON(ST_PointOnSurface(q.geometria), 6) AS punto,
               round((ST_Area(q.geometria::geography) / 10000)::numeric, 2)::float AS hectareas,
               c.id AS id_cultivo, c.especie, c.variedad_local, c.fecha_siembra,
               l.id AS id_lote, l.nombre AS nombre_lote, l.especie AS especie_lote, l.n_animales,
               e.ocupado_desde, e.libre_desde
        FROM potrero q LEFT JOIN predio_cultivos c ON c.id = q.id_cultivo LEFT JOIN lote_ganado l ON l.id = q.id_lote
             LEFT JOIN LATERAL (SELECT max(x.desde) FILTER (WHERE x.hasta IS NULL) AS ocupado_desde, max(x.hasta) AS libre_desde
                                FROM potrero_estadia x WHERE x.id_potrero = q.id) e ON true
        WHERE q.id_parcela = :p ORDER BY q.id
    """), {"p": id_parcela})).mappings().all()
    verdor, fuente = await _verdor(session, id_parcela, hoy or hoy_local()) if filas else ({}, CAPAS_MAPA["ndvi"]["fuente"])
    return {"fuente": fuente, "potreros": [{
        "id": f["id"], "nombre": f["nombre"], "hectareas": f["hectareas"],
        "perimetro": json.loads(f["perimetro"]), "punto": json.loads(f["punto"])["coordinates"],
        "cultivo": {"id": f["id_cultivo"], "especie": f["especie"], "variedad_local": f["variedad_local"],
                    "fecha_siembra": f["fecha_siembra"].isoformat() if f["fecha_siembra"] else None} if f["id_cultivo"] else None,
        "lote": {"id": f["id_lote"], "nombre": f["nombre_lote"], "especie": f["especie_lote"],
                 "n_animales": f["n_animales"]} if f["id_lote"] else None,
        # Desde cuando estan los animales; si no hay, desde cuando no los hay. None: no se sabe.
        "animales_desde": f["ocupado_desde"].isoformat() if f["id_lote"] and f["ocupado_desde"] else None,
        "libre_desde": f["libre_desde"].isoformat() if not f["id_lote"] and f["libre_desde"] else None,
        **verdor.get(f["id"], {"pasadas": [], "mezcla": False})} for f in filas]}
