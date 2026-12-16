"""Relieve calculado y configuracion de agua del predio (tablas relieve_parcela y parcela_agua)."""
from __future__ import annotations

import hashlib
import json
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

SUPERFICIE_MAX_M2 = 10_000_000.0   # main.HECTAREAS_MAX (1.000 ha) en m2; un test los mantiene iguales
TOPE_CULTIVOS_CONFIG = 50


class ConfigDesague(BaseModel):
    """Lo que el productor deja para el canal. Los rangos son los mismos de GET /desague."""
    model_config = ConfigDict(strict=True)
    pendiente_pct: float | None = Field(None, gt=0, le=10)
    largo_m: float | None = Field(None, gt=0, le=10000)
    punto_bajo_lon: float | None = Field(None, ge=-180, le=180)
    punto_bajo_lat: float | None = Field(None, ge=-90, le=90)


class ConfigRiego(BaseModel):
    """Opciones de riego de un cultivo. Los rangos son los mismos de GET /cultivos/{id}/agua-temporada."""
    model_config = ConfigDict(strict=True)
    acumula: bool | None = None
    forma: Literal["rect", "circ"] | None = None
    con_pozo: bool | None = None
    eficiencia: float | None = Field(None, gt=0, le=1)
    superficie_m2: float | None = Field(None, gt=0, le=SUPERFICIE_MAX_M2)
    caudal_canal_l_s: float | None = Field(None, gt=0, le=2000)
    largo_surco_m: float | None = Field(None, gt=0, le=2000)
    distancia_surcos_m: float | None = Field(None, gt=0, le=5)
    caudal_surco_l_s: float | None = Field(None, gt=0, le=20)
    pendiente_pct: float | None = Field(None, gt=0, le=30)
    horas_dia: float | None = Field(None, gt=0, le=24)
    dias_semana: int | None = Field(None, ge=1, le=7)
    estanque_largo_m: float | None = Field(None, gt=0, le=1000)
    estanque_ancho_m: float | None = Field(None, gt=0, le=1000)
    estanque_diametro_m: float | None = Field(None, gt=0, le=1000)
    estanque_profundidad_m: float | None = Field(None, gt=0, le=30)
    pozo_l_s: float | None = Field(None, ge=0, le=200)
    pozo_horas_dia: float | None = Field(None, gt=0, le=24)


class ChequeoAgua(BaseModel):
    """Lista de chequeo en terreno del mapa de agua somera: lo que el productor ya reviso. Cada punto es si/no."""
    model_config = ConfigDict(strict=True)
    plantas: bool | None = None       # temu, pitra, junquillo, nalca, chilco o un hualve
    vertiente: bool | None = None     # vertiente o afloramiento en verano al pie de una ladera
    norias: bool | None = None        # pregunto a los vecinos a que profundidad tienen agua en marzo
    barreno: bool | None = None       # barreno manual de 2-3 m a fin de verano
    sev: bool | None = None           # sondeo electrico vertical con un geofisico


def _id_cultivo_valido(clave: str) -> bool:
    return clave.isascii() and clave.isdigit() and len(clave) <= 9


class ConfigAgua(BaseModel):
    """Cuerpo de PUT agua-config. Un campo fuera de rango, de otro tipo o un id de cultivo raro rechaza todo el cuerpo."""
    desague: ConfigDesague | None = None
    riego: dict[str, ConfigRiego] | None = None
    chequeo_agua: ChequeoAgua | None = None

    @field_validator("riego")
    @classmethod
    def _ids_de_cultivo(cls, riego):
        if riego is None:
            return riego
        if len(riego) > TOPE_CULTIVOS_CONFIG:
            raise ValueError("demasiados cultivos")
        if not all(_id_cultivo_valido(k) for k in riego):
            raise ValueError("id de cultivo invalido")
        return riego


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


def solo_validos(modelo: type[BaseModel], datos: dict | None) -> dict:
    """De lo guardado, solo los campos que hoy pasan la validacion: un valor viejo o corrupto se descarta en la lectura
    y no tumba el endpoint que lo usa."""
    salida = {}
    for clave, valor in (datos or {}).items():
        if clave not in modelo.model_fields or valor is None:
            continue
        try:
            salida[clave] = getattr(modelo.model_validate({clave: valor}), clave)
        except ValidationError:
            continue
    return salida


async def leer_config(session: AsyncSession, id_parcela: int) -> dict:
    fila = (await session.execute(text("SELECT desague, riego, chequeo_agua FROM parcela_agua WHERE id_parcela = :id"),
                                  {"id": id_parcela})).mappings().first()
    if not fila:
        return {"desague": {}, "riego": {}, "chequeo_agua": {}}
    riego = _json(fila["riego"])
    return {"desague": solo_validos(ConfigDesague, _json(fila["desague"])),
            "riego": {k: solo_validos(ConfigRiego, v) for k, v in riego.items()
                      if _id_cultivo_valido(str(k)) and isinstance(v, dict)},
            "chequeo_agua": solo_validos(ChequeoAgua, _json(fila.get("chequeo_agua") or {}))}


async def cultivos_del_predio(session: AsyncSession, id_parcela: int, ids: set[int]) -> set[int]:
    """De esos ids de cultivo, los que son de este predio."""
    if not ids:
        return set()
    filas = (await session.execute(text(
        "SELECT id FROM predio_cultivos WHERE id_parcela = :p AND id = ANY(:ids)"),
        {"p": id_parcela, "ids": sorted(ids)})).scalars().all()
    return {int(i) for i in filas}


async def guardar_config(session: AsyncSession, id_parcela: int, config: ConfigAgua) -> dict:
    """Mezcla lo que viene con lo guardado: lo que no viene se conserva, un campo en null se borra."""
    actual = await leer_config(session, id_parcela)
    if config.desague is not None:
        actual["desague"] = config.desague.model_dump(exclude_none=True)
    for id_cultivo, opciones in (config.riego or {}).items():
        actual["riego"][str(int(id_cultivo))] = opciones.model_dump(exclude_none=True)
    if config.chequeo_agua is not None:
        actual["chequeo_agua"] = {**actual["chequeo_agua"], **config.chequeo_agua.model_dump(exclude_none=True)}
    if len(actual["riego"]) > TOPE_CULTIVOS_CONFIG:
        raise ValueError("demasiados cultivos")
    await session.execute(text("""
        INSERT INTO parcela_agua (id_parcela, desague, riego, chequeo_agua)
        VALUES (:id, CAST(:d AS jsonb), CAST(:r AS jsonb), CAST(:c AS jsonb))
        ON CONFLICT (id_parcela) DO UPDATE SET desague = EXCLUDED.desague, riego = EXCLUDED.riego,
            chequeo_agua = EXCLUDED.chequeo_agua, actualizado = now()
    """), {"id": id_parcela, "d": json.dumps(actual["desague"]), "r": json.dumps(actual["riego"]),
           "c": json.dumps(actual["chequeo_agua"])})
    await session.commit()
    return actual
