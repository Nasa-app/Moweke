"""Vigilancia del entorno: revisiones y avisos guardados. Funciones finas sobre SQL parametrizado."""
from __future__ import annotations

import json
from datetime import timedelta

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

INTERVALO_MIN_USUARIO_H = 6
REVISION_VENCIDA_MIN = 30
INTERVALO_SEMANAL_DIAS = 7
AVISOS_MAX = 50


async def iniciar(session: AsyncSession, id_parcela: int, origen: str) -> tuple[int | None, str | None]:
    """Abre una revision en curso. Devuelve (id, None) o (None, motivo) si ya hay una corriendo o si el usuario pidio otra hace
    menos de INTERVALO_MIN_USUARIO_H horas (cada revision gasta cuota de Copernicus)."""
    await session.execute(text("SELECT pg_advisory_xact_lock(:id)"), {"id": id_parcela})     # dos pedidos a la vez no abren dos
    ultima = (await session.execute(text(
        "SELECT estado, EXTRACT(EPOCH FROM (now() - iniciada)) AS edad_s FROM vigilancia_revision WHERE id_parcela = :id ORDER BY iniciada DESC LIMIT 1"
    ), {"id": id_parcela})).mappings().first()
    if ultima is not None:
        edad = timedelta(seconds=float(ultima["edad_s"]))
        if ultima["estado"] == "en_curso" and edad < timedelta(minutes=REVISION_VENCIDA_MIN):
            await session.rollback()
            return None, "en_curso"
        if origen == "usuario" and edad < timedelta(hours=INTERVALO_MIN_USUARIO_H):
            await session.rollback()
            return None, "reciente"
    nueva = (await session.execute(text(
        "INSERT INTO vigilancia_revision (id_parcela, origen, estado) VALUES (:id, :o, 'en_curso') RETURNING id"
    ), {"id": id_parcela, "o": origen})).scalar_one()
    await session.commit()
    return nueva, None


async def terminar(session: AsyncSession, id_revision: int, estado: str, resultado: dict | None = None,
                   error: str | None = None) -> None:
    await session.execute(text("""
        UPDATE vigilancia_revision SET estado = :e, terminada = now(), resultado = CAST(:r AS jsonb), error = :err
        WHERE id = :id
    """), {"id": id_revision, "e": estado, "r": None if resultado is None else json.dumps(resultado),
           "err": None if error is None else error[:300]})
    await session.commit()


async def registrar_avisos(session: AsyncSession, id_parcela: int, avisos: list[dict]) -> int:
    """Guarda los avisos; uno que ya existia (mismo tipo y huella) solo renueva ultima_vez, texto y confianza. Devuelve cuantos son nuevos."""
    nuevos = 0
    for a in avisos:
        creado = (await session.execute(text("""
            INSERT INTO vigilancia_aviso (id_parcela, tipo, zona, huella, confianza, texto, detalle)
            VALUES (:id, :t, :z, :h, :c, :x, CAST(:d AS jsonb))
            ON CONFLICT (id_parcela, tipo, huella)
            DO UPDATE SET ultima_vez = now(), confianza = EXCLUDED.confianza, texto = EXCLUDED.texto, detalle = EXCLUDED.detalle
            RETURNING (xmax = 0) AS nuevo
        """), {"id": id_parcela, "t": a["tipo"], "z": a["zona"], "h": a["huella"], "c": a["confianza"], "x": a["texto"],
               "d": json.dumps({k: a.get(k) for k in ("ha", "centro", "contorno", "distancia_m", "indicadores", "verificar_en_terreno")})}
                                     )).scalar_one()
        nuevos += bool(creado)
    await session.commit()
    return nuevos


async def leer(session: AsyncSession, id_parcela: int) -> dict:
    ultima = (await session.execute(text("""
        SELECT id, origen, estado, iniciada, terminada, error FROM vigilancia_revision
        WHERE id_parcela = :id ORDER BY iniciada DESC LIMIT 1
    """), {"id": id_parcela})).mappings().first()
    completa = (await session.execute(text("""
        SELECT id, origen, iniciada, terminada, resultado FROM vigilancia_revision
        WHERE id_parcela = :id AND estado = 'completa' ORDER BY iniciada DESC LIMIT 1
    """), {"id": id_parcela})).mappings().first()
    avisos = (await session.execute(text("""
        SELECT id, tipo, zona, confianza, texto, detalle, primera_vez, ultima_vez, visto FROM vigilancia_aviso
        WHERE id_parcela = :id ORDER BY ultima_vez DESC, id DESC LIMIT :n
    """), {"id": id_parcela, "n": AVISOS_MAX})).mappings().all()
    iso = lambda d: None if d is None else d.isoformat()
    return {
        "estado": None if ultima is None else {"id": ultima["id"], "estado": ultima["estado"], "origen": ultima["origen"],
                                               "iniciada": iso(ultima["iniciada"]), "terminada": iso(ultima["terminada"]),
                                               "error": ultima["error"] and "La revisión no pudo completarse"},
        "ultima_completa": None if completa is None else {"id": completa["id"], "origen": completa["origen"],
                                                          "terminada": iso(completa["terminada"]), **completa["resultado"]},
        "avisos": [{"id": a["id"], "tipo": a["tipo"], "zona": a["zona"], "confianza": a["confianza"], "texto": a["texto"],
                    **(a["detalle"] or {}), "primera_vez": iso(a["primera_vez"]), "ultima_vez": iso(a["ultima_vez"]),
                    "visto": a["visto"]} for a in avisos],
    }


async def marcar_visto(session: AsyncSession, id_parcela: int, id_aviso: int) -> bool:
    n = (await session.execute(text(
        "UPDATE vigilancia_aviso SET visto = true WHERE id = :a AND id_parcela = :p"), {"a": id_aviso, "p": id_parcela})).rowcount
    await session.commit()
    return bool(n)


async def pendientes_semanales(session: AsyncSession, limite: int) -> list[int]:
    """Predios que ya pidieron una revision completa (es la forma de activar la vigilancia) y llevan mas de una semana sin revisarse,
    los mas atrasados primero. Una revision en curso reciente los deja fuera."""
    filas = (await session.execute(text("""
        SELECT p.id FROM parcela p
        JOIN LATERAL (SELECT estado, iniciada FROM vigilancia_revision r WHERE r.id_parcela = p.id
                      ORDER BY iniciada DESC LIMIT 1) u ON true
        WHERE p.origen_perimetro = 'dibujado'
          AND EXISTS (SELECT 1 FROM vigilancia_revision r WHERE r.id_parcela = p.id AND r.origen = 'usuario' AND r.estado = 'completa')
          AND u.iniciada < now() - make_interval(days => :d)
          AND NOT (u.estado = 'en_curso' AND u.iniciada > now() - make_interval(mins => :m))
        ORDER BY u.iniciada LIMIT :n
    """), {"d": INTERVALO_SEMANAL_DIAS, "m": REVISION_VENCIDA_MIN, "n": limite})).scalars().all()
    return list(filas)
