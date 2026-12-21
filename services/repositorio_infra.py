"""Ultimo plan de infraestructura por predio y submodulo (tabla plan_infraestructura)."""
from __future__ import annotations

import json
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

SUPERFICIE_MAX_M2 = 10_000_000.0   # main.HECTAREAS_MAX (1.000 ha) en m2
TOPE_CABEZAS = 5000
TIPOS_ANIMAL = ("vaca", "vaquilla_novillo", "ternero", "oveja")   # services/motor_pastoreo.TIPOS_ANIMAL


class EntradaHidrica(BaseModel):
    """Cuerpo de POST infraestructura/hidrica: un cultivo del predio o un ganado, mas la superficie y las fuentes que
    el productor ya tiene. Un campo fuera de rango o de otro tipo rechaza todo el cuerpo."""
    model_config = ConfigDict(strict=True, extra="forbid")
    id_cultivo: int | None = Field(None, gt=0, le=2_147_483_647)
    cabezas: dict[Literal["vaca", "vaquilla_novillo", "ternero", "oveja"], int] | None = None
    superficie_m2: float | None = Field(None, gt=0, le=SUPERFICIE_MAX_M2)
    aporte_l_s: float = Field(0, ge=0, le=1000)          # vertiente o pozo que llena el estanque, continuo
    canal_l_s: float | None = Field(None, gt=0, le=2000)  # canal de riego que ya llega al predio

    @field_validator("cabezas")
    @classmethod
    def _cabezas(cls, v):
        if v is not None and (not v or any(n < 0 or n > TOPE_CABEZAS for n in v.values()) or not any(v.values())):
            raise ValueError("cabezas fuera de rango")
        return v

    def model_post_init(self, _ctx) -> None:
        if (self.id_cultivo is None) == (self.cabezas is None):
            raise ValueError("indica un cultivo o un ganado, no ambos")


class EntradaEnergia(BaseModel):
    """Cuerpo de POST infraestructura/energia. `kwp_bombeo` omitido: se toma el del plan hidrico vigente (primera
    combinacion), o 0 si ese plan no bombea o no existe."""
    model_config = ConfigDict(strict=True, extra="forbid")
    personas: int = Field(gt=0, le=50)
    consumo_casa_kwh_mes: float | None = Field(None, gt=0, le=20_000)
    kwp_bombeo: float | None = Field(None, ge=0, le=500)
    conectada: bool = False


class EntradaMateriales(BaseModel):
    """Cuerpo de POST infraestructura/materiales: que combinacion del plan hidrico vigente se materializa y, si se sabe,
    si el estanque queda dentro de un cauce natural (cambia el umbral de la Ley 21.759)."""
    model_config = ConfigDict(strict=True, extra="forbid")
    combinacion: int = Field(0, ge=0, le=2)
    en_cauce: bool | None = None


TIPOS_PUNTO = ("acceso", "casa", "corrales", "estanque", "potrero")
TOPE_PUNTOS = 12
TOPE_POLIGONOS = 10
TOPE_VERTICES = 500


class PuntoCamino(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    nombre: str = Field(min_length=1, max_length=30, pattern=r"^[A-Za-z0-9_ -]+$")
    tipo: Literal["acceso", "casa", "corrales", "estanque", "potrero"]
    lon: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-90, le=90)


class ZonaEvitar(BaseModel):
    """Un poligono que el camino debe esquivar (cultivo, bosque, lo que el productor marque): anillo de [lon, lat]."""
    model_config = ConfigDict(strict=True, extra="forbid")
    motivo: Literal["bosque", "cultivo", "otro"] = "otro"
    anillo: list[list[float]] = Field(min_length=4, max_length=TOPE_VERTICES)

    @field_validator("anillo")
    @classmethod
    def _anillo(cls, v):
        if any(len(p) != 2 or not -180 <= p[0] <= 180 or not -90 <= p[1] <= 90 for p in v) or v[0] != v[-1]:
            raise ValueError("anillo invalido: pares [lon, lat] y cerrado")
        return v


class EntradaCaminos(BaseModel):
    """Cuerpo de POST infraestructura/caminos: los puntos a unir (exactamente un acceso) y lo que hay que esquivar."""
    model_config = ConfigDict(strict=True, extra="forbid")
    puntos: list[PuntoCamino] = Field(min_length=2, max_length=TOPE_PUNTOS)
    evitar: list[ZonaEvitar] = Field(default_factory=list, max_length=TOPE_POLIGONOS)

    @field_validator("puntos")
    @classmethod
    def _puntos(cls, v):
        if sum(p.tipo == "acceso" for p in v) != 1:
            raise ValueError("debe haber exactamente un acceso")
        if len({p.nombre for p in v}) != len(v):
            raise ValueError("nombres repetidos")
        return v


class PuntoLonLat(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    lon: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-90, le=90)


class EntradaArboles(BaseModel):
    """Cuerpo de POST infraestructura/arboles: la altura que se espera de las hileras nuevas (si se omite, se usa la recomendada para este predio), las vacas a dar sombra y, si se
    sabe, el punto donde se juntan los animales (corrales, bebedero, potrero)."""
    model_config = ConfigDict(strict=True, extra="forbid")
    altura_objetivo_m: float | None = Field(None, ge=3, le=30)
    vacas: int | None = Field(None, ge=1, le=5000)
    punto_animales: PuntoLonLat | None = None


TOPE_POTREROS = 12        # infra_potreros.TOPE_POTREROS


def _anillo_valido(v: list) -> bool:
    return (4 <= len(v) <= TOPE_VERTICES and v[0] == v[-1]
            and all(len(p) == 2 and -180 <= p[0] <= 180 and -90 <= p[1] <= 90 for p in v))


class EntradaPotreros(BaseModel):
    """Cuerpo de POST infraestructura/potreros: el rebano, cuantos potreros (omitido: los que pide la rotacion), de
    donde sale el agua y lo que no se pastorea. Con `dibujo` (los potreros corregidos a mano, cada uno una lista de
    anillos [lon, lat]) no se divide de nuevo: se miden esos."""
    model_config = ConfigDict(strict=True, extra="forbid")
    cabezas: dict[Literal["vaca", "vaquilla_novillo", "ternero", "oveja"], int]
    n_potreros: int | None = Field(None, ge=2, le=TOPE_POTREROS)
    agua: list[PuntoLonLat] = Field(default_factory=list, max_length=5)
    excluir: list[list[list[float]]] = Field(default_factory=list, max_length=TOPE_POLIGONOS)
    separar_humedo: bool = True
    separar_arboles: bool = True
    dibujo: list[list[list[list[float]]]] | None = Field(None, min_length=2, max_length=TOPE_POTREROS)

    @field_validator("cabezas")
    @classmethod
    def _cabezas(cls, v):
        if any(n < 0 or n > TOPE_CABEZAS for n in v.values()) or not any(v.values()):
            raise ValueError("cabezas fuera de rango")
        return v

    @field_validator("excluir")
    @classmethod
    def _excluir(cls, v):
        if not all(_anillo_valido(a) for a in v):
            raise ValueError("anillo invalido: pares [lon, lat] y cerrado")
        return v

    @field_validator("dibujo")
    @classmethod
    def _dibujo(cls, v):
        if v is not None and not all(1 <= len(p) <= 20 and all(_anillo_valido(a) for a in p) for p in v):
            raise ValueError("potrero invalido: anillos de pares [lon, lat] y cerrados")
        return v


def kwp_de_plan_hidrico(plan: dict | None) -> float:
    """kWp de bombeo de la combinacion principal de un plan hidrico guardado; 0 si no bombea o no hay plan."""
    try:
        return float(plan["resultado"]["combinaciones"][0]["bombeo"]["kwp"])
    except (TypeError, KeyError, IndexError, ValueError):
        return 0.0


async def guardar_plan(session: AsyncSession, id_parcela: int, submodulo: str, entrada: dict, resultado: dict) -> None:
    await session.execute(text("""
        INSERT INTO plan_infraestructura (id_parcela, submodulo, entrada, resultado)
        VALUES (:id, :s, CAST(:e AS jsonb), CAST(:r AS jsonb))
        ON CONFLICT (id_parcela, submodulo)
        DO UPDATE SET entrada = EXCLUDED.entrada, resultado = EXCLUDED.resultado, actualizado = now()
    """), {"id": id_parcela, "s": submodulo, "e": json.dumps(entrada), "r": json.dumps(resultado)})
    await session.commit()


async def leer_plan(session: AsyncSession, id_parcela: int, submodulo: str) -> dict | None:
    fila = (await session.execute(text(
        "SELECT entrada, resultado, actualizado FROM plan_infraestructura WHERE id_parcela = :id AND submodulo = :s"
    ), {"id": id_parcela, "s": submodulo})).mappings().first()
    if fila is None:
        return None
    return {"entrada": fila["entrada"], "resultado": fila["resultado"], "actualizado": fila["actualizado"].isoformat()}
