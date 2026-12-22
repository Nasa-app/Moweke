"""
Historial del predio -- siembras, labores, etapas anotadas, traslados de animales y avisos de la vigilancia en una sola lista por fecha.

No guarda nada propio: junta lo que ya registran predio_cultivos, manejo_predio, fenologia_observada,
potrero_estadia y vigilancia_aviso.
Los cambios de verdor no van aqui: salen de las pasadas de cada potrero, que la interfaz ya tiene.
"""
from datetime import date

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

SUCESOS_MAX = 300

# `que` precisa el suceso segun su tipo: la variedad sembrada, la labor, la etapa vista, el nombre del lote o lo que detecto la vigilancia.
# Un traslado es una entrada, con el potrero de origen si salieron de otro ese dia; la salida va aparte solo si no llegaron a otro.
_CONSULTA = """
    SELECT * FROM (
        SELECT 'siembra' AS tipo, c.id AS id, c.fecha_siembra AS fecha, c.variedad_local AS que, NULL AS zona, c.id AS id_cultivo, c.especie,
               NULL::int AS id_potrero, NULL::int AS id_origen, 0 AS orden
        FROM predio_cultivos c WHERE c.id_parcela = :p AND c.fecha_siembra <= :hoy
        UNION ALL
        SELECT 'labor', m.id, m.fecha, m.tipo_labor, NULL, c.id, c.especie, NULL, NULL, 2
        FROM manejo_predio m JOIN predio_cultivos c ON c.id = m.id_cultivo WHERE c.id_parcela = :p AND m.tipo_labor = ANY(:labores)
        UNION ALL
        SELECT 'etapa', f.id, f.fecha_observada, f.fase_fenologica, NULL, c.id, c.especie, NULL, NULL, 1
        FROM fenologia_observada f JOIN predio_cultivos c ON c.id = f.id_cultivo WHERE c.id_parcela = :p AND f.fase_fenologica = ANY(:fases)
        UNION ALL
        SELECT 'aviso', v.id, (v.primera_vez AT TIME ZONE 'UTC' AT TIME ZONE 'America/Santiago')::date, v.tipo, v.zona, NULL, NULL, NULL, NULL, 3
        FROM vigilancia_aviso v WHERE v.id_parcela = :p
        UNION ALL
        SELECT 'entrada', e.id, e.desde, l.nombre, NULL, NULL, l.especie, e.id_potrero, o.id_potrero, 2
        FROM potrero_estadia e LEFT JOIN lote_ganado l ON l.id = e.id_lote LEFT JOIN potrero_estadia o ON o.id_lote = e.id_lote AND o.hasta = e.desde
        WHERE e.id_parcela = :p
        UNION ALL
        SELECT 'salida', e.id, e.hasta, l.nombre, NULL, NULL, l.especie, e.id_potrero, NULL, 2
        FROM potrero_estadia e LEFT JOIN lote_ganado l ON l.id = e.id_lote
        WHERE e.id_parcela = :p AND e.hasta IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM potrero_estadia s WHERE s.id_lote = e.id_lote AND s.desde = e.hasta)
    ) s ORDER BY fecha DESC, orden DESC, id DESC LIMIT :n
"""


async def listar(session: AsyncSession, id_parcela: int, hoy: date, labores: tuple[str, ...], fases: tuple[str, ...]) -> list[dict]:
    """Lo que paso en el predio, de lo mas reciente a lo mas antiguo. El mismo dia, la siembra queda como lo primero."""
    filas = (await session.execute(text(_CONSULTA), {"p": id_parcela, "hoy": hoy, "labores": list(labores), "fases": list(fases),
                                                     "n": SUCESOS_MAX})).mappings().all()
    return [{"tipo": f["tipo"], "id": f["id"], "fecha": f["fecha"].isoformat(), "que": f["que"], "zona": f["zona"],
             "id_cultivo": f["id_cultivo"], "especie": f["especie"], "id_potrero": f["id_potrero"], "id_origen": f["id_origen"]} for f in filas]
