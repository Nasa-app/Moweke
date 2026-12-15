"""Relieve calculado y configuracion de agua del predio (tablas relieve_parcela y parcela_agua)."""
from __future__ import annotations

import hashlib
import json

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

CLAVES_DESAGUE = {"pendiente_pct", "largo_m", "punto_bajo_lon", "punto_bajo_lat"}
CLAVES_RIEGO = {"acumula", "forma", "con_pozo", "eficiencia", "superficie_m2", "caudal_canal_l_s", "largo_surco_m",
                "distancia_surcos_m", "caudal_surco_l_s", "pendiente_pct", "horas_dia", "dias_semana",
                "estanque_largo_m", "estanque_ancho_m", "estanque_diametro_m", "estanque_profundidad_m",
                "pozo_l_s", "pozo_horas_dia"}


def huella(perimetro: dict) -> str:
    return hashlib.md5(json.dumps(perimetro, sort_keys=True).encode()).hexdigest()


def _json(v):
    return v if isinstance(v, dict) else json.loads(v)


async def leer_relieve(session: AsyncSession, id_parcela: int, perimetro: dict) -> dict | None:
    fila = (await session.execute(text(
        "SELECT huella_perimetro, plano, sistema_hidrico FROM relieve_parcela WHERE id_parcela = :id"
    ), {"id": id_parcela})).mappings().first()
    if not fila or fila["huella_perimetro"] != huella(perimetro):
        return None
    return {"plano": _json(fila["plano"]), "sistema_hidrico": _json(fila["sistema_hidrico"])}


async def guardar_relieve(session: AsyncSession, id_parcela: int, perimetro: dict, plano: dict, sistema: dict) -> None:
    await session.execute(text("""
        INSERT INTO relieve_parcela (id_parcela, huella_perimetro, plano, sistema_hidrico)
        VALUES (:id, :h, CAST(:plano AS jsonb), CAST(:sis AS jsonb))
        ON CONFLICT (id_parcela) DO UPDATE SET huella_perimetro = EXCLUDED.huella_perimetro, plano = EXCLUDED.plano,
            sistema_hidrico = EXCLUDED.sistema_hidrico, fecha_calculo = now()
    """), {"id": id_parcela, "h": huella(perimetro), "plano": json.dumps(plano), "sis": json.dumps(sistema)})
    await session.commit()


async def leer_config(session: AsyncSession, id_parcela: int) -> dict:
    fila = (await session.execute(text("SELECT desague, riego FROM parcela_agua WHERE id_parcela = :id"),
                                  {"id": id_parcela})).mappings().first()
    return {"desague": _json(fila["desague"]), "riego": _json(fila["riego"])} if fila else {"desague": {}, "riego": {}}


def limpiar(opciones: dict, claves: set[str]) -> dict:
    """Solo las claves conocidas, con valores simples (numero, booleano o texto corto)."""
    return {k: v for k, v in opciones.items() if k in claves and (isinstance(v, (int, float, bool)) or
                                                                   (isinstance(v, str) and len(v) <= 10))}


async def guardar_config(session: AsyncSession, id_parcela: int, desague: dict | None,
                         riego: dict[str, dict] | None) -> dict:
    actual = await leer_config(session, id_parcela)
    if desague is not None:
        actual["desague"] = limpiar(desague, CLAVES_DESAGUE)
    if riego is not None:
        for id_cultivo, op in riego.items():
            actual["riego"][str(int(id_cultivo))] = limpiar(op, CLAVES_RIEGO)
    await session.execute(text("""
        INSERT INTO parcela_agua (id_parcela, desague, riego) VALUES (:id, CAST(:d AS jsonb), CAST(:r AS jsonb))
        ON CONFLICT (id_parcela) DO UPDATE SET desague = EXCLUDED.desague, riego = EXCLUDED.riego, actualizado = now()
    """), {"id": id_parcela, "d": json.dumps(actual["desague"]), "r": json.dumps(actual["riego"])})
    await session.commit()
    return actual
