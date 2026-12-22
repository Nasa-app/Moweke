"""
mogen — API. Autenticacion (Fase 2), el flujo del agricultor punto -> predio ->
especies candidatas (/api/parcelas) y las ingestas de verificacion solo para admin
(/api/admin). Las fases siguientes agregan fenologia, rotacion y alertas sin tocar el
bloque de auth.
"""
from __future__ import annotations

import asyncio
import hmac
import json
import logging
import math
import os
import sys
import time
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from typing import Literal

import numpy as np
import pandas as pd
import rasterio.features as rasterio_features
from fastapi import BackgroundTasks, Depends, FastAPI, HTTPException, Query, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.security import OAuth2PasswordBearer
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import select, text
from sqlalchemy.exc import ProgrammingError
from sqlalchemy.ext.asyncio import AsyncSession

# catalogo_especies.py (y lo que importa: pheno_engine/motor_estres) usa imports planos
# (`from pheno_engine import ...`), no `services.pheno_engine` -- mismo patron que todas
# las verificaciones de este proyecto (`sys.path.insert(0, 'services')` + import plano).
# Sin esto, `import services.catalogo_especies` revienta con ModuleNotFoundError al
# intentar resolver su `from pheno_engine import Cultivo` interno.
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "services"))

import services.catalogo_especies as catalogo_especies
import services.alertas_clima as alertas_clima
import services.ventana_siembra as ventana_siembra
import services.cliente_appeears as cliente_appeears
from services.zona_horaria import hoy_local
import services.cliente_clsoilmaps as cliente_clsoilmaps
import services.cliente_copernicus as cliente_copernicus
import services.cliente_cmip6 as cliente_cmip6
import services.cliente_cr2met as cliente_cr2met
import services.cliente_dem as cliente_dem
import services.escena_3d as escena_3d
import services.energia_predio as energia_predio
import services.cliente_power as cliente_power
import services.cliente_hand as cliente_hand
import services.cliente_firms as cliente_firms
import services.cliente_geocodificacion as cliente_geocodificacion
import services.cliente_soilgrids as cliente_soilgrids
import services.cliente_solar as cliente_solar
import services.motor_ganado as motor_ganado
import services.indicadores_locales as indicadores_locales
import services.zonas as zonas
from services.riego import calendario_semanal, lluvia_reciente
import services.agua_cosecha as agua_cosecha
import services.motor_pastoreo as motor_pastoreo
import services.potreros as potreros
import services.historial as historial
import services.vocaciones as vocaciones
import services.surcos as surcos
import services.desague as desague
import services.trazado_canal as trazado_canal
import services.sistema_hidrico as sistema_hidrico
import services.agua_somera as agua_somera
import services.repositorio_agua as repositorio_agua
import services.repositorio_infra as repositorio_infra
import services.infra_hidrica as infra_hidrica
import services.infra_energia as infra_energia
import services.infra_materiales as infra_materiales
import services.infra_caminos as infra_caminos
import services.infra_agua_subterranea as infra_agua_subterranea
import services.infra_arboles as infra_arboles
import services.cliente_canopy as cliente_canopy
import services.cliente_dga as cliente_dga
import services.cliente_landsat as cliente_landsat
import services.infra_vigilancia as infra_vigilancia
import services.repositorio_vigilancia as repositorio_vigilancia
import services.revision_entorno as revision_entorno
import services.cliente_worldcover as cliente_worldcover
import services.ingesta_predio as ingesta_predio
import services.multianual as multianual
import services.plan_rotacion as plan_rotacion
from services.auth import (EXPIRACION_ANONIMO_MINUTOS, crear_token, decodificar_token, hash_password,
                          verificar_password)
from services import db as base_de_datos
from services.calculos_compartidos import CalculosCompartidos
from services.db import obtener_sesion
from services.limite_intentos import LimiteIntentos
from services.repositorio_clima import (CAPAS_MAPA, FRACCION_MIN_CELDA, leer_grilla, estimar_agua_disponible_mm, guardar_consulta_grilla, lado_celda_para, leer_clima_diario,
                                        leer_cercania_cauce, leer_disponibilidad_optica, leer_factores_et0,
                                        leer_historia, leer_humedad_suelo_nasa, leer_incendios, leer_mapa, leer_ndvi, leer_sitio)
from services.repositorio_postgres import RepositorioPostgres
from motor_estres import PROFUNDIDAD_SUELO_M, balance_agua, et0_hargreaves, factores_et0, kc_diario, zona_raices_mm
from pheno_engine import ClimaIncompleto, simular

_CACHE_CR2MET = ingesta_predio.CACHE_CR2MET
_CACHE_APPEEARS = os.environ.get("APPEEARS_CACHE_DIR", "/tmp/appeears_cache")
_CACHE_CLSOILMAPS = ingesta_predio.CACHE_CLSOILMAPS
_CLSOILMAPS_ARCHIVO_INTERNO = ingesta_predio.CLSOILMAPS_ARCHIVO_INTERNO

# Limites del flujo de predio. El tope de hectareas acota el poligono que se genera a
# partir del punto; el de predios por usuario acota cuantas ingestas externas puede
# disparar una sola cuenta.
HECTAREAS_MAX = 1000.0
HECTAREAS_MIN_DIBUJADO = 0.05     # 500 m2: menos que eso es un clic de mas, no un predio
VERTICES_MAX_PERIMETRO = 500
PARCELAS_MAX_POR_USUARIO = 20
CULTIVOS_MAX_POR_PARCELA = 50
# Riegos que el agricultor declara: hasta cuantos dias atras se acepta uno (el balance de agua
# del predio mira un mes atras de la siembra) y cuantos puede tener un cultivo.
RIEGO_DIAS_ATRAS_MAX = 30
RIEGOS_MAX_POR_CULTIVO = 400
# Ventana aceptada para una fecha de siembra: hacia atras hasta donde llega el clima
# guardado del predio (un ano), hacia adelante una siembra planeada a pocos meses.
SIEMBRA_DIAS_ATRAS_MAX = 365
SIEMBRA_DIAS_ADELANTE_MAX = 180
# Dias de clima previos a la siembra que se leen para que el balance de agua del suelo
# no parta de un balde lleno justo el dia de la siembra.
DIAS_PREVIOS_BALANCE = 30
# Hasta cuantos dias hacia atras entrega el clima diario de un predio.
DIAS_CLIMA_ATRAS_MAX = 120
# Caja aproximada de Chile continental: CR2MET, CLSoilMaps y el Explorador Solar no
# cubren nada fuera. Un punto dentro de la caja pero fuera de Chile (Argentina, mar)
# pasa esta validacion y queda con sus fuentes en 'sin_cobertura'.

# La documentacion interactiva lista todos los endpoints, incluidos los de admin: solo se
# publica si API_DOCS=1 (desarrollo). En produccion queda apagada.
_DOCS = os.environ.get("API_DOCS") == "1"


async def _precargar_catalogo() -> None:
    """Lee el catalogo de especies a la memoria al arrancar: la primera lista de "Que sembrar" despues de cada
    despliegue tardaba el doble porque lo cargaba entonces. Si la base no responde no pasa nada: se carga al
    primer pedido, como antes."""
    if base_de_datos.SessionLocal is None:
        return
    try:
        async with base_de_datos.SessionLocal() as sesion:
            repo = multianual.RepositorioCacheado(RepositorioPostgres(sesion), _ALMACEN_CATALOGO)
            await repo.catalogo_vectorial()
            await repo.identidades()
            await repo.especies_con_fenologia()
    except Exception:
        pass


@asynccontextmanager
async def _ciclo_de_vida(_app: FastAPI):
    tarea = asyncio.create_task(_precargar_catalogo())
    yield
    tarea.cancel()


app = FastAPI(title="mogen", docs_url="/docs" if _DOCS else None, redoc_url=None,
              openapi_url="/openapi.json" if _DOCS else None, lifespan=_ciclo_de_vida)

# El frontend (Vite, otro origen) llama a esta API desde el navegador con el token en la
# cabecera Authorization: sin CORS el navegador bloquea cada llamada. Los origenes
# permitidos vienen de CORS_ORIGENES (separados por coma); por defecto, solo el servidor
# de desarrollo local. No se usan cookies, asi que no se permiten credenciales.
_ORIGENES = [o.strip() for o in os.environ.get(
    "CORS_ORIGENES", "http://localhost:5173,http://127.0.0.1:5173").split(",") if o.strip()]
app.add_middleware(CORSMiddleware, allow_origins=_ORIGENES, allow_credentials=False,
                   allow_methods=["GET", "POST", "PUT"], allow_headers=["Authorization", "Content-Type"])

_log = logging.getLogger("uvicorn.error")

# Desplegar la API antes que la migracion o el seed deja una funcion sin su tabla o su regla. Eso no es un error del
# usuario ni un 500 sin explicacion: se responde 503 con un mensaje claro y el detalle queda en el log del servidor.
_MENSAJE_ACTUALIZANDO = "Esta función se está actualizando. Inténtalo de nuevo en unos minutos."
_SQLSTATE_ESQUEMA = {"42P01", "42703"}    # tabla o columna inexistente
_ERRORES_ESQUEMA = {"UndefinedTableError", "UndefinedColumnError"}


def _esquema_desactualizado(exc: BaseException) -> bool:
    """True si el error de la base es una tabla o columna que no existe (falta aplicar una migracion de database/)."""
    visto: set[int] = set()
    actual: BaseException | None = exc
    while actual is not None and id(actual) not in visto:
        visto.add(id(actual))
        if getattr(actual, "sqlstate", None) in _SQLSTATE_ESQUEMA or type(actual).__name__ in _ERRORES_ESQUEMA:
            return True
        actual = getattr(actual, "orig", None) or actual.__cause__ or actual.__context__
    return False


def _respuesta_actualizando() -> JSONResponse:
    return JSONResponse({"detail": _MENSAJE_ACTUALIZANDO}, status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                        headers={"Retry-After": "60"})


@app.exception_handler(motor_pastoreo.ReglaFaltante)
async def _regla_faltante(_request: Request, exc: motor_pastoreo.ReglaFaltante) -> JSONResponse:
    _log.error("%s: falta correr database/seed_ganado.sql", exc)
    return _respuesta_actualizando()


@app.exception_handler(ProgrammingError)
async def _esquema_de_la_base(_request: Request, exc: ProgrammingError) -> JSONResponse:
    if not _esquema_desactualizado(exc):
        raise exc    # cualquier otro error de SQL sigue siendo un 500 con su traza
    _log.error("El esquema de la base esta desactualizado (aplicar las migraciones de database/): %s", getattr(exc, "orig", exc))
    return _respuesta_actualizando()


_oauth2 = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)

# Registro y login se pueden llamar sin token: se acotan por IP y, el login, tambien por
# cuenta (para que repartir los intentos entre muchas IP no sirva contra una sola cuenta).
# Los topes por IP son holgados a proposito: en zonas rurales varios agricultores salen
# por la misma IP del operador movil.
_REGISTROS_POR_IP = LimiteIntentos(10, 60 * 60)
_LOGINS_POR_IP = LimiteIntentos(30, 5 * 60)
_LOGINS_POR_CUENTA = LimiteIntentos(10, 15 * 60)
# Sesion anonima (la app la pide sola al abrirse, sin registro): una cuenta por dispositivo. El tope
# por IP es holgado porque en zonas rurales varios agricultores salen por la misma IP del operador
# movil; el global acota cuantas cuentas puede crear cualquiera que reparta sus pedidos entre muchas IP.
_ANONIMOS_POR_IP = LimiteIntentos(30, 60 * 60)
_ANONIMOS_GLOBAL = LimiteIntentos(300, 24 * 60 * 60)
# Cada predio nuevo dispara descargas a servicios externos. Con cuentas anonimas baratas de crear, el tope
# por usuario (PARCELAS_MAX_POR_USUARIO) ya no basta: se acota tambien por IP. Holgado por la misma razon
# que el de arriba (varios agricultores comparten la IP del operador movil).
_PARCELAS_POR_IP = LimiteIntentos(30, 60 * 60)
# Una cuenta anonima necesita un punto (usuarios.geometria es obligatoria): el de la comuna piloto,
# igual que el registro con telefono. El predio real se marca despues.
_PUNTO_ANONIMO = {"lon": -73.6508595, "lat": -42.1581806}
# Reportes de indicadores locales: por usuario, para que una cuenta no llene la base ni
# fabrique ella sola una senal "confirmada" (eso ademas exige agricultores distintos).
_OBSERVACIONES_POR_USUARIO = LimiteIntentos(60, 60 * 60)
_RIEGOS_POR_USUARIO = LimiteIntentos(60, 60 * 60)
_RENOVACIONES_POR_USUARIO = LimiteIntentos(10, 60 * 60)
_REPORTES_POR_USUARIO = LimiteIntentos(60, 60 * 60)
# El tiempo de una comuna se ve sin cuenta: se acota por IP aunque el resultado se guarda en memoria.
_ZONAS_POR_IP = LimiteIntentos(120, 60 * 60)
# Como se lleva el clima a 2040: la tendencia del propio predio o el cambio de los modelos CMIP6 en emisiones
# moderadas (SSP2-4.5) o altas (SSP5-8.5), ver services/cliente_cmip6.py.
Escenario = Literal["observado", "ssp245", "ssp585"]


def _cmip6_del_predio(parcela, escenario: str) -> dict | None:
    """El cambio CMIP6 de la celda del predio; None con 'observado' o si el predio queda fuera de Chile (entonces se
    usa la tendencia observada y la respuesta lo dice en `escenario`)."""
    if escenario == "observado":
        return None
    return cliente_cmip6.cambio_en_punto(parcela["lat"], parcela["lon"], escenario)
# El ranking de un predio tarda segundos y varias pantallas lo piden con los mismos datos: se calcula una vez y se
# comparte unos minutos. La clave lleva todo lo que lo cambia (suelo declarado, clima, filtros), asi que un cambio
# del agricultor o una ingesta nueva lo recalcula solo.
_RANKINGS = CalculosCompartidos(vigencia_s=15 * 60, maximo=64)
_ALMACEN_CATALOGO: dict = {}   # catalogo de especies en memoria del proceso (ver multianual.RepositorioCacheado)
# Detras de un proxy la conexion llega desde el proxy, no desde el cliente. Si
# CABECERA_IP_CLIENTE nombra la cabecera donde el proxy pone la IP real (en Railway,
# x-real-ip), se usa esa. Solo hay que definirla cuando el unico camino hasta la API es
# ese proxy: de lo contrario cualquiera podria escribir la cabecera y saltarse el limite.
_CABECERA_IP = os.environ.get("CABECERA_IP_CLIENTE", "").strip().lower()


def _ip_cliente(request: Request) -> str:
    if _CABECERA_IP:
        valor = request.headers.get(_CABECERA_IP, "").strip()
        if valor:
            return valor[:64]
    return request.client.host if request.client else "desconocida"


def _frenar(limite: LimiteIntentos, clave: str) -> None:
    espera = limite.registrar(clave)
    if espera is not None:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS,
                             "Demasiados intentos. Espera unos minutos e intenta otra vez.",
                             headers={"Retry-After": str(math.ceil(espera))})


# ---------------------------------------------------------------- esquemas
# Largos acotados en el borde: nada de lo que llega a estos endpoints sin autenticar
# entra a la base ni al hash de la contrasena con tamano libre.
class RegistroAgricultor(BaseModel):
    nombre: str = Field(min_length=1, max_length=120)
    telefono: str = Field(min_length=6, max_length=32)
    password: str = Field(min_length=6, max_length=128)
    pais: str = Field("Chile", min_length=1, max_length=60)
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


class LoginAgricultor(BaseModel):
    telefono: str = Field(max_length=32)
    password: str = Field(max_length=128)


class LoginAdmin(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=128)


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"


class ParcelaNueva(BaseModel):
    """Dos formas de registrar un predio: `perimetro` (el poligono que el agricultor dibujo
    sobre el mapa, GeoJSON en WGS84) o un punto con sus hectareas (se genera un cuadrado
    aproximado). Una u otra, no las dos."""
    lat: float | None = Field(None, ge=-90, le=90)
    lon: float | None = Field(None, ge=-180, le=180)
    hectareas: float | None = Field(None, gt=0, le=HECTAREAS_MAX)
    perimetro: dict | None = None
    nombre: str | None = Field(None, max_length=60)

    @field_validator("nombre")
    @classmethod
    def _nombre_predio(cls, valor: str | None) -> str | None:
        return indicadores_locales.limpiar_texto(valor) if valor and valor.strip() else None

    @model_validator(mode="after")
    def _una_forma(self):
        punto = (self.lat, self.lon, self.hectareas)
        if self.perimetro is not None:
            if any(v is not None for v in punto):
                raise ValueError("Envia `perimetro` o `lat`/`lon`/`hectareas`, no ambos")
        elif any(v is None for v in punto):
            raise ValueError("Faltan `lat`, `lon` y `hectareas`, o bien `perimetro`")
        return self


class NombrePredio(BaseModel):
    nombre: str | None = Field(None, max_length=60)

    @field_validator("nombre")
    @classmethod
    def _nombre_predio(cls, valor: str | None) -> str | None:
        return indicadores_locales.limpiar_texto(valor) if valor and valor.strip() else None


class SueloDeclarado(BaseModel):
    """Lo que el agricultor responde sobre su suelo. Cada campo es opcional; null borra la respuesta."""
    drenaje: Literal["poorly", "well", "excessive"] | None = None
    salinidad: Literal["low", "medium", "high"] | None = None
    profundidad: Literal["very_shallow", "shallow", "medium", "deep"] | None = None
    fertilidad: Literal["low", "moderate", "high"] | None = None


class CultivoNuevo(BaseModel):
    especie: str = Field(min_length=1, max_length=120)
    variedad_local: str | None = Field(None, min_length=1, max_length=120)
    fecha_siembra: date


class RiegoDeclarado(BaseModel):
    fecha: date


# Los lotes de ganado del predio: lo minimo para estimar consumo, agua y alertas del clima (services/motor_ganado.py).
# Los rangos de peso aceptados por especie viven en regla_ganado ('plausibilidad_lote'); aca solo el cerco grueso.
LOTES_MAX_POR_PARCELA = 30
_CANDADO_LOTES = 7102       # espacio de los candados de pg_advisory_xact_lock del tope de lotes
CATEGORIAS_GANADO = {"bovino": ("seca_o_toro", "lactante", "crecimiento"),
                     "ovino": ("mantencion", "gestacion_tardia", "lactancia", "cordero_engorde")}
ESQUILA_DIAS_ATRAS_MAX = 400


class LoteNuevo(BaseModel):
    model_config = ConfigDict(extra="forbid")
    nombre: str | None = Field(None, max_length=60)
    especie: Literal["bovino", "ovino"]
    categoria: Literal["seca_o_toro", "lactante", "crecimiento", "mantencion", "gestacion_tardia", "lactancia",
                       "cordero_engorde"]
    n_animales: int = Field(ge=1, le=5000)
    peso_prom_kg: float = Field(ge=5, le=1200)
    fecha_esquila: date | None = None
    alimentacion: Literal["pradera", "pradera_suplemento", "racion"] | None = None

    @field_validator("nombre")
    @classmethod
    def _nombre_lote(cls, valor: str | None) -> str | None:
        return indicadores_locales.limpiar_texto(valor) if valor and valor.strip() else None

    @model_validator(mode="after")
    def _coherente(self):
        if self.categoria not in CATEGORIAS_GANADO[self.especie]:
            raise ValueError(f"la categoría {self.categoria} no corresponde a la especie {self.especie}")
        if self.fecha_esquila is not None and self.especie != "ovino":
            raise ValueError("solo los ovinos tienen fecha de esquila")
        return self


POTREROS_MAX_POR_PARCELA = 60
_CANDADO_POTREROS = 7103
TRASLADO_DIAS_ATRAS_MAX = 730


class PotreroCambios(BaseModel):
    """Lo que se puede cambiar de un potrero ya dibujado. Solo cambian los campos que vienen; null los borra."""
    model_config = ConfigDict(extra="forbid")
    nombre: str | None = Field(None, max_length=60)
    id_cultivo: int | None = Field(None, ge=1, le=2_147_483_647)
    id_lote: int | None = Field(None, ge=1, le=2_147_483_647)
    fecha: date | None = None     # cuando entraron o salieron los animales; sin ella, hoy

    @field_validator("nombre")
    @classmethod
    def _nombre_potrero(cls, valor: str | None) -> str | None:
        return indicadores_locales.limpiar_texto(valor) if valor and valor.strip() else None

    @model_validator(mode="after")
    def _un_uso(self):
        if self.id_cultivo is not None and self.id_lote is not None:
            raise ValueError("un potrero tiene un cultivo o un lote de animales, no los dos")
        return self


class PotreroNuevo(PotreroCambios):
    perimetro: dict


# Las labores que el agricultor anota en un cultivo (manejo_predio.tipo_labor). Fungicida y pesticida atenuan el
# dano que calcula el motor donde hay una regla de mitigacion (hoy, el tizon de la papa); fertilizacion y riego
# se anotan y el riego ademas alimenta el balance de agua.
LABORES_ANOTABLES = ("riego", "fertilizacion", "pesticida", "fungicida")
LABORES_MAX_POR_CULTIVO = 600


# El reporte de campo: lo que el agricultor ve en su cultivo (en que etapa esta). Se guarda en fenologia_observada.
FASES_REPORTE = ("brote", "hojas", "flor", "fruto", "amarilla", "cosecha")
REPORTES_MAX_POR_CULTIVO = 500


class ReporteDeCampo(BaseModel):
    fase: Literal["brote", "hojas", "flor", "fruto", "amarilla", "cosecha"]
    fecha: date
    capturado: datetime | None = None   # la hora del telefono al reportar: puede ser anterior a cuando llega


class LaborDeclarada(BaseModel):
    tipo: Literal["riego", "fertilizacion", "pesticida", "fungicida"]
    fecha: date


class ZonaNueva(BaseModel):
    nombre: str = Field(min_length=1, max_length=120)
    perimetro: dict

    @field_validator("nombre")
    @classmethod
    def _nombre_limpio(cls, valor: str) -> str:
        return indicadores_locales.limpiar_texto(valor)


class IndicadorNuevo(BaseModel):
    """Lo que la comunidad define: que se observa y que anuncia. El texto libre se limpia
    en el borde porque otros usuarios lo ven."""
    id_zona: int
    categoria: indicadores_locales.Categoria
    nombre: str = Field(min_length=1, max_length=120)
    evento: str = Field(min_length=1, max_length=200)
    significado: indicadores_locales.Significado
    nota: str | None = Field(None, min_length=1, max_length=300)
    mes_desde: int = Field(ge=1, le=12)
    mes_hasta: int = Field(ge=1, le=12)
    umbral_reportes: int = Field(3, ge=1, le=50)
    vigencia_dias: int = Field(90, ge=7, le=365)

    @field_validator("nombre", "evento", "nota")
    @classmethod
    def _texto_limpio(cls, valor: str | None) -> str | None:
        return None if valor is None else indicadores_locales.limpiar_texto(valor)


class EstadoIndicador(BaseModel):
    activo: bool


class ObservacionNueva(BaseModel):
    fecha_observada: date


# ---------------------------------------------------------------- dependencias de autorizacion
async def usuario_actual(token: str | None = Depends(_oauth2), session: AsyncSession = Depends(obtener_sesion)) -> dict:
    if not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Falta token")
    try:
        payload = decodificar_token(token)
    except Exception:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token inválido o expirado")
    fila = (await session.execute(
        text("SELECT id, nombre, rol FROM usuarios WHERE id = :id"), {"id": int(payload["sub"])}
    )).mappings().first()
    if not fila:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Usuario no existe")
    return dict(fila)


async def requerir_admin(usuario: dict = Depends(usuario_actual)) -> dict:
    if usuario["rol"] != "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Requiere rol admin")
    return usuario


# ---------------------------------------------------------------- endpoints
@app.get("/api/salud")
async def salud(session: AsyncSession = Depends(obtener_sesion)):
    """Para el chequeo de salud de la plataforma: responde 200 solo si la base contesta."""
    try:
        await session.execute(text("SELECT 1"))
    except Exception:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Base de datos no disponible")
    return {"estado": "ok"}


@app.get("/api/zonas")
async def listar_zonas():
    """Las comunas que se pueden mirar sin tener predio, con el punto donde abre el mapa (el pueblo cabecera)."""
    return [{"nombre": n, "lat": lat, "lon": lon} for n, (lat, lon) in zonas.COMUNAS.items()]


@app.get("/api/zonas/{nombre}/clima")
async def clima_zona(nombre: str, request: Request):
    """El tiempo de ahora en una comuna y la primera helada pronosticada (minima de 0 °C o menos en 7 dias), sin
    cuenta. Es pronostico de modelo (MET Norway), no medicion. Solo acepta comunas de la lista: no se consultan
    puntos que mande el cliente."""
    if nombre not in zonas.COMUNAS:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Comuna no existe")
    _frenar(_ZONAS_POR_IP, _ip_cliente(request))
    try:
        return await asyncio.to_thread(zonas.clima_de_zona, nombre)
    except Exception:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "El pronóstico no está disponible por ahora")


@app.get("/api/clima")
async def clima_en_punto(request: Request, lat: float = Query(..., ge=-90, le=90), lon: float = Query(..., ge=-180, le=180)):
    """El tiempo de ahora y la primera helada pronosticada en el punto donde esta la persona, sin cuenta ni lista de
    comunas. Las coordenadas se redondean a 0,1 grado antes de consultar (ver services.zonas). Pronostico de modelo
    (MET Norway), no medicion."""
    _frenar(_ZONAS_POR_IP, _ip_cliente(request))
    try:
        return await asyncio.to_thread(zonas.clima_en_punto, lat, lon)
    except Exception:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "El pronóstico no está disponible por ahora")


@app.post("/api/auth/registro", response_model=TokenOut)
async def registro_agricultor(datos: RegistroAgricultor, request: Request,
                               session: AsyncSession = Depends(obtener_sesion)):
    _frenar(_REGISTROS_POR_IP, _ip_cliente(request))
    existe = (await session.execute(
        text("SELECT id FROM usuarios WHERE telefono = :t"), {"t": datos.telefono}
    )).first()
    if existe:
        raise HTTPException(status.HTTP_409_CONFLICT, "Ese teléfono ya está registrado")
    fila = (await session.execute(
        text("""INSERT INTO usuarios (nombre, pais, telefono, password_hash, rol, geometria)
                 VALUES (:nombre, :pais, :telefono, :ph, 'agricultor', ST_SetSRID(ST_MakePoint(:lon, :lat), 4326))
                 RETURNING id"""),
        {"nombre": datos.nombre, "pais": datos.pais, "telefono": datos.telefono,
         "ph": hash_password(datos.password), "lon": datos.lon, "lat": datos.lat},
    )).first()
    await session.commit()
    return TokenOut(access_token=crear_token(fila.id, "agricultor"))


@app.post("/api/auth/anonimo", response_model=TokenOut, status_code=status.HTTP_201_CREATED)
async def sesion_anonima(request: Request, session: AsyncSession = Depends(obtener_sesion)):
    """Cuenta sin telefono ni contrasena para usar la app sin registro. El token que devuelve ES la
    cuenta: quien lo tiene ve y modifica los predios de esa cuenta, y nadie mas; no se puede volver a
    entrar a ella de otra forma (no tiene datos con que iniciar sesion). Rol siempre 'agricultor'."""
    _frenar(_ANONIMOS_POR_IP, _ip_cliente(request))
    _frenar(_ANONIMOS_GLOBAL, "global")
    fila = (await session.execute(
        text("""INSERT INTO usuarios (nombre, pais, rol, geometria)
                 VALUES ('Anónimo', 'Chile', 'agricultor', ST_SetSRID(ST_MakePoint(:lon, :lat), 4326))
                 RETURNING id"""), _PUNTO_ANONIMO)).first()
    await session.commit()
    return TokenOut(access_token=crear_token(fila.id, "agricultor", EXPIRACION_ANONIMO_MINUTOS))


@app.post("/api/auth/login", response_model=TokenOut)
async def login_agricultor(datos: LoginAgricultor, request: Request,
                           session: AsyncSession = Depends(obtener_sesion)):
    _frenar(_LOGINS_POR_IP, _ip_cliente(request))
    _frenar(_LOGINS_POR_CUENTA, "agricultor:" + datos.telefono.strip())
    fila = (await session.execute(
        text("SELECT id, password_hash, rol FROM usuarios WHERE telefono = :t"), {"t": datos.telefono}
    )).mappings().first()
    if not fila or not fila["password_hash"] or not verificar_password(datos.password, fila["password_hash"]):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Teléfono o contraseña incorrectos")
    return TokenOut(access_token=crear_token(fila["id"], fila["rol"]))


@app.post("/api/auth/login-admin", response_model=TokenOut)
async def login_admin(datos: LoginAdmin, request: Request, session: AsyncSession = Depends(obtener_sesion)):
    _frenar(_LOGINS_POR_IP, _ip_cliente(request))
    _frenar(_LOGINS_POR_CUENTA, "admin:" + datos.email.strip().lower())
    fila = (await session.execute(
        text("SELECT id, password_hash, rol FROM usuarios WHERE email = :e AND rol = 'admin'"), {"e": datos.email}
    )).mappings().first()
    if not fila or not fila["password_hash"] or not verificar_password(datos.password, fila["password_hash"]):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Email o contraseña incorrectos")
    return TokenOut(access_token=crear_token(fila["id"], fila["rol"]))


@app.post("/api/auth/renovar", response_model=TokenOut)
async def renovar_sesion(session: AsyncSession = Depends(obtener_sesion), usuario: dict = Depends(usuario_actual)):
    """Un token nuevo de un ano para una cuenta anonima, a cambio de uno que todavia vale. Como el token ES la
    cuenta, sin esto la cuenta moriria al cumplirse el ano aunque la persona la use todos los dias. Solo las
    cuentas anonimas (sin telefono ni email): las demas conservan su vigencia corta y no se prolongan."""
    _frenar(_RENOVACIONES_POR_USUARIO, str(usuario["id"]))
    fila = (await session.execute(text("SELECT telefono, email FROM usuarios WHERE id = :id"),
                                  {"id": usuario["id"]})).mappings().first()
    if usuario["rol"] != "agricultor" or fila is None or fila["telefono"] or fila["email"]:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Solo las cuentas anónimas se renuevan")
    return TokenOut(access_token=crear_token(usuario["id"], "agricultor", EXPIRACION_ANONIMO_MINUTOS))


@app.get("/api/auth/yo")
async def yo(usuario: dict = Depends(usuario_actual)):
    return usuario


# Todo lo que guarda la cuenta, hijos antes que padres: las tablas sin ON DELETE CASCADE harian fallar el borrado del
# predio o de la cuenta. Se nombran tambien las que tienen cascada, para no depender de que la base de produccion
# tenga cada migracion al dia. tests/test_borrar_cuenta.py revisa que ninguna tabla que apunte a la cuenta, a sus
# predios o a sus cultivos quede fuera de esta lista.
_PREDIOS = "SELECT id FROM parcela WHERE id_usuario = :u"
_CULTIVOS = f"SELECT id FROM predio_cultivos WHERE id_parcela IN ({_PREDIOS})"
_BUSQUEDAS = f"SELECT id FROM alerta_busqueda_variedad WHERE id_parcela_solicitante IN ({_PREDIOS})"
_TABLAS_DEL_PREDIO = (
    "clima_historico_parcela", "prioridades_agricultor", "job_extraccion", "cache_consulta_grilla", "cache_celda",
    "calibracion_microclima_parcela", "notificacion_pendiente", "potrero_estadia", "potrero",
    "lote_ganado", "relieve_parcela", "parcela_agua",
    "plan_infraestructura", "vigilancia_aviso", "vigilancia_revision",
)
BORRADO_CUENTA = (
    f"DELETE FROM fenologia_observada WHERE id_cultivo IN ({_CULTIVOS})",
    f"DELETE FROM manejo_predio WHERE id_cultivo IN ({_CULTIVOS})",
    f"DELETE FROM predio_cultivos WHERE id_parcela IN ({_PREDIOS})",
    f"DELETE FROM respuesta_alerta WHERE id_alerta IN ({_BUSQUEDAS}) OR id_usuario_respondiente = :u",
    f"DELETE FROM alerta_busqueda_variedad WHERE id_parcela_solicitante IN ({_PREDIOS})",
    *(f"DELETE FROM {tabla} WHERE id_parcela IN ({_PREDIOS})" for tabla in _TABLAS_DEL_PREDIO),
    "DELETE FROM bioindicador_observado WHERE id_usuario = :u",
    "DELETE FROM observacion_indicador WHERE id_usuario = :u",
    "DELETE FROM caracteristica_variedad_aportada WHERE id_usuario_aportante = :u",
    "DELETE FROM parcela WHERE id_usuario = :u",
    "DELETE FROM usuarios WHERE id = :u",
)


@app.post("/api/auth/cuenta/borrar")
async def borrar_cuenta(session: AsyncSession = Depends(obtener_sesion), usuario: dict = Depends(usuario_actual)):
    """Borra la cuenta y todo lo suyo en el servidor: predios, cultivos, labores, reportes, animales, planes,
    señales de la zona y la cuenta misma. Es lo que promete el registro ("borras todo desde tu perfil"). Va en una
    sola transaccion: o se borra todo o nada. Una cuenta de admin no se borra desde aqui."""
    if usuario["rol"] != "agricultor":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Solo se borran cuentas de agricultor desde la app")
    for sentencia in BORRADO_CUENTA:
        await session.execute(text(sentencia), {"u": usuario["id"]})
    await session.commit()
    return {"borrada": True}


# ---------------------------------------------------------------- flujo de predio (agricultor)
# Punto + hectareas -> poligono -> ingesta de las fuentes de sitio -> especies candidatas.

async def _parcela_autorizada(id_parcela: int, usuario: dict, session: AsyncSession) -> dict:
    """El predio, solo si es del usuario (o el usuario es admin). Un predio ajeno
    responde 404 igual que una inexistente: no se confirma que el id existe."""
    fila = (await session.execute(text("""
        SELECT p.id, p.id_usuario, p.altitud_msnm,
               p.suelo_drenaje, p.suelo_salinidad, p.suelo_profundidad, p.suelo_fertilidad,
               p.nombre, p.pais, p.region,
               ST_Y(ST_Centroid(p.geometria)) AS lat, ST_X(ST_Centroid(p.geometria)) AS lon,
               ST_Area(p.geometria::geography) / 10000 AS hectareas,
               ST_AsGeoJSON(p.geometria, 6) AS perimetro, p.origen_perimetro, p.lado_celda_m,
               e.eco_name AS ecorregion, e.bioma_wwf AS bioma
        FROM parcela p LEFT JOIN ecoregion_wwf e ON e.id = p.id_ecoregion
        WHERE p.id = :id
    """), {"id": id_parcela})).mappings().first()
    if not fila or (fila["id_usuario"] != usuario["id"] and usuario["rol"] != "admin"):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Predio no existe")
    parcela = dict(fila)
    del parcela["id_usuario"]
    parcela["suelo"] = {campo: parcela.pop(f"suelo_{campo}") for campo in catalogo_especies.CAMPOS_SUELO}
    parcela["hectareas"] = round(parcela["hectareas"], 2)
    parcela["perimetro"] = json.loads(parcela["perimetro"])
    # Fuente: Biomes and Ecoregions 2017 (RESOLVE), CC-BY 4.0 -- citar donde se muestre.
    nombre, bioma = parcela.pop("ecorregion"), parcela.pop("bioma")
    parcela["ecorregion"] = {"nombre": nombre, "bioma": bioma} if nombre else None
    return parcela


_REFERENCIA_REINTENTO_S = 600
_referencia_intentada: dict[int, float] = {}


async def _escribir_referencia(id_parcela: int) -> None:
    """Tarea en segundo plano: escribe pais y region del predio con la geocodificacion inversa. Si el servicio falla
    o no conoce el lugar, queda en NULL y se reintenta al ver el predio, no antes de 10 minutos."""
    ahora = asyncio.get_running_loop().time()
    if ahora - _referencia_intentada.get(id_parcela, -_REFERENCIA_REINTENTO_S) < _REFERENCIA_REINTENTO_S:
        return
    _referencia_intentada[id_parcela] = ahora
    async with base_de_datos.SessionLocal() as session:
        centro = (await session.execute(text(
            "SELECT ST_Y(ST_Centroid(geometria)) AS lat, ST_X(ST_Centroid(geometria)) AS lon "
            "FROM parcela WHERE id = :id"), {"id": id_parcela})).mappings().first()
        if centro is None:
            return
        try:
            pais, region = await asyncio.to_thread(cliente_geocodificacion.referencia, centro["lat"], centro["lon"])
        except Exception:
            return
        if pais or region:
            await session.execute(text("UPDATE parcela SET pais = :pais, region = :region WHERE id = :id"),
                                   {"pais": pais, "region": region, "id": id_parcela})
            await session.commit()


def _validar_perimetro(perimetro: dict) -> str:
    """Primera validacion del poligono dibujado, sin tocar la base: forma del GeoJSON,
    tope de vertices y coordenadas dentro de rango. Devuelve el GeoJSON normalizado (un
    solo anillo, cerrado, solo lon/lat) listo para ST_GeomFromGeoJSON. Levanta 422."""
    def rechazar(motivo: str):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"Perímetro inválido: {motivo}")

    if perimetro.get("type") != "Polygon" or not isinstance(perimetro.get("coordinates"), list):
        rechazar("debe ser un GeoJSON de tipo Polygon")
    anillos = perimetro["coordinates"]
    if len(anillos) != 1 or not isinstance(anillos[0], list):
        rechazar("debe tener un solo contorno, sin huecos")
    if not 3 <= len(anillos[0]) <= VERTICES_MAX_PERIMETRO:
        rechazar(f"debe tener entre 3 y {VERTICES_MAX_PERIMETRO} vértices")
    anillo = []
    for punto in anillos[0]:
        if (not isinstance(punto, (list, tuple)) or len(punto) < 2
                or not all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)
                           for v in punto[:2])):
            rechazar("cada vértice debe ser [longitud, latitud]")
        lon, lat = float(punto[0]), float(punto[1])
        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            rechazar("las coordenadas quedan fuera de rango")
        anillo.append([lon, lat])
    if anillo[0] != anillo[-1]:
        anillo.append(anillo[0])     # un dibujo sin cerrar se cierra aca
    if len(anillo) < 4:
        rechazar("necesita al menos tres vértices distintos")
    return json.dumps({"type": "Polygon", "coordinates": [anillo]})


@app.post("/api/parcelas", status_code=status.HTTP_201_CREATED)
async def crear_parcela(datos: ParcelaNueva, tareas: BackgroundTasks, request: Request,
                         session: AsyncSession = Depends(obtener_sesion),
                         usuario: dict = Depends(usuario_actual)):
    """Flujo 1, paso 7. Con `perimetro`, el predio es el poligono que el agricultor dibujo.
    Sin el, da un punto y las hectareas y el perimetro es un cuadrado de esa area centrado
    en el punto (aproximacion declarada, no un deslinde), armado en metros en la zona UTM
    del punto. En los dos casos deja encolada la ingesta y responde sin esperarla."""
    _frenar(_PARCELAS_POR_IP, _ip_cliente(request))
    dibujado = _validar_perimetro(datos.perimetro) if datos.perimetro is not None else None
    if dibujado is None and not (abs(datos.lat) <= 80 and abs(datos.lon) <= 179):
        # El cuadrado del punto se arma en UTM (80 S a 84 N) y no puede cruzar el antimeridiano.
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "El punto queda fuera de la zona donde se pueden crear terrenos")
    if usuario["rol"] != "admin":
        cantidad = (await session.execute(
            text("SELECT count(*) FROM parcela WHERE id_usuario = :u"), {"u": usuario["id"]})).scalar_one()
        if cantidad >= PARCELAS_MAX_POR_USUARIO:
            raise HTTPException(status.HTTP_409_CONFLICT,
                                 f"Ya tienes {PARCELAS_MAX_POR_USUARIO} predios, el máximo permitido")

    if dibujado is not None:
        # Segunda validacion, geometrica, en PostGIS: que el poligono no se cruce a si
        # mismo y que su superficie tenga sentido. Recien entonces se inserta.
        forma = (await session.execute(text("""
            SELECT ST_IsValid(g) AND ST_IsSimple(g) AS valido, ST_Area(g::geography) / 10000 AS hectareas
            FROM (SELECT ST_SetSRID(ST_GeomFromGeoJSON(:gj), 4326) AS g) x
        """), {"gj": dibujado})).mappings().first()
        if not forma["valido"]:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                                 "El perímetro se cruza a sí mismo; dibújalo de nuevo sin cruzar líneas")
        if not HECTAREAS_MIN_DIBUJADO <= forma["hectareas"] <= HECTAREAS_MAX:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                                 f"El perímetro mide {forma['hectareas']:.2f} hectáreas; debe medir entre "
                                 f"{HECTAREAS_MIN_DIBUJADO} y {HECTAREAS_MAX:.0f}")
        id_parcela = (await session.execute(text("""
            INSERT INTO parcela (id_usuario, nombre, geometria, origen_perimetro)
            VALUES (:usuario, :nombre, ST_ForcePolygonCCW(ST_Force2D(ST_SetSRID(ST_GeomFromGeoJSON(:gj), 4326))), 'dibujado')
            RETURNING id
        """), {"usuario": usuario["id"], "gj": dibujado, "nombre": datos.nombre})).scalar_one()
    else:
        srid_utm = (32700 if datos.lat < 0 else 32600) + int((datos.lon + 180) // 6) + 1
        medio_lado_m = (datos.hectareas * 10_000) ** 0.5 / 2
        id_parcela = (await session.execute(text("""
            INSERT INTO parcela (id_usuario, nombre, geometria)
            VALUES (:usuario, :nombre, ST_Transform(ST_Expand(ST_Transform(
                        ST_SetSRID(ST_MakePoint(:lon, :lat), 4326), CAST(:srid AS integer)),
                        CAST(:medio_lado AS double precision)), 4326))
            RETURNING id
        """), {"usuario": usuario["id"], "nombre": datos.nombre, "lon": datos.lon, "lat": datos.lat,
               "srid": srid_utm, "medio_lado": medio_lado_m})).scalar_one()
    # Grilla del predio: zona UTM de su centro y lado de celda segun su superficie.
    centro = (await session.execute(text("""
        SELECT ST_Y(ST_Centroid(geometria)) AS lat, ST_X(ST_Centroid(geometria)) AS lon,
               ST_Area(geometria::geography) AS m2 FROM parcela WHERE id = :id
    """), {"id": id_parcela})).mappings().first()
    await session.execute(
        text("UPDATE parcela SET srid_utm = :srid, lado_celda_m = :lado WHERE id = :id"),
        {"id": id_parcela, "lado": lado_celda_para(centro["m2"]),
         "srid": (32700 if centro["lat"] < 0 else 32600) + int((centro["lon"] + 180) // 6) + 1})
    # Ecorregion: la que contiene el centroide o, si cae en un borde simplificado (costa),
    # la mas cercana a menos de 5 km. Sin ninguna, queda en NULL.
    await session.execute(text("""
        UPDATE parcela p SET id_ecoregion = (
            SELECT e.id FROM ecoregion_wwf e
            WHERE ST_DWithin(e.geometria::geography, ST_Centroid(p.geometria)::geography, 5000)
            ORDER BY ST_Distance(e.geometria::geography, ST_Centroid(p.geometria)::geography) LIMIT 1)
        WHERE p.id = :id
    """), {"id": id_parcela})
    await session.commit()

    jobs = await ingesta_predio.encolar(session, id_parcela)
    tareas.add_task(ingesta_predio.ingerir_predio, id_parcela, jobs)
    tareas.add_task(_escribir_referencia, id_parcela)
    parcela = await _parcela_autorizada(id_parcela, usuario, session)
    return {**parcela, "estado_ingesta": await ingesta_predio.estado_ingesta(session, id_parcela)}


@app.get("/api/parcelas")
async def listar_parcelas(session: AsyncSession = Depends(obtener_sesion),
                           usuario: dict = Depends(usuario_actual)):
    filas = (await session.execute(text("""
        SELECT id, nombre, pais, region, altitud_msnm, ST_Y(ST_Centroid(geometria)) AS lat, ST_X(ST_Centroid(geometria)) AS lon,
               round((ST_Area(geometria::geography) / 10000)::numeric, 2)::float AS hectareas,
               ST_AsGeoJSON(geometria, 6) AS perimetro
        FROM parcela WHERE id_usuario = :u ORDER BY id
    """), {"u": usuario["id"]})).mappings().all()
    return {"parcelas": [{**f, "perimetro": json.loads(f["perimetro"])} for f in filas]}


@app.get("/api/parcelas/{id_parcela}")
async def ver_parcela(id_parcela: int, tareas: BackgroundTasks, session: AsyncSession = Depends(obtener_sesion),
                       usuario: dict = Depends(usuario_actual)):
    parcela = await _parcela_autorizada(id_parcela, usuario, session)
    if not parcela["pais"] and not parcela["region"]:
        tareas.add_task(_escribir_referencia, id_parcela)
    # Los focos de calor se leen aca (Tu terreno, Hoy): si la revision esta vencida, o nunca corrio para esta
    # predio, se deja refrescandose. Antes solo se refrescaba al pedir el seguimiento de un cultivo, asi que
    # un predio sin cultivos se quedaba con los focos del dia en que se marco, o sin revisar para siempre.
    jobs = await ingesta_predio.encolar(session, id_parcela, ("firms", "inundacion"))
    if jobs:
        tareas.add_task(ingesta_predio.ingerir_predio, id_parcela, jobs)
    return {**parcela, "incendios_cercanos": await leer_incendios(session, id_parcela),
            "cercania_cauce": await leer_cercania_cauce(session, id_parcela),
            "curva_satelital": await leer_disponibilidad_optica(session, id_parcela),
            "estado_ingesta": await ingesta_predio.estado_ingesta(session, id_parcela)}


@app.put("/api/parcelas/{id_parcela}/nombre")
async def guardar_nombre(id_parcela: int, datos: NombrePredio, session: AsyncSession = Depends(obtener_sesion),
                          usuario: dict = Depends(usuario_actual)):
    """Nombre de referencia del predio, el que le pone el agricultor. null lo borra."""
    await _parcela_autorizada(id_parcela, usuario, session)
    await session.execute(text("UPDATE parcela SET nombre = :nombre WHERE id = :id"),
                           {"nombre": datos.nombre, "id": id_parcela})
    await session.commit()
    return {"nombre": datos.nombre}


@app.put("/api/parcelas/{id_parcela}/suelo")
async def guardar_suelo(id_parcela: int, datos: SueloDeclarado, session: AsyncSession = Depends(obtener_sesion),
                         usuario: dict = Depends(usuario_actual)):
    """Guarda lo que el agricultor responde sobre su suelo: drenaje, sal, profundidad y
    fertilidad. Cambia solo los campos que vienen en el cuerpo; null borra la respuesta. Estos
    datos no se pueden medir desde el satelite: entran a la lista de especies tal como el
    agricultor los declara."""
    await _parcela_autorizada(id_parcela, usuario, session)
    cambios = {campo: getattr(datos, campo) for campo in datos.model_fields_set if campo in catalogo_especies.CAMPOS_SUELO}
    if cambios:
        # Los nombres de columna salen de CAMPOS_SUELO, nunca del cuerpo de la peticion.
        asignaciones = ", ".join(f"suelo_{campo} = :{campo}" for campo in cambios)
        await session.execute(text(f"UPDATE parcela SET {asignaciones} WHERE id = :id"), {**cambios, "id": id_parcela})
        await session.commit()
    return {"suelo": (await _parcela_autorizada(id_parcela, usuario, session))["suelo"]}


DIAS_COMPARAR_ANO = 15   # margen para comparar con "hace un ano": mas lejos ya es otra etapa del cultivo


@app.get("/api/parcelas/{id_parcela}/mapa")
async def mapa_parcela(id_parcela: int, tareas: BackgroundTasks,
                        capa: str = Query("ndvi", pattern="^(" + "|".join(CAPAS_MAPA) + ")$"),
                        fecha: date | None = None,
                        session: AsyncSession = Depends(obtener_sesion),
                        usuario: dict = Depends(usuario_actual)):
    """El predio como mapa: un GeoJSON con una entidad por celda de su grilla, recortada
    a la forma del perimetro, y en cada una el valor de la capa pedida -- ver
    repositorio_clima.leer_mapa() y CAPAS_MAPA. Capas: 'ndvi' (vigor de la vegetacion,
    Sentinel-2, el ultimo dato util), 'altitud' y 'pendiente' (relieve, dato fijo) y 'hand'
    (altura sobre el cauce mas cercano, dato fijo). Si
    los datos de la capa faltan o estan vencidos los deja cargandose y responde con lo
    que hay. `fecha` elige una de las `pasadas` que trae la respuesta; `hace_un_ano` es el
    verdor medio del predio un ano antes de la ultima, si el satelite lo vio."""
    parcela = await _parcela_autorizada(id_parcela, usuario, session)
    fuente = CAPAS_MAPA[capa]["fuente_ingesta"]
    jobs = await ingesta_predio.encolar(session, id_parcela, (fuente,))
    if jobs:
        tareas.add_task(ingesta_predio.ingerir_predio, id_parcela, jobs)
    mapa = await leer_mapa(session, id_parcela, capa, fecha=fecha)
    hace_un_ano = None
    if mapa["pasadas"]:
        meta = date.fromisoformat(mapa["pasadas"][-1]["fecha"]) - timedelta(days=365)
        cerca = [o for o in await leer_ndvi(session, id_parcela, meta - timedelta(days=DIAS_COMPARAR_ANO + 5))
                 if abs((o["fecha"] - meta).days) <= DIAS_COMPARAR_ANO]
        if cerca:
            o = min(cerca, key=lambda o: abs((o["fecha"] - meta).days))
            hace_un_ano = {"fecha": o["fecha"].isoformat(), "media": round(o["ndvi"], 3)}
    estado = await ingesta_predio.estado_ingesta(session, id_parcela)
    return {**mapa, "hace_un_ano": hace_un_ano, "id_parcela": id_parcela, "origen_perimetro": parcela["origen_perimetro"],
            "lado_celda_m": parcela["lado_celda_m"], "hectareas": parcela["hectareas"],
            "estado_ingesta": estado[fuente]}


@app.post("/api/parcelas/{id_parcela}/ingesta", status_code=status.HTTP_202_ACCEPTED)
async def reintentar_ingesta(id_parcela: int, tareas: BackgroundTasks,
                              session: AsyncSession = Depends(obtener_sesion),
                              usuario: dict = Depends(usuario_actual)):
    """Vuelve a encolar solo las fuentes que fallaron, se interrumpieron o nunca
    corrieron -- las completas y las que estan en curso no se repiten."""
    await _parcela_autorizada(id_parcela, usuario, session)
    jobs = await ingesta_predio.encolar(session, id_parcela)
    if jobs:
        tareas.add_task(ingesta_predio.ingerir_predio, id_parcela, jobs)
    return {"fuentes_encoladas": list(jobs),
            "estado_ingesta": await ingesta_predio.estado_ingesta(session, id_parcela)}


def _armar_datos_sitio(parcela: dict, sitio: dict):
    """Lo que el ranking y el motor de rotacion esperan de un predio: el clima de CR2MET (una celda de 5 km) llevado a
    la altura del predio, sus normales y el suelo declarado. Devuelve (datos_sitio, clima, correccion, altitud,
    textura)."""
    altitud = sitio["altitud_dem_m"] if sitio["altitud_dem_m"] is not None else parcela["altitud_msnm"]
    correccion = catalogo_especies.delta_temperatura_por_altitud(altitud, sitio["altitud_celda_m"])
    clima = catalogo_especies.corregir_temperatura(sitio["clima"], correccion)
    normales = catalogo_especies.normales_mensuales(clima)
    textura = catalogo_especies.clase_textura(sitio["arcilla_pct"], sitio["arena_pct"])
    datos_sitio = {"normales": normales, "ph": sitio["ph"], "ghi_mensual": sitio["ghi_mensual"], "awc_mm": sitio["awc_mm"],
                   "altitud_m": altitud, "textura": textura, "suelo": parcela["suelo"],
                   "textura_posibles": catalogo_especies.clases_textura_posibles(sitio["arcilla_pct"], sitio["arena_pct"])}
    datos_sitio["et0_factor_mensual"] = sitio.get("et0_factor_mensual")
    return datos_sitio, clima, correccion, altitud, textura


def _resumen_sitio(parcela: dict, sitio: dict, normales: dict, altitud, correccion: float, textura) -> dict:
    """Lo medido del sitio tal como lo ve el agricultor (Tu terreno): normales de clima, radiacion, suelo y altitud."""
    inicio, fin = sitio["periodo_clima"]
    redondear = lambda serie: None if serie is None else [round(v, 2) for v in serie]
    return {
        "periodo_clima": [inicio.isoformat(), fin.isoformat()],
        "temperatura_media_mensual": redondear(normales["tmedia"]),
        "temperatura_minima_mas_baja_mensual": redondear(normales["tmin_extrema"]),
        "lluvia_mensual_mm": redondear(normales["lluvia"]),
        "lluvia_anual_mm": None if normales["lluvia"] is None else round(sum(normales["lluvia"]), 1),
        "ghi_mensual_kwh_m2_dia": redondear(sitio["ghi_mensual"]),
        "fuente_radiacion": sitio["fuente_radiacion"], "fuente_clima": sitio.get("fuente_clima"),
        "ph": sitio["ph"], "agua_disponible_suelo_mm": sitio["awc_mm"], "fuente_agua_suelo": sitio.get("fuente_agua_suelo"),
        "altitud_m": None if altitud is None else round(altitud),
        "altitud_celda_m": None if sitio["altitud_celda_m"] is None else round(sitio["altitud_celda_m"]),
        "correccion_temperatura_c": round(correccion, 2),
        "textura": textura, "suelo": parcela["suelo"],
    }


@app.get("/api/parcelas/{id_parcela}/sitio")
async def sitio_parcela(id_parcela: int, tareas: BackgroundTasks, session: AsyncSession = Depends(obtener_sesion),
                         usuario: dict = Depends(usuario_actual)):
    """Lo medido del sitio del predio (clima normal, radiacion, pH, agua del suelo, altitud), sin calcular el
    ranking de especies: es lo que Tu terreno necesita y cambia muy de vez en cuando, asi que el cliente lo guarda.
    Mismo contenido que `datos_sitio` de candidatas_siembra. Responde 409 mientras no haya clima del predio."""
    parcela = await _parcela_autorizada(id_parcela, usuario, session)
    jobs = await ingesta_predio.encolar(session, id_parcela, ingesta_predio.FUENTES_DE_SITIO)
    if jobs:
        tareas.add_task(ingesta_predio.ingerir_predio, id_parcela, jobs)
    sitio = await leer_sitio(session, id_parcela)
    datos_sitio, _clima, correccion, altitud, textura = _armar_datos_sitio(parcela, sitio)
    normales = datos_sitio["normales"]
    if normales["tmedia"] is None:
        raise HTTPException(status.HTTP_409_CONFLICT, {
            "mensaje": "Todavía no hay un año de clima para este predio",
            "estado_ingesta": await ingesta_predio.estado_ingesta(session, id_parcela)})
    return {"parcela": id_parcela, "datos_sitio": _resumen_sitio(parcela, sitio, normales, altitud, correccion, textura),
            "datos_faltantes": catalogo_especies.datos_faltantes(datos_sitio)}


@app.get("/api/parcelas/{id_parcela}/candidatas_siembra")
async def candidatas_siembra(id_parcela: int, tareas: BackgroundTasks,
                              limite: int = Query(20, ge=1, le=200),
                              categorias: str | None = Query(None, max_length=300),
                              incluir_no_aptas: bool = False,
                              especie: str | None = Query(None, max_length=300),
                              riego: bool = False,
                              clima_futuro: Literal["tradicional", "emergente", "en_riesgo"] | None = None,
                              escenario: Escenario = "observado",
                              session: AsyncSession = Depends(obtener_sesion),
                              usuario: dict = Depends(usuario_actual)):
    """Flujo 1b: especies candidatas para el predio, de mas a menos idoneas, segun
    tolerancia climatica (temperatura y helada letal), humedad (lluvia), pH y radiacion
    -- ver catalogo_especies.ranking_idoneidad(). `categorias`: lista separada por coma
    de categorias de EcoCrop (ej. 'vegetables,roots/tubers'); sin ella se dejan fuera
    forestales, ornamentales y malezas. `limite` se aplica despues de filtrar por
    categorias, y `especies_aptas` / `especies_evaluadas` cuentan solo esas categorias.
    `especie`: lista separada por coma de claves; devuelve solo esas, aptas o no, sin
    aplicar `limite` ni `incluir_no_aptas`. `riego`: el calculo parte de que el agricultor
    repone la falta de lluvia (por defecto, solo lluvia). `datos_faltantes` lista lo que no
    se pudo medir del sitio. Responde 409 mientras no haya clima del predio.

    Con la serie historica del predio (35 anos, ver multianual.py) cada especie se evalua en cada ano:
    `apta` es que su ano dificil reciente (el peor decil de los ultimos 15) llegue al minimo, `puntaje` es la
    compatibilidad tipica (la mediana) y `puntaje_ano_dificil` la del peor decil. `clima` trae los tres periodos
    (historico, reciente, proyectado a 2040 con la tendencia de la propia serie) y la categoria: tradicional,
    emergente o en_riesgo; `clima_futuro` filtra por ella e incluye las que aun no son aptas. `escenario`: como
    cambia el clima hasta 2040: la tendencia observada en el predio (por defecto) o el cambio mes a mes de cinco
    modelos CMIP6 en SSP2-4.5 o SSP5-8.5 (entonces `serie_climatica` trae `cmip6` e `indicadores`). Fuera de Chile no
    hay modelos y se usa la observada: la respuesta dice en `escenario` cual se uso. Sin historia todavia se usa el
    ano de clima de antes."""
    parcela = await _parcela_autorizada(id_parcela, usuario, session)
    # Solo las fuentes de sitio: CR2MET vence cada mes y, si la tarea programada no
    # corrio, esta consulta lo deja refrescandose.
    jobs = await ingesta_predio.encolar(session, id_parcela, ingesta_predio.FUENTES_DE_SITIO)
    if jobs:
        tareas.add_task(ingesta_predio.ingerir_predio, id_parcela, jobs)
    estado = await ingesta_predio.estado_ingesta(session, id_parcela)
    sitio = await leer_sitio(session, id_parcela)
    datos_sitio, clima, correccion, altitud, textura = _armar_datos_sitio(parcela, sitio)
    normales = datos_sitio["normales"]
    if normales["tmedia"] is None:
        raise HTTPException(status.HTTP_409_CONFLICT, {
            "mensaje": "Todavía no hay un año de clima para este predio", "estado_ingesta": estado})

    filtro = {c.strip() for c in categorias.split(",") if c.strip()} if categorias else None
    pedidas = {e.strip() for e in especie.split(",") if e.strip()} if especie else None
    historia = await leer_historia(session, id_parcela)
    cmip6 = _cmip6_del_predio(parcela, escenario)
    escenario = escenario if cmip6 is not None else "observado"
    clave = (id_parcela, riego, escenario, frozenset(filtro) if filtro else None,
             frozenset(pedidas) if pedidas else None, tuple(sorted((parcela["suelo"] or {}).items())),
             sitio["periodo_clima"], len(historia or {}), sitio["ph"], sitio["awc_mm"], altitud)

    async def calcular():
        # Con su propia sesion: el calculo lo comparten otras solicitudes y no debe caer con la de quien lo lanzo.
        async with base_de_datos.SessionLocal() as sesion_propia:
            return await multianual.ranking_multianual(
                datos_sitio, multianual.RepositorioCacheado(RepositorioPostgres(sesion_propia), _ALMACEN_CATALOGO),
                historia, clima, parcela["lat"], categorias=filtro, riego=riego,
                delta_temp=correccion, cmip6=cmip6,
                incluir_silvestres=bool(especie),   # pedir una especie puntual la devuelve aunque sea maleza
                unir_variedades=not especie,        # y se puede pedir una variedad puntual, no solo la que gana
                solo=pedidas)                       # sin simular las demas especies del catalogo

    ranking, serie = await _RANKINGS.obtener(clave, calcular)
    evaluadas = len(ranking)
    aptas = sum(1 for r in ranking if r["apta"])
    por_categoria = {c: sum(1 for r in ranking if (r.get("clima") or {}).get("categoria") == c)
                     for c in ("tradicional", "emergente", "en_riesgo")}
    if clima_futuro:
        # una especie 'emergente' puede no ser apta todavia: la categoria ya dice que importa, aptas o no
        ranking = [r for r in ranking if (r.get("clima") or {}).get("categoria") == clima_futuro]
        incluir_no_aptas = True
    lista = catalogo_especies.seleccionar_candidatas(ranking, limite, incluir_no_aptas, especie)

    return {
        "parcela": id_parcela, "hectareas": parcela["hectareas"], "estado_ingesta": estado,
        "datos_sitio": _resumen_sitio(parcela, sitio, normales, altitud, correccion, textura),
        "especies_evaluadas": evaluadas, "especies_aptas": aptas,
        "criterio": "multianual" if serie else "un_ano", "serie_climatica": serie, "escenario": escenario,
        "especies_por_categoria_clima": por_categoria if serie else None,
        "riego": riego, "datos_faltantes": catalogo_especies.datos_faltantes(datos_sitio),
        "suelo_sin_declarar": catalogo_especies.suelo_sin_declarar(datos_sitio),
        "candidatas": lista,
    }


async def _cortes_vocacion(session: AsyncSession) -> dict:
    """Cortes de nivel de regla_vocacion sobre los valores de partida del codigo. Si la tabla aun no existe en una base
    ya desplegada (falta correr database/migracion_vocaciones.sql), quedan los del codigo."""
    cortes = dict(vocaciones.CORTES_POR_DEFECTO)
    try:
        async with session.begin_nested():
            filas = (await session.execute(text("SELECT clave, valor FROM regla_vocacion"))).mappings().all()
    except Exception as exc:  # noqa: BLE001 -- tabla ausente: se sigue con los valores del codigo
        _log.warning("regla_vocacion no disponible (%s): se usan los cortes del codigo", exc.__class__.__name__)
        return cortes
    for f in filas:
        if f["clave"] in cortes:
            cortes[f["clave"]] = json.loads(f["valor"]) if isinstance(f["valor"], str) else f["valor"]
    return cortes


@app.get("/api/parcelas/{id_parcela}/vocaciones")
async def vocaciones_predio(id_parcela: int, tareas: BackgroundTasks, session: AsyncSession = Depends(obtener_sesion),
                            usuario: dict = Depends(usuario_actual)):
    """Para que sirve este terreno: una nota por vocacion (cultivos, frutales, bosque, ganado) con las especies que la
    sostienen, que la frena y si con riego subiria. Ver services/vocaciones.py. Responde 409 mientras no haya clima."""
    parcela = await _parcela_autorizada(id_parcela, usuario, session)
    jobs = await ingesta_predio.encolar(session, id_parcela, ingesta_predio.FUENTES_DE_SITIO)
    if jobs:
        tareas.add_task(ingesta_predio.ingerir_predio, id_parcela, jobs)
    sitio = await leer_sitio(session, id_parcela)
    datos_sitio, clima, correccion, altitud, _textura = _armar_datos_sitio(parcela, sitio)
    if datos_sitio["normales"]["tmedia"] is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Todavía no hay un año de clima para este predio")
    historia = await leer_historia(session, id_parcela)
    filtro = vocaciones.TODAS_LAS_CATEGORIAS

    async def ranking(riego: bool):
        clave = (id_parcela, riego, "observado", filtro, None, tuple(sorted((parcela["suelo"] or {}).items())),
                 sitio["periodo_clima"], len(historia or {}), sitio["ph"], sitio["awc_mm"], altitud)

        async def calcular():
            async with base_de_datos.SessionLocal() as sesion_propia:
                return await multianual.ranking_multianual(
                    datos_sitio, multianual.RepositorioCacheado(RepositorioPostgres(sesion_propia), _ALMACEN_CATALOGO),
                    historia, clima, parcela["lat"], categorias=filtro, riego=riego, delta_temp=correccion)
        return (await _RANKINGS.obtener(clave, calcular))[0]

    sin_riego, con_riego = await ranking(False), await ranking(True)

    reglas = await _reglas_ganado(session)
    ks = None
    if clima is not None and len(clima):
        numerico = clima[["tmin", "tmax", "lluvia"]].astype(float).dropna()
        awc = sitio["awc_mm"] or catalogo_especies.AWC_POR_DEFECTO_MM
        ks = (balance_agua(numerico, parcela["lat"], awc)["agua"] / 0.5).clip(upper=1.0)
    cortes = await _cortes_vocacion(session)
    ua_ha = vocaciones.carga_ua_ha(vocaciones.produccion_pasto_anual(clima, ks, reglas), reglas, cortes["utilizacion_pasto"])
    return {"parcela": id_parcela, "hectareas": parcela["hectareas"],
            **vocaciones.vocaciones(sin_riego, con_riego, ua_ha, parcela["hectareas"], cortes,
                                    catalogo_especies.datos_faltantes(datos_sitio))}


@app.get("/api/parcelas/{id_parcela}/ventana_siembra")
async def ventana_siembra_predio(id_parcela: int,
                                 especie: str | None = Query(None, max_length=300),
                                 limite: int = Query(30, ge=1, le=200),
                                 session: AsyncSession = Depends(obtener_sesion),
                                 usuario: dict = Depends(usuario_actual)):
    """Cuando sembrar cada especie anual en este predio, segun su propio clima historico (ver services/ventana_siembra.py):
    la ventana de fechas en que el ciclo se cumple en al menos el 80 % de los anos, la mejor fecha y si la fecha fija de
    la especie cae dentro. `especie`: lista separada por coma de claves; sin ella salen las anuales del catalogo con
    ventana, las que tienen seguimiento primero. Informativo: no cambia el ranking ni la rotacion. Responde 409 si el
    predio todavia no tiene historia de clima."""
    await _parcela_autorizada(id_parcela, usuario, session)
    historia = await leer_historia(session, id_parcela)
    if not historia:
        raise HTTPException(status.HTTP_409_CONFLICT, "Todavía no hay historia de clima para este predio")
    repo = RepositorioPostgres(session)
    pedidas = [e.strip() for e in especie.split(",") if e.strip()] if especie else None
    requisitos = {r["especie"]: r for r in await repo.requisitos_genericos()}
    identidades = await repo.identidades()
    con_fenologia = await repo.especies_con_fenologia()
    con_rasgos = set(await repo.especies_con_rasgos_rotacion())
    claves = pedidas or [
        c for c in requisitos
        if not ((cats := set((identidades.get(c) or {}).get("categorias") or []))
                and (cats <= catalogo_especies.CATEGORIAS_NO_CULTIVO or "weed" in cats))]
    resultados = []
    for clave in claves:
        req = requisitos.get(clave)
        if req is None:
            continue
        rasgos = await repo.rasgos_rotacion(clave) if clave in con_rasgos else None
        fija = (rasgos["siembra_mes"], rasgos.get("siembra_dia") or 1) if rasgos and not rasgos.get("perenne") \
            and rasgos.get("siembra_mes") else None
        r = ventana_siembra.ventana_siembra(req, historia, fija)
        if pedidas is None and r["estado"] == "no_modelado":
            continue
        ident = identidades.get(clave) or {}
        resultados.append({"especie": clave, "nombre": ident.get("nombre_es") or ident.get("nombre_cientifico") or clave,
                           "con_seguimiento": clave in con_fenologia, **r})
    resultados.sort(key=lambda x: (not x["con_seguimiento"], x["estado"] != "ok", x["nombre"]))
    return {"parcela": id_parcela, "evaluadas": len(resultados), "especies": resultados[:limite],
            "fuente": catalogo_especies.FUENTE_ECOCROP}


_ROTACION_POR_USUARIO = LimiteIntentos(20, 60 * 60)   # cada consulta son unos segundos de calculo


@app.get("/api/parcelas/{id_parcela}/rotacion/comparar")
async def comparar_rotaciones(id_parcela: int,
                              riego: bool = False,
                              escenario: Escenario = "observado",
                              largo_max: int = Query(5, ge=3, le=5),
                              limite: int = Query(5, ge=1, le=8),
                              session: AsyncSession = Depends(obtener_sesion),
                              usuario: dict = Depends(usuario_actual)):
    """Compara estrategias de rotacion para el predio desde la proxima temporada: repetir el cultivo actual contra las
    mejores rotaciones de 3 a `largo_max` temporadas, con el mismo modelo de agua y de riesgo del ranking de especies
    (ver services/plan_rotacion.py). Las solanaceas nunca van una tras otra, tambien contra lo ya sembrado. `escenario`
    y `riego` como en candidatas_siembra. Salen al menos 3 estrategias si hay especies viables, aunque `limite` sea
    menor. El puntaje ordena opciones; no predice rendimiento. 409 si no hay clima o historia suficiente."""
    _frenar(_ROTACION_POR_USUARIO, f"usuario:{usuario['id']}")
    parcela = await _parcela_autorizada(id_parcela, usuario, session)
    sitio = await leer_sitio(session, id_parcela)
    datos_sitio, _, correccion, _, _ = _armar_datos_sitio(parcela, sitio)
    if datos_sitio["normales"]["tmedia"] is None:
        raise HTTPException(status.HTTP_409_CONFLICT, {
            "mensaje": "Todavía no hay un año de clima para este predio",
            "estado_ingesta": await ingesta_predio.estado_ingesta(session, id_parcela)})
    filas = (await session.execute(text("""
        SELECT especie FROM predio_cultivos WHERE id_parcela = :p
        ORDER BY fecha_siembra DESC NULLS LAST, id DESC LIMIT :n
    """), {"p": id_parcela, "n": plan_rotacion.MAX_PREVIOS})).mappings().all()
    previos = [f["especie"] for f in reversed(filas)]          # del mas antiguo al mas reciente
    repo = multianual.RepositorioCacheado(RepositorioPostgres(session), _ALMACEN_CATALOGO)
    cmip6 = _cmip6_del_predio(parcela, escenario)
    escenario = escenario if cmip6 is not None else "observado"
    plan = await plan_rotacion.plan_rotacion(
        datos_sitio, repo, await leer_historia(session, id_parcela), parcela["lat"], previos, riego=riego,
        delta_temp=correccion, cmip6=cmip6, largo_max=largo_max, limite=limite)
    if plan["estado"] != "ok":
        raise HTTPException(status.HTTP_409_CONFLICT, {"mensaje": "Todavía no hay historia de clima suficiente "
                            "para evaluar rotaciones", "estado": plan["estado"], "vacios": plan["vacios"]})
    return {"parcela": id_parcela, "escenario": escenario, "riego": riego, "cultivos_previos": previos, **plan}


# ---------------------------------------------------------------- cultivo sembrado: fases y condiciones
_NIVELES_CON_FENOLOGIA = ("perfil_fenologico_regional", "perfil_calibrado")


@app.post("/api/parcelas/{id_parcela}/cultivos", status_code=status.HTTP_201_CREATED)
async def declarar_cultivo(id_parcela: int, datos: CultivoNuevo, tareas: BackgroundTasks,
                            session: AsyncSession = Depends(obtener_sesion),
                            usuario: dict = Depends(usuario_actual)):
    """El agricultor declara que siembra (o planea sembrar) una especie del catalogo en
    su predio. Cualquier especie del catalogo se puede declarar; el seguimiento por fase
    solo existe para las que tienen perfil fenologico (`fenologia_disponible`)."""
    await _parcela_autorizada(id_parcela, usuario, session)
    hoy = hoy_local()
    if not (hoy - timedelta(days=SIEMBRA_DIAS_ATRAS_MAX) <= datos.fecha_siembra
            <= hoy + timedelta(days=SIEMBRA_DIAS_ADELANTE_MAX)):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                             f"La fecha de siembra debe estar entre {SIEMBRA_DIAS_ATRAS_MAX} días atrás "
                             f"y {SIEMBRA_DIAS_ADELANTE_MAX} días adelante")
    repo = RepositorioPostgres(session)
    if await repo.requisitos(datos.especie, datos.variedad_local) is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "La especie no está en el catálogo")
    cantidad = (await session.execute(
        text("SELECT count(*) FROM predio_cultivos WHERE id_parcela = :p"), {"p": id_parcela})).scalar_one()
    if cantidad >= CULTIVOS_MAX_POR_PARCELA:
        raise HTTPException(status.HTTP_409_CONFLICT,
                             f"El predio ya tiene {CULTIVOS_MAX_POR_PARCELA} cultivos, el máximo permitido")

    id_cultivo = (await session.execute(text("""
        INSERT INTO predio_cultivos (id_parcela, especie, variedad_local, fecha_siembra)
        VALUES (:parcela, :especie, :variedad, :siembra) RETURNING id
    """), {"parcela": id_parcela, "especie": datos.especie, "variedad": datos.variedad_local,
           "siembra": datos.fecha_siembra})).scalar_one()
    await session.commit()

    nivel = await catalogo_especies.nivel_madurez(datos.especie, datos.variedad_local, repo)
    etapas = catalogo_especies.elegir_etapas(
        await repo.umbrales_fenologicos(datos.especie, datos.variedad_local), datos.variedad_local)
    jobs = await ingesta_predio.encolar(session, id_parcela)  # refresca el clima diario si esta vencido
    if jobs:
        tareas.add_task(ingesta_predio.ingerir_predio, id_parcela, jobs)
    return {"id": id_cultivo, "id_parcela": id_parcela, "especie": datos.especie,
            "variedad_local": datos.variedad_local, "fecha_siembra": datos.fecha_siembra.isoformat(),
            "nivel_madurez": nivel, "fenologia_disponible": nivel in _NIVELES_CON_FENOLOGIA,
            "calendario_aproximado": await catalogo_especies.calendario_aproximado(
                datos.especie, datos.variedad_local, repo),
            "etapas": [u["etapa"] for u in etapas]}


async def _awc_parcela(session: AsyncSession, id_parcela: int) -> float | None:
    """Agua aprovechable del perfil (mm). Igual que el ranking (leer_sitio): CLSoilMaps y, fuera de Chile, la estimacion
    por textura de SoilGrids. Sin esto el riego usaba un suelo de 200 mm por defecto aunque el ranking usara otro."""
    capas_suelo = {f["capa"]: f["valor"] for f in (await session.execute(text(
        "SELECT capa, valor FROM cache_consulta_grilla WHERE id_parcela = :id AND valor IS NOT NULL AND capa = ANY(:capas)"
    ), {"id": id_parcela, "capas": ["clsoilmaps_awc_total_mm", "soilgrids_arcilla_pct", "soilgrids_arena_pct",
                                    "soilgrids_carbono_organico_g_kg"]})).mappings().all()}
    awc = capas_suelo.get("clsoilmaps_awc_total_mm")
    if awc is None:
        awc = estimar_agua_disponible_mm(capas_suelo.get("soilgrids_arcilla_pct"), capas_suelo.get("soilgrids_arena_pct"),
                                         capas_suelo.get("soilgrids_carbono_organico_g_kg"))
    return awc


@app.get("/api/parcelas/{id_parcela}/cultivos")
async def listar_cultivos(id_parcela: int, session: AsyncSession = Depends(obtener_sesion),
                           usuario: dict = Depends(usuario_actual)):
    await _parcela_autorizada(id_parcela, usuario, session)
    filas = (await session.execute(text("""
        SELECT id, especie, variedad_local, fecha_siembra FROM predio_cultivos
        WHERE id_parcela = :p ORDER BY fecha_siembra DESC NULLS LAST, id DESC
    """), {"p": id_parcela})).mappings().all()
    return {"cultivos": [dict(f) for f in filas]}


@app.get("/api/cultivos/{id_cultivo}/fenologia")
async def fenologia_cultivo(id_cultivo: int, tareas: BackgroundTasks,
                             session: AsyncSession = Depends(obtener_sesion),
                             usuario: dict = Depends(usuario_actual)):
    """Flujo 4 (parte): fechas de cada etapa, fase actual y condiciones y eventos de dano
    por fase, con cada cosa marcada como observada, de pronostico o estimada -- ver
    catalogo_especies.seguimiento_cultivo() y repositorio_clima.leer_clima_diario().
    Si el clima diario del predio esta vencido lo deja refrescandose en segundo plano y
    responde con lo que hay; `estado_ingesta` dice si conviene volver a consultar."""
    cultivo = (await session.execute(text(
        "SELECT id, id_parcela, especie, variedad_local, fecha_siembra FROM predio_cultivos WHERE id = :id"
    ), {"id": id_cultivo})).mappings().first()
    try:
        if cultivo is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND)
        parcela = await _parcela_autorizada(cultivo["id_parcela"], usuario, session)
    except HTTPException:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cultivo no existe")
    if cultivo["fecha_siembra"] is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "El cultivo no tiene fecha de siembra")
    id_parcela = cultivo["id_parcela"]

    jobs = await ingesta_predio.encolar(session, id_parcela)
    if jobs:
        tareas.add_task(ingesta_predio.ingerir_predio, id_parcela, jobs)
    estado = await ingesta_predio.estado_ingesta(session, id_parcela)

    clima = await leer_clima_diario(session, id_parcela,
                                     cultivo["fecha_siembra"] - timedelta(days=DIAS_PREVIOS_BALANCE))
    awc = await _awc_parcela(session, id_parcela)
    manejo = (await session.execute(text(
        "SELECT tipo_labor, fecha FROM manejo_predio WHERE id_cultivo = :id"), {"id": id_cultivo})).mappings().all()
    # Lo que el agricultor reporto haber visto (brote, flor): reancla el calendario a la fecha real.
    reportes = (await session.execute(text(
        "SELECT fase_fenologica AS fase, fecha_observada AS fecha FROM fenologia_observada "
        "WHERE id_cultivo = :id AND fase_fenologica = ANY(:fases)"),
        {"id": id_cultivo, "fases": list(catalogo_especies.FASES_QUE_REANCLAN)})).mappings().all()

    sin_clima = {"mensaje": "Todavía no hay clima diario del predio desde la fecha de siembra",
                 "estado_ingesta": estado}
    if clima is None:
        raise HTTPException(status.HTTP_409_CONFLICT, sin_clima)
    try:
        resultado = await catalogo_especies.seguimiento_cultivo(
            cultivo["especie"], cultivo["variedad_local"], RepositorioPostgres(session), clima,
            cultivo["fecha_siembra"], parcela["lat"], awc, hoy_local(), manejo=tuple(dict(m) for m in manejo),
            reportes=tuple(dict(r) for r in reportes),
            et0_factores=await leer_factores_et0(session, id_parcela),
            prof_suelo_m=PROFUNDIDAD_SUELO_M.get(parcela["suelo"]["profundidad"]))
    except (catalogo_especies.EspecieSinPerfil, catalogo_especies.EspecieSinPerfilFenologico):
        raise HTTPException(status.HTTP_409_CONFLICT,
                             "Esta especie todavía no tiene seguimiento por etapa: solo se evalúa si el sitio le sirve")
    except ValueError:
        raise HTTPException(status.HTTP_409_CONFLICT, sin_clima)
    # Humedad del suelo de NASA (POWER), como contexto junto a la recomendacion de riego: es de una celda de ~50 km y
    # no entra al balance de agua del predio, asi que viaja aparte de los calculos.
    humedad_nasa = await leer_humedad_suelo_nasa(session, id_parcela)
    if humedad_nasa and "agua_pct" in resultado["riego"]:
        resultado["riego"]["humedad_suelo_nasa"] = humedad_nasa
    # Lo que llovio estos dias en el predio: es parte del mismo balance, dicho en dias y milimetros.
    if "agua_pct" in resultado["riego"]:
        resultado["riego"]["lluvia_reciente"] = lluvia_reciente(clima["lluvia"], hoy_local())
    # Eventos que no salen del clima: focos de calor cerca del predio desde la siembra,
    # cada uno con la fase en que estaba el cultivo. Son alerta, no perdida calculada:
    # no hay una regla de dano por incendio con respaldo.
    incendios = await leer_incendios(session, id_parcela, cultivo["fecha_siembra"])
    externos = [{"tipo": "incendio_cercano", **dia,
                 "fase": next((f["fase"] for f in resultado["fases"]
                               if f["inicio"] <= dia["fecha"] <= (f["fin"] or "9999")), None)}
                for dia in incendios["dias_con_focos"]]
    # Contraste con el satelite, solo donde el cielo deja ver el predio con frecuencia.
    optica = await leer_disponibilidad_optica(session, id_parcela)
    if not optica["viable"]:
        curva = {"disponible": False, "ventanas_con_pasada_pct": optica.get("ventanas_con_pasada_pct"),
                 "motivo": "sin_medir" if optica["viable"] is None else "zona_con_pocas_pasadas_despejadas"}
    elif estado["sentinel2_ndvi"]["estado"] == "sin_configurar" and estado["hls_ndvi"]["estado"] == "sin_configurar":
        curva = {"disponible": False, "motivo": "faltan_credenciales_del_satelite"}
    else:
        siembra = cultivo["fecha_siembra"]
        observaciones = await leer_ndvi(session, id_parcela, siembra - timedelta(days=40))
        primera = resultado["etapas"][0]
        curva = {"disponible": True, "primera_etapa": primera["etapa"], "fecha_simulada": primera["fecha"],
                 **catalogo_especies.curva_optica(
                     observaciones, siembra, date.fromisoformat(primera["fecha"]) if primera["fecha"] else None),
                 "ultimas_observaciones": [{"fecha": o["fecha"].isoformat(), "ndvi": round(o["ndvi"], 3),
                                            "visible": round(o["visible"], 2), "fuente": o["fuente"]}
                                           for o in observaciones[-8:]]}
    return {"id_cultivo": id_cultivo, "id_parcela": id_parcela, "especie": cultivo["especie"],
            "variedad_local": cultivo["variedad_local"], **resultado, "curva_satelital": curva,
            "eventos_externos": externos, "incendios_revisados": incendios["revisado"],
            "correccion_sesgo": clima.attrs.get("correccion_sesgo"), "estado_ingesta": estado}


async def _cultivo_autorizado(id_cultivo: int, usuario: dict, session: AsyncSession) -> dict:
    """El cultivo, solo si su predio es del usuario (o el usuario es admin). Uno ajeno responde 404
    igual que uno inexistente."""
    cultivo = (await session.execute(text(
        "SELECT id, id_parcela, fecha_siembra FROM predio_cultivos WHERE id = :id"), {"id": id_cultivo})).mappings().first()
    try:
        if cultivo is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND)
        await _parcela_autorizada(cultivo["id_parcela"], usuario, session)
    except HTTPException:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cultivo no existe")
    return dict(cultivo)


@app.post("/api/cultivos/{id_cultivo}/riegos", status_code=status.HTTP_201_CREATED)
async def declarar_riego(id_cultivo: int, datos: RiegoDeclarado, respuesta: Response,
                          session: AsyncSession = Depends(obtener_sesion),
                          usuario: dict = Depends(usuario_actual)):
    """El agricultor avisa que rego un dia. Se toma como un riego completo (deja la zona de raices
    llena): no se le pregunta la lamina. Desde ese dia el balance de agua de /fenologia parte de
    ahi. Declarar de nuevo el mismo dia responde 200 y no duplica."""
    _frenar(_RIEGOS_POR_USUARIO, f"usuario:{usuario['id']}")
    cultivo = await _cultivo_autorizado(id_cultivo, usuario, session)
    if cultivo["fecha_siembra"] is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "El cultivo no tiene fecha de siembra")
    hoy = hoy_local()
    desde = max(cultivo["fecha_siembra"], hoy - timedelta(days=RIEGO_DIAS_ATRAS_MAX))
    if not desde <= datos.fecha <= hoy:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                             f"La fecha del riego debe estar entre el {desde.isoformat()} y hoy")
    parametros = {"c": id_cultivo, "f": datos.fecha}
    if (await session.execute(text(
            "SELECT 1 FROM manejo_predio WHERE id_cultivo = :c AND tipo_labor = 'riego' AND fecha = :f"), parametros)).first():
        respuesta.status_code = status.HTTP_200_OK
        return {"registrado": False}
    cantidad = (await session.execute(text(
        "SELECT count(*) FROM manejo_predio WHERE id_cultivo = :c AND tipo_labor = 'riego'"), {"c": id_cultivo})).scalar_one()
    if cantidad >= RIEGOS_MAX_POR_CULTIVO:
        raise HTTPException(status.HTTP_409_CONFLICT, f"Este cultivo ya tiene {RIEGOS_MAX_POR_CULTIVO} riegos registrados")
    await session.execute(text(
        "INSERT INTO manejo_predio (id_cultivo, tipo_labor, fecha) VALUES (:c, 'riego', :f)"), parametros)
    await session.commit()
    return {"registrado": True}


@app.post("/api/cultivos/{id_cultivo}/riegos/anular")
async def anular_riego(id_cultivo: int, datos: RiegoDeclarado, session: AsyncSession = Depends(obtener_sesion),
                        usuario: dict = Depends(usuario_actual)):
    """Borra el riego declarado ese dia (por si se marco sin querer). No falla si no habia ninguno."""
    _frenar(_RIEGOS_POR_USUARIO, f"usuario:{usuario['id']}")
    await _cultivo_autorizado(id_cultivo, usuario, session)
    borrados = (await session.execute(text(
        "DELETE FROM manejo_predio WHERE id_cultivo = :c AND tipo_labor = 'riego' AND fecha = :f RETURNING id"),
        {"c": id_cultivo, "f": datos.fecha})).all()
    await session.commit()
    return {"anulado": bool(borrados)}


@app.get("/api/cultivos/{id_cultivo}/labores")
async def listar_labores(id_cultivo: int, session: AsyncSession = Depends(obtener_sesion),
                          usuario: dict = Depends(usuario_actual)):
    """El registro del cultivo: lo que se declaro (especie, variedad, siembra) y las labores anotadas, de la mas
    reciente a la mas antigua. Incluye los riegos de la tarjeta de riego: es la misma tabla."""
    await _cultivo_autorizado(id_cultivo, usuario, session)
    cultivo = (await session.execute(text(
        "SELECT id, id_parcela, especie, variedad_local, fecha_siembra FROM predio_cultivos WHERE id = :id"),
        {"id": id_cultivo})).mappings().first()
    filas = (await session.execute(text(
        "SELECT tipo_labor AS tipo, fecha FROM manejo_predio WHERE id_cultivo = :id AND tipo_labor = ANY(:tipos) "
        "ORDER BY fecha DESC, id DESC"), {"id": id_cultivo, "tipos": list(LABORES_ANOTABLES)})).mappings().all()
    return {"cultivo": {**dict(cultivo), "fecha_siembra": cultivo["fecha_siembra"].isoformat() if cultivo["fecha_siembra"] else None},
            "labores": [{"tipo": f["tipo"], "fecha": f["fecha"].isoformat()} for f in filas]}


@app.post("/api/cultivos/{id_cultivo}/labores", status_code=status.HTTP_201_CREATED)
async def declarar_labor(id_cultivo: int, datos: LaborDeclarada, respuesta: Response,
                          session: AsyncSession = Depends(obtener_sesion),
                          usuario: dict = Depends(usuario_actual)):
    """Anota una labor (riego, fertilizacion, pesticida o fungicida) hecha un dia: entre la siembra (o los ultimos
    RIEGO_DIAS_ATRAS_MAX dias) y hoy. Anotar la misma labor el mismo dia responde 200 y no duplica."""
    _frenar(_RIEGOS_POR_USUARIO, f"usuario:{usuario['id']}")
    cultivo = await _cultivo_autorizado(id_cultivo, usuario, session)
    if cultivo["fecha_siembra"] is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "El cultivo no tiene fecha de siembra")
    hoy = hoy_local()
    desde = max(cultivo["fecha_siembra"], hoy - timedelta(days=RIEGO_DIAS_ATRAS_MAX))
    if not desde <= datos.fecha <= hoy:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                             f"La fecha de la labor debe estar entre el {desde.isoformat()} y hoy")
    parametros = {"c": id_cultivo, "t": datos.tipo, "f": datos.fecha}
    if (await session.execute(text(
            "SELECT 1 FROM manejo_predio WHERE id_cultivo = :c AND tipo_labor = :t AND fecha = :f"), parametros)).first():
        respuesta.status_code = status.HTTP_200_OK
        return {"registrado": False}
    cantidad = (await session.execute(text(
        "SELECT count(*) FROM manejo_predio WHERE id_cultivo = :c"), {"c": id_cultivo})).scalar_one()
    if cantidad >= LABORES_MAX_POR_CULTIVO:
        raise HTTPException(status.HTTP_409_CONFLICT, f"Este cultivo ya tiene {LABORES_MAX_POR_CULTIVO} labores anotadas")
    await session.execute(text(
        "INSERT INTO manejo_predio (id_cultivo, tipo_labor, fecha) VALUES (:c, :t, :f)"), parametros)
    await session.commit()
    return {"registrado": True}


@app.post("/api/cultivos/{id_cultivo}/labores/anular")
async def anular_labor(id_cultivo: int, datos: LaborDeclarada, session: AsyncSession = Depends(obtener_sesion),
                        usuario: dict = Depends(usuario_actual)):
    """Borra la labor anotada ese dia (por si se marco sin querer). No falla si no habia ninguna."""
    _frenar(_RIEGOS_POR_USUARIO, f"usuario:{usuario['id']}")
    await _cultivo_autorizado(id_cultivo, usuario, session)
    borrados = (await session.execute(text(
        "DELETE FROM manejo_predio WHERE id_cultivo = :c AND tipo_labor = :t AND fecha = :f RETURNING id"),
        {"c": id_cultivo, "t": datos.tipo, "f": datos.fecha})).all()
    await session.commit()
    return {"anulado": bool(borrados)}


@app.get("/api/cultivos/{id_cultivo}/reportes")
async def listar_reportes(id_cultivo: int, session: AsyncSession = Depends(obtener_sesion),
                           usuario: dict = Depends(usuario_actual)):
    """Los reportes de campo del cultivo, del mas reciente al mas antiguo (hasta 50)."""
    await _cultivo_autorizado(id_cultivo, usuario, session)
    filas = (await session.execute(text(
        "SELECT fase_fenologica AS fase, fecha_observada AS fecha FROM fenologia_observada "
        "WHERE id_cultivo = :id AND fase_fenologica = ANY(:fases) ORDER BY fecha_observada DESC, id DESC LIMIT 50"),
        {"id": id_cultivo, "fases": list(FASES_REPORTE)})).mappings().all()
    return {"reportes": [{"fase": f["fase"], "fecha": f["fecha"].isoformat()} for f in filas]}


@app.post("/api/cultivos/{id_cultivo}/reportes", status_code=status.HTTP_201_CREATED)
async def declarar_reporte(id_cultivo: int, datos: ReporteDeCampo, respuesta: Response,
                            session: AsyncSession = Depends(obtener_sesion),
                            usuario: dict = Depends(usuario_actual)):
    """Guarda un reporte de campo (la etapa en que el agricultor ve su cultivo) con la fecha en que lo vio: de la
    siembra a hoy. El mismo reporte (misma etapa, mismo dia) responde 200 y no se duplica: el telefono puede
    reenviar lo que dejo en cola sin saber si ya llego."""
    _frenar(_REPORTES_POR_USUARIO, f"usuario:{usuario['id']}")
    cultivo = await _cultivo_autorizado(id_cultivo, usuario, session)
    hoy = hoy_local()
    # Un dia de margen: el telefono puede estar en otra zona horaria que el servidor.
    if cultivo["fecha_siembra"] is None or not cultivo["fecha_siembra"] <= datos.fecha <= hoy + timedelta(days=1):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "La fecha del reporte debe estar entre la siembra y hoy")
    parametros = {"c": id_cultivo, "f": datos.fase, "d": datos.fecha}
    if (await session.execute(text(
            "SELECT 1 FROM fenologia_observada WHERE id_cultivo = :c AND fase_fenologica = :f AND fecha_observada = :d"),
            parametros)).first():
        respuesta.status_code = status.HTTP_200_OK
        return {"registrado": False}
    cantidad = (await session.execute(text(
        "SELECT count(*) FROM fenologia_observada WHERE id_cultivo = :c"), {"c": id_cultivo})).scalar_one()
    if cantidad >= REPORTES_MAX_POR_CULTIVO:
        raise HTTPException(status.HTTP_409_CONFLICT, f"Este cultivo ya tiene {REPORTES_MAX_POR_CULTIVO} reportes")
    capturado = datos.capturado.replace(tzinfo=None) if datos.capturado else None
    await session.execute(text(
        "INSERT INTO fenologia_observada (id_cultivo, fase_fenologica, fecha_observada, fecha_reporte_cliente) "
        "VALUES (:c, :f, :d, :t)"), {**parametros, "t": capturado})
    await session.commit()
    return {"registrado": True}


@app.get("/api/especies/nombres")
async def nombres_especies(response: Response, session: AsyncSession = Depends(obtener_sesion)):
    """Nombre en espanol e ingles de cada especie y de las variedades conocidas. Es el
    catalogo publico, sin datos de nadie: no pide sesion para que la interfaz lo cargue al abrir."""
    response.headers["Cache-Control"] = "public, max-age=3600"
    return await RepositorioPostgres(session).nombres_especies()


@app.get("/api/especies/buscar")
async def buscar_especies(q: str = Query(..., min_length=2, max_length=60), limite: int = Query(12, ge=1, le=30),
                           session: AsyncSession = Depends(obtener_sesion), usuario: dict = Depends(usuario_actual)):
    """Busca una especie por su nombre (espanol, ingles, comun o cientifico) para agregarla como cultivo. Devuelve solo
    lo que se puede sembrar y marca cuales tienen calendario por etapa (`seguimiento`): las demas se registran
    pero no se les calcula calendario. Cualquiera de las devueltas se puede declarar con POST /parcelas/{id}/cultivos."""
    repo = multianual.RepositorioCacheado(RepositorioPostgres(session), _ALMACEN_CATALOGO)
    fuentes = {r["especie"]: r.get("fuente") for r in await repo.requisitos_genericos()}
    return {"especies": catalogo_especies.buscar_especies(
        await repo.identidades(), fuentes, set(await repo.especies_con_fenologia()), q, limite)}


@app.get("/api/especies/con_seguimiento")
async def especies_con_seguimiento(session: AsyncSession = Depends(obtener_sesion),
                                    usuario: dict = Depends(usuario_actual)):
    """Las especies del catalogo que tienen seguimiento por fase, con sus etapas y la
    fecha de siembra de referencia: lo que una pantalla necesita para ofrecer 'que
    sembraste' sin llevar la lista escrita en el codigo."""
    repo = RepositorioPostgres(session)
    especies = []
    for especie in sorted(await repo.especies_con_fenologia()):
        etapas = catalogo_especies.elegir_etapas(await repo.umbrales_fenologicos(especie, None), None)
        rasgos = await repo.rasgos_rotacion(especie) or {}
        especies.append({"especie": especie, "etapas": [u["etapa"] for u in etapas],
                         "nivel_madurez": await catalogo_especies.nivel_madurez(especie, None, repo),
                         "calendario_aproximado": await catalogo_especies.calendario_aproximado(especie, None, repo),
                         "siembra_mes": rasgos.get("siembra_mes"), "siembra_dia": rasgos.get("siembra_dia")})
    return {"especies": especies}


# ---------------------------------------------------------------- indicadores locales
# Conocimiento de la comunidad (aves, floracion de especies) y lo que anuncia, por zona.
# Informativo y sin validar: no toca la proyeccion del cultivo. Ver services/indicadores_locales.py.

@app.get("/api/parcelas/{id_parcela}/indicadores")
async def indicadores_parcela(id_parcela: int, session: AsyncSession = Depends(obtener_sesion),
                               usuario: dict = Depends(usuario_actual)):
    """Los indicadores activos de la zona del predio y su condicion: cuantos agricultores
    distintos los reportaron dentro de su vigencia y si ya salen 'confirmados'. `resumen`
    junta lo que anuncian hoy las senales confirmadas."""
    await _parcela_autorizada(id_parcela, usuario, session)
    indicadores = await indicadores_locales.senales_del_predio(session, id_parcela, usuario["id"], hoy_local())
    return {"indicadores": indicadores, "resumen": indicadores_locales.resumen_por_significado(indicadores),
            "validado": False}


@app.post("/api/indicadores/{id_indicador}/observaciones", status_code=status.HTTP_201_CREATED)
async def reportar_indicador(id_indicador: int, datos: ObservacionNueva, respuesta: Response,
                              session: AsyncSession = Depends(obtener_sesion),
                              usuario: dict = Depends(usuario_actual)):
    """El agricultor reporta que vio el evento de un indicador de su zona. Solo puede
    hacerlo si tiene un predio dentro de ella. Repetir el mismo reporte (mismo dia) responde
    200 y no cuenta otra vez: el telefono sin senal puede reintentar."""
    _frenar(_OBSERVACIONES_POR_USUARIO, f"usuario:{usuario['id']}")
    hoy = hoy_local()
    if not hoy - timedelta(days=indicadores_locales.OBSERVACION_DIAS_ATRAS_MAX) <= datos.fecha_observada <= hoy:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                             f"La fecha debe estar entre {indicadores_locales.OBSERVACION_DIAS_ATRAS_MAX} días atrás y hoy")
    indicador = await indicadores_locales.indicador_para_reportar(session, id_indicador, usuario["id"])
    if indicador is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Indicador no existe")
    if not indicadores_locales.mes_en_ventana(datos.fecha_observada, indicador["mes_desde"], indicador["mes_hasta"]):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                             f"Ese día queda fuera de los meses en que cuenta este indicador "
                             f"({indicador['mes_desde']} a {indicador['mes_hasta']})")
    nueva = await indicadores_locales.registrar_observacion(session, id_indicador, usuario["id"], datos.fecha_observada)
    if not nueva:
        respuesta.status_code = status.HTTP_200_OK
    return {"registrada": nueva}


@app.post("/api/admin/zonas-indicadores", status_code=status.HTTP_201_CREATED)
async def admin_crear_zona(datos: ZonaNueva, session: AsyncSession = Depends(obtener_sesion),
                            _admin: dict = Depends(requerir_admin)):
    """Una zona es un poligono (GeoJSON, WGS84): por ejemplo una comuna o un sector. Los
    indicadores se definen para una zona y los ven los predios cuyo centro cae dentro."""
    geojson = _validar_perimetro(datos.perimetro)
    try:
        id_zona = await indicadores_locales.crear_zona(session, datos.nombre, geojson)
    except indicadores_locales.ZonaInvalida as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(error))
    if id_zona is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Ya hay una zona con ese nombre")
    return {"id": id_zona, "nombre": datos.nombre}


@app.get("/api/admin/zonas-indicadores")
async def admin_listar_zonas(session: AsyncSession = Depends(obtener_sesion),
                              _admin: dict = Depends(requerir_admin)):
    return {"zonas": await indicadores_locales.listar_zonas(session)}


@app.post("/api/admin/indicadores-locales", status_code=status.HTTP_201_CREATED)
async def admin_crear_indicador(datos: IndicadorNuevo, session: AsyncSession = Depends(obtener_sesion),
                                 _admin: dict = Depends(requerir_admin)):
    if not await indicadores_locales.zona_existe(session, datos.id_zona):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Zona no existe")
    return {"id": await indicadores_locales.crear_indicador(session, datos.model_dump())}


@app.get("/api/admin/indicadores-locales")
async def admin_listar_indicadores(id_zona: int | None = Query(None), session: AsyncSession = Depends(obtener_sesion),
                                    _admin: dict = Depends(requerir_admin)):
    return {"indicadores": await indicadores_locales.listar_indicadores(session, hoy_local(), id_zona)}


@app.post("/api/admin/indicadores-locales/{id_indicador}/estado")
async def admin_estado_indicador(id_indicador: int, datos: EstadoIndicador,
                                  session: AsyncSession = Depends(obtener_sesion),
                                  _admin: dict = Depends(requerir_admin)):
    if not await indicadores_locales.cambiar_estado(session, id_indicador, datos.activo):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Indicador no existe")
    return {"id": id_indicador, "activo": datos.activo}


_FUENTES_CLIMA_DIARIO = ("power", "pronostico")


@app.get("/api/parcelas/{id_parcela}/clima")
async def clima_parcela(id_parcela: int, tareas: BackgroundTasks,
                         dias_atras: int = Query(30, ge=1, le=DIAS_CLIMA_ATRAS_MAX),
                         session: AsyncSession = Depends(obtener_sesion),
                         usuario: dict = Depends(usuario_actual)):
    """El clima diario del predio alrededor de hoy: los ultimos `dias_atras` dias y el
    pronostico, cada dia con su fuente y su horizonte ('observado' o 'pronostico') -- ver
    repositorio_clima.leer_clima_diario(). Lo estimado con el ano anterior no se entrega:
    aca se muestra tiempo, no una referencia para completar un ciclo. Si las fuentes
    diarias estan vencidas las deja refrescandose y responde con lo que hay."""
    await _parcela_autorizada(id_parcela, usuario, session)
    jobs = await ingesta_predio.encolar(session, id_parcela, _FUENTES_CLIMA_DIARIO)
    if jobs:
        tareas.add_task(ingesta_predio.ingerir_predio, id_parcela, jobs)
    completo = await ingesta_predio.estado_ingesta(session, id_parcela)
    estado = {f: completo[f] for f in ("cr2met", *_FUENTES_CLIMA_DIARIO)}
    hoy = hoy_local()
    serie = await leer_clima_diario(session, id_parcela, hoy - timedelta(days=dias_atras), hoy)
    if serie is not None:
        serie = serie[serie["horizonte"] != "estimado"]
    if serie is None or serie.empty:
        raise HTTPException(status.HTTP_409_CONFLICT, {
            "mensaje": "Todavía no hay clima diario para este predio", "estado_ingesta": estado})
    numero = lambda v: None if v is None or v != v else round(float(v), 1)
    # Como estuvo o va a estar el cielo: el codigo de tiempo (WMO) que trae el pronostico (MET Norway) para el dia.
    codigos = {f["fecha"]: int(f["valor"]) for f in (await session.execute(text(
        "SELECT periodo_inicio AS fecha, valor FROM cache_consulta_grilla WHERE id_parcela = :id "
        "AND capa = 'pronostico_codigo_tiempo' AND valor IS NOT NULL AND periodo_inicio >= :desde"),
        {"id": id_parcela, "desde": hoy - timedelta(days=dias_atras)})).mappings().all()}
    return {"id_parcela": id_parcela, "hoy": hoy.isoformat(),
            "dias": [{"fecha": fecha.date().isoformat(), "tmin": numero(d["tmin"]), "tmax": numero(d["tmax"]),
                      "lluvia_mm": numero(d["lluvia"]), "humedad_relativa": numero(d["rh"]),
                      "codigo_tiempo": codigos.get(fecha.date()),
                      "fuente": d["fuente"], "horizonte": d["horizonte"]}
                     for fecha, d in serie.iterrows()],
            "correccion_sesgo": serie.attrs.get("correccion_sesgo"), "estado_ingesta": estado}


@app.get("/api/parcelas/{id_parcela}/alertas_clima")
async def alertas_clima_parcela(id_parcela: int, session: AsyncSession = Depends(obtener_sesion),
                                 usuario: dict = Depends(usuario_actual)):
    """Los cambios fuertes de clima que vienen para el predio (helada, calor, lluvia fuerte, saltos bruscos de la
    maxima), de hoy al final del pronostico. No depende del cultivo y no dispara descargas: lee lo que ya hay. Sin
    clima diario responde `alertas: []` con `hay_datos: false`, para no decir "sin alertas" cuando no se miro. Calor,
    lluvia fuerte y salto brusco usan los umbrales de la historia del predio (`umbrales`); sin ella, los por defecto."""
    await _parcela_autorizada(id_parcela, usuario, session)
    hoy = hoy_local()
    serie = await leer_clima_diario(session, id_parcela, hoy - timedelta(days=1))
    if serie is not None:
        serie = serie[serie["horizonte"] != "estimado"]
    if serie is None or serie.empty:
        return {"id_parcela": id_parcela, "hoy": hoy.isoformat(), "hay_datos": False, "alertas": []}
    umbrales = alertas_clima.umbrales_locales(await leer_historia(session, id_parcela))
    return {"id_parcela": id_parcela, "hoy": hoy.isoformat(), "hay_datos": True,
            "hasta": serie.index.max().date().isoformat(), "umbrales": umbrales,
            "alertas": alertas_clima.cambios_fuertes(serie, hoy.isoformat(), umbrales)}


# ---------------------------------------------------------------- ganado: lotes y lo que el clima les pide hoy

_ESPERA_REFRESCO_S = 10
_TAREAS_REFRESCO: set[asyncio.Task] = set()      # la referencia evita que el recolector cierre un refresco a medias


async def _horas_desde_actualizacion(session: AsyncSession, id_parcela: int, hoy: date) -> float | None:
    """Horas desde que se descargo el clima con pronostico que usan las alertas: la capa del pronostico menos reciente
    de las que se leen (cada descarga reescribe `fecha_consulta`). None si no hay ninguna: no se puede dar fe de su edad."""
    fila = (await session.execute(text(
        "SELECT EXTRACT(EPOCH FROM (now() - min(ultima))) / 3600.0 AS horas FROM ("
        " SELECT max(fecha_consulta) AS ultima FROM cache_consulta_grilla WHERE id_parcela = :id AND capa = ANY(:capas) "
        " AND valor IS NOT NULL AND periodo_inicio >= :desde GROUP BY capa) t"),
        {"id": id_parcela, "capas": list(_CAPAS_FRESCURA), "desde": hoy - timedelta(days=1)})).mappings().first()
    return None if not fila or fila["horas"] is None else float(fila["horas"])


def _clima_vencido(horas: float | None, frescura: dict) -> bool:
    return horas is None or horas > frescura.get("vencido_horas", 24)


def _clima_sin_evaluar(horas: float | None, frescura: dict) -> bool:
    return horas is None or horas > frescura.get("sin_evaluar_horas", 48)


async def _reglas_ganado(session: AsyncSession) -> dict:
    """regla_ganado entera como {clave: {valor, confianza, fuente}}: son pocas filas y las lee cada consulta."""
    filas = (await session.execute(text("SELECT clave, valor, confianza, fuente FROM regla_ganado"))).mappings().all()
    return {f["clave"]: {"valor": json.loads(f["valor"]) if isinstance(f["valor"], str) else f["valor"],
                         "confianza": f["confianza"], "fuente": f["fuente"]} for f in filas}


def _validar_lote(datos: LoteNuevo, reglas: dict, hoy: date) -> None:
    """Lo que Pydantic no sabe: el rango de peso plausible de la especie (de regla_ganado) y que la esquila sea pasada."""
    rango = ((reglas.get("plausibilidad_lote") or {}).get("valor") or {}).get(datos.especie, {}).get("peso_kg")
    if rango and not rango[0] <= datos.peso_prom_kg <= rango[1]:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                             f"El peso promedio de un {datos.especie} debe estar entre {rango[0]} y {rango[1]} kg")
    if datos.fecha_esquila is not None and not hoy - timedelta(days=ESQUILA_DIAS_ATRAS_MAX) <= datos.fecha_esquila <= hoy:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                             f"La fecha de esquila debe ser de los últimos {ESQUILA_DIAS_ATRAS_MAX} días y no futura")


def _lote_salida(fila) -> dict:
    return {"id": fila["id"], "nombre": fila["nombre"], "especie": fila["especie"], "categoria": fila["categoria"],
            "n_animales": fila["n_animales"], "peso_prom_kg": float(fila["peso_prom_kg"]),
            "fecha_esquila": fila["fecha_esquila"].isoformat() if fila["fecha_esquila"] else None,
            "alimentacion": fila["alimentacion"]}


_COLUMNAS_LOTE = "id, nombre, especie, categoria, n_animales, peso_prom_kg, fecha_esquila, alimentacion"


async def _lote_autorizado(id_lote: int, usuario: dict, session: AsyncSession) -> tuple[dict, dict]:
    """(lote, predio) solo si el predio del lote es del usuario. Uno ajeno responde 404 como uno inexistente."""
    fila = (await session.execute(text(f"SELECT {_COLUMNAS_LOTE}, id_parcela FROM lote_ganado WHERE id = :id"),
                                   {"id": id_lote})).mappings().first()
    if not fila:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Lote no existe")
    try:
        return fila, await _parcela_autorizada(fila["id_parcela"], usuario, session)
    except HTTPException:
        # Mismo mensaje que un lote que no existe: los ids son seguidos y la diferencia diria cuales hay.
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Lote no existe") from None


@app.post("/api/parcelas/{id_parcela}/lotes", status_code=status.HTTP_201_CREATED)
async def crear_lote(id_parcela: int, datos: LoteNuevo, session: AsyncSession = Depends(obtener_sesion),
                      usuario: dict = Depends(usuario_actual)):
    """El agricultor declara un lote de animales del predio. El tope por predio se cuenta con un candado, para que
    dos peticiones a la vez no lo pasen."""
    parcela = await _parcela_autorizada(id_parcela, usuario, session)
    _validar_lote(datos, await _reglas_ganado(session), hoy_local(parcela["lon"]))
    await session.execute(text("SELECT pg_advisory_xact_lock(:espacio, :id)"),
                           {"espacio": _CANDADO_LOTES, "id": id_parcela})
    cantidad = (await session.execute(text("SELECT count(*) FROM lote_ganado WHERE id_parcela = :p"),
                                       {"p": id_parcela})).scalar_one()
    if cantidad >= LOTES_MAX_POR_PARCELA:
        raise HTTPException(status.HTTP_409_CONFLICT,
                             f"El predio ya tiene {LOTES_MAX_POR_PARCELA} lotes, el máximo permitido")
    fila = (await session.execute(text(f"""
        INSERT INTO lote_ganado (id_parcela, nombre, especie, categoria, n_animales, peso_prom_kg, fecha_esquila,
                                 alimentacion)
        VALUES (:p, :nombre, :especie, :categoria, :n, :peso, :esquila, :alimentacion) RETURNING {_COLUMNAS_LOTE}
    """), {"p": id_parcela, "nombre": datos.nombre, "especie": datos.especie, "categoria": datos.categoria,
           "n": datos.n_animales, "peso": datos.peso_prom_kg, "esquila": datos.fecha_esquila,
           "alimentacion": datos.alimentacion})).mappings().one()
    await session.commit()
    return _lote_salida(fila)


@app.get("/api/parcelas/{id_parcela}/lotes")
async def listar_lotes(id_parcela: int, session: AsyncSession = Depends(obtener_sesion),
                        usuario: dict = Depends(usuario_actual)):
    await _parcela_autorizada(id_parcela, usuario, session)
    filas = (await session.execute(text(f"SELECT {_COLUMNAS_LOTE} FROM lote_ganado WHERE id_parcela = :p ORDER BY id"),
                                    {"p": id_parcela})).mappings().all()
    return {"lotes": [_lote_salida(f) for f in filas]}


@app.put("/api/lotes/{id_lote}")
async def editar_lote(id_lote: int, datos: LoteNuevo, session: AsyncSession = Depends(obtener_sesion),
                       usuario: dict = Depends(usuario_actual)):
    _, parcela = await _lote_autorizado(id_lote, usuario, session)
    _validar_lote(datos, await _reglas_ganado(session), hoy_local(parcela["lon"]))
    fila = (await session.execute(text(f"""
        UPDATE lote_ganado SET nombre = :nombre, especie = :especie, categoria = :categoria, n_animales = :n,
               peso_prom_kg = :peso, fecha_esquila = :esquila, alimentacion = :alimentacion
        WHERE id = :id AND id_parcela = :p RETURNING {_COLUMNAS_LOTE}
    """), {"id": id_lote, "p": parcela["id"], "nombre": datos.nombre, "especie": datos.especie,
           "categoria": datos.categoria, "n": datos.n_animales, "peso": datos.peso_prom_kg,
           "esquila": datos.fecha_esquila, "alimentacion": datos.alimentacion})).mappings().one()
    await session.commit()
    return _lote_salida(fila)


@app.post("/api/lotes/{id_lote}/quitar")
async def quitar_lote(id_lote: int, session: AsyncSession = Depends(obtener_sesion),
                       usuario: dict = Depends(usuario_actual)):
    _, parcela = await _lote_autorizado(id_lote, usuario, session)
    # El potrero en que estaba empieza a descansar hoy.
    await _candado_potreros(session, parcela["id"])
    await session.execute(text("UPDATE potrero SET id_lote = NULL WHERE id_lote = :id"), {"id": id_lote})
    await _guardar_traslados(session, parcela["id"], hoy_local(parcela.get("lon")))
    await session.execute(text("DELETE FROM lote_ganado WHERE id = :id AND id_parcela = :p"),
                           {"id": id_lote, "p": parcela["id"]})
    await session.commit()
    return {"id": id_lote, "quitado": True}


@app.get("/api/parcelas/{id_parcela}/historial")
async def historial_parcela(id_parcela: int, session: AsyncSession = Depends(obtener_sesion),
                             usuario: dict = Depends(usuario_actual)):
    """Siembras, labores, etapas anotadas y avisos de la vigilancia en una sola lista, de lo mas reciente a lo mas antiguo."""
    await _parcela_autorizada(id_parcela, usuario, session)
    return {"sucesos": await historial.listar(session, id_parcela, hoy_local(), LABORES_ANOTABLES, FASES_REPORTE)}


# ---------------------------------------------------------------- potreros: las partes del predio y lo que hay en cada una
async def _ocupar_potrero(session: AsyncSession, id_parcela: int, datos: PotreroCambios) -> None:
    """Comprueba que el cultivo o el lote sean de este predio y saca al lote del potrero en que estaba: los animales
    estan en un solo lugar."""
    for tabla, id_uso, que in (("predio_cultivos", datos.id_cultivo, "cultivo"), ("lote_ganado", datos.id_lote, "lote")):
        if id_uso is None:
            continue
        suyo = (await session.execute(text(f"SELECT 1 FROM {tabla} WHERE id = :id AND id_parcela = :p"),
                                       {"id": id_uso, "p": id_parcela})).first()
        if not suyo:
            raise HTTPException(status.HTTP_404_NOT_FOUND, f"Ese {que} no es de este predio")
    if datos.id_lote is not None:
        await session.execute(text("UPDATE potrero SET id_lote = NULL WHERE id_lote = :id"), {"id": datos.id_lote})


def _fecha_traslado(datos: PotreroCambios) -> date:
    hoy = hoy_local()
    if datos.fecha is not None and not hoy - timedelta(days=TRASLADO_DIAS_ATRAS_MAX) <= datos.fecha <= hoy:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "La fecha debe ser de hoy o de los últimos dos años")
    return datos.fecha or hoy


async def _candado_potreros(session: AsyncSession, id_parcela: int) -> None:
    """Dos dibujos o dos traslados a la vez no se pisan ni pasan el tope."""
    await session.execute(text("SELECT pg_advisory_xact_lock(:espacio, :id)"),
                           {"espacio": _CANDADO_POTREROS, "id": id_parcela})


async def _guardar_traslados(session: AsyncSession, id_parcela: int, fecha: date, corregir: int | None = None) -> None:
    """`corregir`: el potrero cuyos animales siguen siendo los mismos y solo cambia desde cuando estan."""
    try:
        await potreros.registrar_traslados(session, id_parcela, fecha)
        if corregir is not None:
            await potreros.corregir_entrada(session, corregir, fecha)
    except potreros.TrasladoInvalido as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from None


async def _potrero_autorizado(id_potrero: int, usuario: dict, session: AsyncSession) -> int:
    """El predio del potrero, solo si es del usuario. Uno ajeno responde 404 como uno inexistente."""
    id_parcela = (await session.execute(text("SELECT id_parcela FROM potrero WHERE id = :id"), {"id": id_potrero})).scalar()
    try:
        if id_parcela is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND)
        await _parcela_autorizada(id_parcela, usuario, session)
    except HTTPException:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Potrero no existe") from None
    return id_parcela


@app.get("/api/parcelas/{id_parcela}/potreros")
async def listar_potreros(id_parcela: int, session: AsyncSession = Depends(obtener_sesion),
                           usuario: dict = Depends(usuario_actual)):
    await _parcela_autorizada(id_parcela, usuario, session)
    return await potreros.listar(session, id_parcela)


@app.post("/api/parcelas/{id_parcela}/potreros", status_code=status.HTTP_201_CREATED)
async def crear_potrero(id_parcela: int, datos: PotreroNuevo, session: AsyncSession = Depends(obtener_sesion),
                         usuario: dict = Depends(usuario_actual)):
    """El agricultor dibuja un potrero dentro de su predio y dice que hay en el -- ver services/potreros.py."""
    await _parcela_autorizada(id_parcela, usuario, session)
    fecha = _fecha_traslado(datos)
    dibujo = _validar_perimetro(datos.perimetro)
    await _candado_potreros(session, id_parcela)
    cantidad = (await session.execute(text("SELECT count(*) FROM potrero WHERE id_parcela = :p"),
                                       {"p": id_parcela})).scalar_one()
    if cantidad >= POTREROS_MAX_POR_PARCELA:
        raise HTTPException(status.HTTP_409_CONFLICT,
                             f"El predio ya tiene {POTREROS_MAX_POR_PARCELA} potreros, el máximo permitido")
    try:
        forma = await potreros.recortar(session, id_parcela, dibujo)
    except potreros.DibujoInvalido as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from None
    await _ocupar_potrero(session, id_parcela, datos)
    id_potrero = (await session.execute(text("""
        INSERT INTO potrero (id_parcela, nombre, geometria, id_cultivo, id_lote)
        VALUES (:p, :nombre, ST_SetSRID(ST_GeomFromGeoJSON(:gj), 4326), :cultivo, :lote) RETURNING id
    """), {"p": id_parcela, "nombre": datos.nombre, "gj": forma, "cultivo": datos.id_cultivo,
           "lote": datos.id_lote})).scalar_one()
    await _guardar_traslados(session, id_parcela, fecha)
    await session.commit()
    return {"id": id_potrero}


@app.put("/api/potreros/{id_potrero}")
async def editar_potrero(id_potrero: int, datos: PotreroCambios, session: AsyncSession = Depends(obtener_sesion),
                          usuario: dict = Depends(usuario_actual)):
    """Cambia el nombre o lo que hay en el potrero. Poner un cultivo saca al lote, y al reves."""
    id_parcela = await _potrero_autorizado(id_potrero, usuario, session)
    cambios = {}
    if "nombre" in datos.model_fields_set:
        cambios["nombre"] = datos.nombre
    cambia_uso = bool(datos.model_fields_set & {"id_cultivo", "id_lote"})
    if cambia_uso:
        fecha = _fecha_traslado(datos)
        cambios |= {"id_cultivo": datos.id_cultivo, "id_lote": datos.id_lote}
        await _candado_potreros(session, id_parcela)
        # Los mismos animales con otra fecha: se corrige desde cuando estan, no es un traslado.
        siguen = datos.id_lote is not None and datos.fecha is not None and (await session.execute(
            text("SELECT id_lote FROM potrero WHERE id = :id"), {"id": id_potrero})).scalar() == datos.id_lote
        await _ocupar_potrero(session, id_parcela, datos)
    if cambios:
        # Los nombres de columna salen de este codigo, nunca del cuerpo de la peticion.
        await session.execute(text(f"UPDATE potrero SET {', '.join(f'{c} = :{c}' for c in cambios)} WHERE id = :id"),
                               {**cambios, "id": id_potrero})
        if cambia_uso:
            await _guardar_traslados(session, id_parcela, fecha, id_potrero if siguen else None)
        await session.commit()
    return {"id": id_potrero}


@app.post("/api/potreros/{id_potrero}/quitar")
async def quitar_potrero(id_potrero: int, session: AsyncSession = Depends(obtener_sesion),
                          usuario: dict = Depends(usuario_actual)):
    """Borra el dibujo. El cultivo o el lote que estaba ahi sigue en el predio."""
    await _potrero_autorizado(id_potrero, usuario, session)
    await session.execute(text("DELETE FROM potrero WHERE id = :id"), {"id": id_potrero})
    await session.commit()
    return {"id": id_potrero, "quitado": True}


_CAPAS_GANADO = {"thi_max": "pronostico_thi_max", "viento_medio_kmh": "pronostico_viento_medio_kmh",
                 "viento_max_kmh": "pronostico_viento_max_kmh"}
_CAPAS_FRESCURA = ("pronostico_tmin", "pronostico_tmax", "pronostico_lluvia", *_CAPAS_GANADO.values())


_COLUMNAS_CLIMA_LEIDO = ("tmin", "tmax", "lluvia", "thi_max", "viento_medio_kmh", "viento_max_kmh")


def _predio_leido(parcela: dict) -> dict:
    """Con que predio se calculo: el nombre, la superficie y el punto del que se pidio el clima (a ~10 m)."""
    return {"nombre": parcela.get("nombre"), "hectareas": parcela.get("hectareas"),
            "lat": round(parcela["lat"], 4), "lon": round(parcela["lon"], 4)}


def _clima_leido(serie: pd.DataFrame, hoy: date) -> list[dict]:
    """Los dias de clima que miran las alertas (de hoy en adelante), tal como llegaron: lo que el agricultor puede
    contrastar con lo que ve afuera. Un valor que falta va como null, no como cero."""
    dias = serie[serie.index >= pd.Timestamp(hoy)]
    salida = []
    for fecha, fila in dias.iterrows():
        dia = {"fecha": fecha.date().isoformat(), "horizonte": fila.get("horizonte")}
        for col in _COLUMNAS_CLIMA_LEIDO:
            valor = fila.get(col)
            dia[col] = None if valor is None or pd.isna(valor) else round(float(valor), 1)
        salida.append(dia)
    return salida


@app.get("/api/parcelas/{id_parcela}/ganado/hoy")
async def ganado_hoy(id_parcela: int, tareas: BackgroundTasks, session: AsyncSession = Depends(obtener_sesion),
                      usuario: dict = Depends(usuario_actual)):
    """Para cada lote del predio, lo que el clima de hoy a los proximos dias le pide: materia seca y agua estimadas y
    las alertas (calor, frio, esquila reciente) con la regla, los datos y la confianza de cada una. Es una estimacion
    para decidir el manejo del dia, no una instruccion veterinaria. Sin clima diario responde `hay_datos: false`."""
    parcela = await _parcela_autorizada(id_parcela, usuario, session)
    hoy = hoy_local(parcela["lon"])
    filas = (await session.execute(text(f"SELECT {_COLUMNAS_LOTE} FROM lote_ganado WHERE id_parcela = :p ORDER BY id"),
                                    {"p": id_parcela})).mappings().all()
    base = {"id_parcela": id_parcela, "hoy": hoy.isoformat(), "predio": _predio_leido(parcela)}
    if not filas:
        return {**base, "hay_lotes": False, "hay_datos": False, "lotes": []}
    reglas = await _reglas_ganado(session)
    frescura = (reglas.get("frescura_datos") or {}).get("valor") or {}
    horas = await _horas_desde_actualizacion(session, id_parcela, hoy)
    jobs = await ingesta_predio.encolar(session, id_parcela, _FUENTES_CLIMA_DIARIO)
    if jobs:
        if _clima_vencido(horas, frescura):
            # El dato que hay ya no sirve para decidir: se espera el refresco (con tope) en vez de servir el viejo.
            tarea = asyncio.create_task(ingesta_predio.ingerir_predio(id_parcela, jobs))
            _TAREAS_REFRESCO.add(tarea)
            tarea.add_done_callback(_TAREAS_REFRESCO.discard)
            await asyncio.wait({tarea}, timeout=frescura.get("espera_max_s", _ESPERA_REFRESCO_S))
            horas = await _horas_desde_actualizacion(session, id_parcela, hoy)
        else:
            tareas.add_task(ingesta_predio.ingerir_predio, id_parcela, jobs)
    serie = await leer_clima_diario(session, id_parcela, hoy - timedelta(days=1))
    if serie is not None:
        serie = serie[serie["horizonte"] != "estimado"]
    if serie is None or serie.empty:
        return {**base, "hay_lotes": True, "hay_datos": False, "lotes": [_lote_salida(f) for f in filas]}
    frescor = {"datos_antiguedad_h": None if horas is None else round(horas, 1),
               "datos_vencidos": _clima_vencido(horas, frescura),
               "sin_evaluar": _clima_sin_evaluar(horas, frescura)}
    if frescor["sin_evaluar"]:
        # Un clima tan viejo ya no describe lo que viene: se calla en vez de alertar (o tranquilizar) con el de ayer.
        return {**base, "hay_lotes": True, "hay_datos": True, "hasta": serie.index.max().date().isoformat(),
                **frescor, "lotes": [_lote_salida(f) for f in filas]}
    horarias = (await session.execute(text(
        "SELECT capa, periodo_inicio AS fecha, valor FROM cache_consulta_grilla WHERE id_parcela = :id "
        "AND capa IN (:c1, :c2, :c3) AND valor IS NOT NULL AND periodo_inicio >= :desde"),
        {"id": id_parcela, "desde": hoy - timedelta(days=1),
         **dict(zip(("c1", "c2", "c3"), _CAPAS_GANADO.values()))})).mappings().all()
    por_columna = {col: {pd.Timestamp(f["fecha"]): f["valor"] for f in horarias if f["capa"] == capa}
                   for col, capa in _CAPAS_GANADO.items()}
    for col, valores in por_columna.items():
        serie[col] = pd.Series(valores, dtype=float).reindex(serie.index)
    lotes = []
    for f in filas:
        lote = _lote_salida(f)
        lotes.append({**lote, **motor_ganado.evaluar_lote(lote, serie, pd.Timestamp(hoy), parcela["lat"], reglas)})
    return {**base, "hay_lotes": True, "hay_datos": True, "hasta": serie.index.max().date().isoformat(),
            **frescor, "clima": _clima_leido(serie, hoy), "lotes": lotes}


# ---------------------------------------------------------------- agua por cosecha y calendario de riego

def _temporadas_historicas(historia: dict, siembra: date, lat: float, c, params, awc: float, prof_suelo_m,
                           et0_factores, eficiencia: float, superficie_m2: float, bebida_m3_dia: float,
                           aporte_m3_dia: float, capacidad_m3: float | None = None) -> dict[int, dict]:
    """La necesidad de riego de la misma siembra (dia y mes) en cada ano de la serie del predio. Un ano cuyo ciclo
    no cierra dentro de la serie (o con huecos de temperatura) no entra."""
    taw, raw = zona_raices_mm(awc, params, prof_suelo_m)
    ultima = c.etapas[-1][0]
    temporadas = {}
    for anio in sorted(historia):
        tramo = pd.concat([historia[anio]] + ([historia[anio + 1]] if anio + 1 in historia else []))
        try:
            s = pd.Timestamp(anio, siembra.month, min(siembra.day, 28 if siembra.month == 2 else siembra.day))
            fechas = simular(tramo, s, lat, c)
        except (ClimaIncompleto, ValueError):
            continue
        if ultima not in fechas:
            continue
        et0 = pd.Series(et0_hargreaves(tramo, lat) * factores_et0(et0_factores, tramo.index), index=tramo.index)
        etc = kc_diario(tramo.index, s, fechas, c, params) * et0
        temporadas[anio] = agua_cosecha.necesidad_temporada(
            etc, tramo["lluvia"], s, fechas[ultima], taw, raw, eficiencia, superficie_m2, bebida_m3_dia, aporte_m3_dia,
            capacidad_m3)
    return temporadas


@app.get("/api/cultivos/{id_cultivo}/agua-temporada")
async def agua_temporada(id_cultivo: int, eficiencia: float = Query(0.75, gt=0, le=1),
                         superficie_m2: float | None = Query(None, gt=0, le=HECTAREAS_MAX * 10000),
                         ua: float = Query(0, ge=0, le=5000), aporte_l_s: float = Query(0, ge=0, le=1000),
                         acumula: bool = Query(True), caudal_canal_l_s: float | None = Query(None, gt=0, le=2000),
                         largo_surco_m: float | None = Query(None, gt=0, le=2000),
                         distancia_surcos_m: float | None = Query(None, gt=0, le=5),
                         caudal_surco_l_s: float | None = Query(None, gt=0, le=20),
                         pendiente_pct: float | None = Query(None, gt=0, le=30),
                         horas_dia: float = Query(8, gt=0, le=24), dias_semana: int = Query(6, ge=1, le=7),
                         estanque_largo_m: float | None = Query(None, gt=0, le=1000),
                         estanque_ancho_m: float | None = Query(None, gt=0, le=1000),
                         estanque_diametro_m: float | None = Query(None, gt=0, le=1000),
                         estanque_profundidad_m: float | None = Query(None, gt=0, le=30),
                         pozo_l_s: float = Query(0, ge=0, le=200), pozo_horas_dia: float = Query(8, gt=0, le=24),
                         session: AsyncSession = Depends(obtener_sesion), usuario: dict = Depends(usuario_actual)):
    """Agua de riego de la siembra a la cosecha: ano normal y seco con la serie historica del predio, volumen a
    acumular y, para la temporada en curso, el calendario semanal de riego con el pronostico. `ua`: agua de bebida de
    ese ganado, que suma a la demanda de la fuente. `aporte_l_s`: caudal continuo que entra al estanque.
    `acumula=false`: sin estanque, el agua llega por canal (`caudal_canal_l_s`, obligatorio) y se riega por surcos
    en grupos, repartidos en `horas_dia` de `dias_semana` dias habiles (services/surcos.py).
    Estanque: con sus medidas (largo x ancho o diametro, por profundidad util) se calcula si alcanza, cuanto falta y
    que caudal de pozo lo compensaria. `pozo_l_s` durante `pozo_horas_dia`: con estanque entra como aporte diario;
    sin estanque suma al caudal del canal."""
    if not acumula and caudal_canal_l_s is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Sin estanque hace falta el caudal del canal (L/s)")
    cultivo = (await session.execute(text(
        "SELECT id, id_parcela, especie, variedad_local, fecha_siembra FROM predio_cultivos WHERE id = :id"
    ), {"id": id_cultivo})).mappings().first()
    try:
        if cultivo is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND)
        parcela = await _parcela_autorizada(cultivo["id_parcela"], usuario, session)
    except HTTPException:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cultivo no existe")
    if cultivo["fecha_siembra"] is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "El cultivo no tiene fecha de siembra")
    repo = RepositorioPostgres(session)
    try:
        c = await catalogo_especies.construir_cultivo(cultivo["especie"], cultivo["variedad_local"], repo)
    except (catalogo_especies.EspecieSinPerfil, catalogo_especies.EspecieSinPerfilFenologico):
        raise HTTPException(status.HTTP_409_CONFLICT, "Esta especie todavía no tiene seguimiento por etapa")
    params = await catalogo_especies.construir_parametros_agua(cultivo["especie"], repo)
    if params is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Esta especie no tiene coeficientes de cultivo (Kc)")
    id_parcela, hoy = cultivo["id_parcela"], hoy_local(parcela["lon"])
    awc = await _awc_parcela(session, id_parcela) or catalogo_especies.AWC_POR_DEFECTO_MM
    prof = PROFUNDIDAD_SUELO_M.get((parcela.get("suelo") or {}).get("profundidad"))
    factores = await leer_factores_et0(session, id_parcela)
    superficie = superficie_m2 or float(parcela.get("hectareas") or 0) * 10000
    if superficie <= 0:
        raise HTTPException(status.HTTP_409_CONFLICT, "Falta la superficie regada")
    reglas = await _reglas_ganado(session)
    # Se dimensiona con la demanda de un dia de calor (la unica que verifica la regla de ganado) todos los dias: sobra agua los dias frescos.
    bebida = ua * motor_pastoreo.agua_bebida(1.0, reglas)["max_l_dia"] / 1000.0 if ua else 0.0
    pozo_m3_dia = pozo_l_s * 3.6 * pozo_horas_dia               # l/s durante las horas de bomba -> m3/dia
    aporte = aporte_l_s * 86.4 + (pozo_m3_dia if acumula else 0.0)   # l/s continuo -> m3/dia
    capacidad = None
    if acumula and estanque_profundidad_m and (estanque_diametro_m or (estanque_largo_m and estanque_ancho_m)):
        capacidad = agua_cosecha.capacidad_estanque_m3(estanque_largo_m, estanque_ancho_m, estanque_diametro_m,
                                                       estanque_profundidad_m)

    historia = await leer_historia(session, id_parcela)
    temporadas = await asyncio.to_thread(
        _temporadas_historicas, historia, cultivo["fecha_siembra"], parcela["lat"], c, params, awc, prof, factores,
        eficiencia, superficie, bebida, aporte, capacidad)
    resultado = {"cultivo": id_cultivo, "eficiencia": eficiencia, "superficie_m2": round(superficie),
                 "ua_bebida": ua, "aporte_l_s": aporte_l_s, "awc_mm": round(awc), "acumula": acumula,
                 "historico": agua_cosecha.resumen_anios(temporadas),
                 "estanque": None if capacidad is None else {"capacidad_m3": round(capacidad, 1)},
                 "pozo": {"l_s": pozo_l_s, "horas_dia": pozo_horas_dia, "m3_dia": round(pozo_m3_dia, 1)} if pozo_l_s else None}

    clima = await leer_clima_diario(session, id_parcela, cultivo["fecha_siembra"] - timedelta(days=DIAS_PREVIOS_BALANCE))
    if clima is None:
        resultado["calendario"] = {"disponible": False, "motivo": "sin_clima"}
        return resultado
    numerico = clima[["tmin", "tmax", "lluvia", "rh"]].astype(float)
    try:
        fechas = simular(numerico, pd.Timestamp(cultivo["fecha_siembra"]), parcela["lat"], c)
    except (ClimaIncompleto, ValueError):
        resultado["calendario"] = {"disponible": False, "motivo": "sin_clima"}
        return resultado
    riegos = tuple(pd.Timestamp(f) for f in (await session.execute(text(
        "SELECT fecha FROM manejo_predio WHERE id_cultivo = :id AND tipo_labor = 'riego'"),
        {"id": id_cultivo})).scalars().all())
    agua = catalogo_especies.balance_del_cultivo(numerico, parcela["lat"], cultivo["fecha_siembra"], fechas, c, params,
                                                 awc, False, factores, prof, riegos=riegos)
    taw, raw = zona_raices_mm(awc, params, prof)
    resultado["calendario"] = calendario_semanal(agua["etc"], numerico["lluvia"], clima["horizonte"], agua["agua"],
                                                 taw, raw, hoy, eficiencia, fechas.get(c.etapas[-1][0]))
    # El cielo y la temperatura de cada dia del pronostico, para dibujar el riego junto al tiempo (como la pantalla Clima).
    lunes = hoy - timedelta(days=hoy.weekday())
    codigos = {f["fecha"]: int(f["valor"]) for f in (await session.execute(text(
        "SELECT periodo_inicio AS fecha, valor FROM cache_consulta_grilla WHERE id_parcela = :id "
        "AND capa = 'pronostico_codigo_tiempo' AND valor IS NOT NULL AND periodo_inicio >= :desde"),
        {"id": id_parcela, "desde": lunes})).mappings().all()}
    redondo = lambda v: None if v is None or v != v else round(float(v), 1)
    resultado["dias"] = [{"fecha": f.date().isoformat(), "tmin": redondo(d["tmin"]), "tmax": redondo(d["tmax"]),
                          "lluvia_mm": redondo(d["lluvia"]), "codigo_tiempo": codigos.get(f.date()),
                          "horizonte": d["horizonte"]}
                         for f, d in clima.loc[pd.Timestamp(lunes):].iterrows() if d["horizonte"] != "estimado"]
    if not acumula:
        dim = surcos.dimensionar(superficie, caudal_canal_l_s + pozo_l_s, largo_surco_m, distancia_surcos_m, caudal_surco_l_s,
                                 pendiente_pct)
        validos = clima.index[clima["horizonte"].isin(("observado", "pronostico"))]
        if len(validos) and pd.Timestamp(hoy) <= validos.max():
            tramo = slice(pd.Timestamp(hoy), validos.max())
            ayer = pd.Timestamp(hoy) - pd.Timedelta(days=1)
            dr0 = (1.0 - float(agua["agua"].loc[ayer])) * taw if ayer in agua.index else 0.0
            resultado["surcos"] = {**dim, "horas_dia": horas_dia, "dias_semana": dias_semana,
                                   **surcos.rotacion(agua["etc"].loc[tramo], numerico["lluvia"].loc[tramo], dr0, taw,
                                                     raw, dim, horas_dia, dias_semana, eficiencia, superficie)}
    return resultado


# ---------------------------------------------------------------- canal de desague (cualquier forma de riego)

# Si el DEM no responde, no se vuelve a pedir en cada apertura de Hoy: un hilo esperando hasta 3 minutos por visita
# agota el pool. Por predio y dentro del proceso; pasado el plazo se reintenta.
_DEM_FALLIDO_HASTA: dict[int, float] = {}
ESPERA_TRAS_FALLA_DEM_S = 600.0


def _perimetro_dibujado(parcela: dict) -> bool:
    """El relieve y el canal solo valen sobre un poligono que el productor dibujo: el cuadrado aproximado del alta
    (origen_perimetro = 'aproximado') es un lugar inventado y las lineas trazadas en sus bordes no existen."""
    return parcela.get("origen_perimetro") == "dibujado"


async def _relieve_predio(session: AsyncSession, parcela: dict) -> dict | None:
    """Plano de ajuste y sistema hidrico del DEM de 30 m. Se calcula una vez por poligono y queda en
    relieve_parcela; None si el DEM no responde (no se guarda, se reintenta pasado un rato)."""
    perimetro = parcela["perimetro"]
    guardado = await repositorio_agua.leer_relieve(session, parcela["id"], perimetro)
    if guardado:
        return guardado
    if _DEM_FALLIDO_HASTA.get(parcela["id"], 0.0) > time.monotonic():
        return None
    anillo = perimetro["coordinates"][0] if perimetro["type"] == "Polygon" else perimetro["coordinates"][0][0]
    lons, lats = [c[0] for c in anillo], [c[1] for c in anillo]
    hectareas = float(parcela["hectareas"])

    try:
        baldosas = await asyncio.to_thread(cliente_dem.leer_relieve, min(lons), min(lats), max(lons), max(lats))
    except Exception:   # red o servidor del DEM
        _DEM_FALLIDO_HASTA[parcela["id"]] = time.monotonic() + ESPERA_TRAS_FALLA_DEM_S
        return None
    calculado = await asyncio.to_thread(lambda: {"plano": trazado_canal.plano(baldosas, perimetro, hectareas),
                                                 "sistema_hidrico": sistema_hidrico.analizar(baldosas, perimetro, hectareas)})
    _DEM_FALLIDO_HASTA.pop(parcela["id"], None)
    if calculado["sistema_hidrico"].get("disponible"):
        await repositorio_agua.guardar_relieve(session, parcela["id"], perimetro, calculado["plano"],
                                               calculado["sistema_hidrico"])
    return calculado


async def _relieve_canal(session: AsyncSession, parcela: dict, lon: float | None, lat: float | None) -> dict:
    """Hacia donde cae el predio y por donde va el canal. Si el productor marco el punto bajo, manda eso;
    si el DEM no es confiable (predio chico o plano) y no hay punto, se lo pide."""
    perimetro = parcela["perimetro"]
    if not _perimetro_dibujado(parcela):
        return {"fuente": "falta", "motivo": "perimetro_aproximado"}
    if lon is not None and lat is not None:
        try:
            bajada = trazado_canal.bajada_desde_punto(perimetro, lon, lat)
        except ValueError as e:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(e))
        return {"fuente": "productor", "rumbo": trazado_canal.rumbo(*bajada), "punto_bajo": [lon, lat],
                "bajada": [round(bajada[0], 4), round(bajada[1], 4)],
                "trazado": trazado_canal.trazar(perimetro, bajada)}
    relieve = await _relieve_predio(session, parcela)
    if relieve is None:
        return {"fuente": "falta", "motivo": "sin_dem"}
    plano = relieve["plano"]
    if not plano["confiable"]:
        return {"fuente": "falta", **plano}
    return {"fuente": "dem", **plano,
            "trazado": trazado_canal.trazar(perimetro, tuple(plano["bajada"]), plano["pendiente_pct"])}


@app.get("/api/parcelas/{id_parcela}/sistema-hidrico")
async def sistema_hidrico_predio(id_parcela: int, session: AsyncSession = Depends(obtener_sesion),
                                 usuario: dict = Depends(usuario_actual)):
    """Lineas centrales de desague (D8 sobre el DEM de 30 m), punto mas alto y mas bajo del predio."""
    parcela = await _parcela_autorizada(id_parcela, usuario, session)
    if not _perimetro_dibujado(parcela):
        return {"disponible": False, "motivo": "perimetro_aproximado"}
    relieve = await _relieve_predio(session, parcela)
    return relieve["sistema_hidrico"] if relieve else {"disponible": False, "motivo": "sin_dem"}


_FUENTES_AGUA_SOMERA = ("relieve", "inundacion", "verdor_verano")


async def _celdas_agua_somera(session: AsyncSession, id_parcela: int, grilla: list[dict]) -> tuple[list[dict], tuple | None]:
    """Las capas guardadas (altitud, HAND, verdor de verano) puestas por celda de la grilla, y la ventana del verano leido."""
    filas = (await session.execute(text("""
        SELECT DISTINCT ON (celda_i, celda_j, capa) celda_i AS i, celda_j AS j, capa, valor, periodo_inicio, periodo_fin
        FROM cache_celda WHERE id_parcela = :id AND capa IN ('altitud_m', 'hand_m', 'ndvi_verano') AND valor IS NOT NULL
        ORDER BY celda_i, celda_j, capa, periodo_inicio DESC
    """), {"id": id_parcela})).mappings().all()
    valores: dict[tuple, dict] = {}
    verano = None
    for f in filas:
        valores.setdefault((f["i"], f["j"]), {})[f["capa"]] = float(f["valor"])
        if f["capa"] == "ndvi_verano":
            verano = (f["periodo_inicio"].isoformat(), f["periodo_fin"].isoformat())
    celdas = [{"i": c["i"], "j": c["j"], "altitud_m": valores.get((c["i"], c["j"]), {}).get("altitud_m"),
               "hand_m": valores.get((c["i"], c["j"]), {}).get("hand_m"),
               "ndvi_verano": valores.get((c["i"], c["j"]), {}).get("ndvi_verano")} for c in grilla]
    return celdas, verano


@app.get("/api/parcelas/{id_parcela}/agua-somera")
async def agua_somera_predio(id_parcela: int, tareas: BackgroundTasks, session: AsyncSession = Depends(obtener_sesion),
                             usuario: dict = Depends(usuario_actual)):
    """Donde conviene buscar agua somera primero (services/agua_somera.py): 3 niveles por celda de la grilla, con HAND,
    posicion en el relieve y verdor de fin de verano. Si falta alguna capa la deja cargandose y responde con lo que hay;
    `cargando` dice cuales siguen en camino."""
    parcela = await _parcela_autorizada(id_parcela, usuario, session)
    if not _perimetro_dibujado(parcela):
        return {"disponible": False, "motivo": "perimetro_aproximado"}
    # Todo lo que puede fallar va ANTES de encolar: FastAPI descarta las tareas en segundo plano si el pedido termina en
    # error, y un job encolado sin tarea queda 'pendiente' hasta que vence (MINUTOS_JOB_VIGENTE).
    grilla = [c for c in await leer_grilla(session, id_parcela) if c["fraccion"] >= FRACCION_MIN_CELDA]
    celdas, verano = await _celdas_agua_somera(session, id_parcela, grilla)
    resultado = agua_somera.evaluar(celdas, float(parcela["hectareas"] or 0))
    chequeo = (await repositorio_agua.leer_config(session, id_parcela))["chequeo_agua"]
    jobs = await ingesta_predio.encolar(session, id_parcela, _FUENTES_AGUA_SOMERA)
    if jobs:
        tareas.add_task(ingesta_predio.ingerir_predio, id_parcela, jobs)
    estado = await ingesta_predio.estado_ingesta(session, id_parcela)
    cargando = [f for f in _FUENTES_AGUA_SOMERA if estado[f]["estado"] in ("pendiente", "en_proceso", "sin_iniciar")]
    if resultado.get("disponible") and resultado["por_celda"]:
        geometria = {(c["i"], c["j"]): c["geometria"] for c in grilla}
        resultado["mapa"] = {"type": "FeatureCollection", "features": [
            {"type": "Feature", "geometry": geometria[(c["i"], c["j"])],
             "properties": {"nivel": c["nivel"], "nadi": c["nadi"], "puntaje": c["puntaje"]}}
            for c in resultado.pop("celdas")]}
    else:
        resultado.pop("celdas", None)
    return {**resultado, "cargando": cargando, "ventana_verano": verano,
            "fuentes": {f: estado[f]["estado"] for f in _FUENTES_AGUA_SOMERA},
            "chequeo_agua": chequeo}


SUBMODULO_AGUA_SUBTERRANEA = "agua_subterranea"
MARGEN_TERMICO_M = 150.0
ENFRIAMIENTO_AGUA_SUBTERRANEA_MIN = 15   # cada calculo lee Landsat y la DGA (unos 30 s): se reusa el ultimo plan reciente


def _leer_termico_y_dga(perimetro: dict, lat: float, lon: float, centros: dict, hoy: date) -> dict:
    """Landsat termico del ultimo verano y lo que la DGA publica cerca. Bloqueante: va en un hilo. Cada fuente falla por separado:
    la que no responde queda en None y el plan sigue con las otras."""
    anillo = perimetro["coordinates"][0]
    lons, lats = [c[0] for c in anillo], [c[1] for c in anillo]
    dlat = MARGEN_TERMICO_M / 110_540
    dlon = MARGEN_TERMICO_M / (111_320 * math.cos(math.radians(lat)))
    caja = [min(lons) - dlon, min(lats) - dlat, max(lons) + dlon, max(lats) + dlat]
    desde, hasta = infra_agua_subterranea.ventana_verano(hoy)
    por_escena, usadas, termico_error = [], [], False
    try:
        sas = cliente_landsat.token()
        for escena in cliente_landsat.buscar_escenas(caja, desde, hasta, nubes_max=30, n=8):
            if len(usadas) >= infra_agua_subterranea.ESCENAS_MAX:
                break
            lectura = cliente_landsat.leer_lst(escena, sas, caja)
            if lectura is None or lectura["validos_pct"] < infra_agua_subterranea.VALIDOS_MIN_PCT:
                continue
            por_celda = infra_agua_subterranea.temperatura_por_celda(lectura, centros)
            if por_celda:
                por_escena.append(por_celda)
                usadas.append({"fecha": escena["fecha"], "plataforma": escena["plataforma"], "validos_pct": lectura["validos_pct"]})
    except Exception:   # Planetary Computer
        termico_error = True
    try:
        pozos = cliente_dga.pozos_de_control(lon, lat, infra_agua_subterranea.POZOS_RADIO_KM)
    except Exception:   # servidor de la DGA
        pozos = None
    try:
        sectores = cliente_dga.sectores_hidrogeologicos(anillo)
    except Exception:
        sectores = None
    return {"por_escena": por_escena, "escenas": usadas, "termico_error": termico_error, "pozos": pozos, "sectores": sectores}


@app.post("/api/parcelas/{id_parcela}/infraestructura/agua-subterranea")
async def calcular_infra_agua_subterranea(id_parcela: int, session: AsyncSession = Depends(obtener_sesion),
                                          usuario: dict = Depends(usuario_actual)):
    """Agua subterranea: el mapa de agua somera (relieve, HAND y verdor de verano) cruzado con la temperatura de la superficie de
    Landsat, los pozos de control y el sector hidrogeologico de la DGA. Necesita que el relieve ya este cargado (abre antes
    GET agua-somera). La geologia de SERNAGEOMIN queda pendiente. Guarda el resultado."""
    parcela = await _parcela_autorizada(id_parcela, usuario, session)
    if not _perimetro_dibujado(parcela):
        raise HTTPException(status.HTTP_409_CONFLICT, "Dibuja el perímetro del predio antes de buscar agua subterránea")
    perimetro = parcela["perimetro"]
    if perimetro["type"] != "Polygon":
        raise HTTPException(status.HTTP_409_CONFLICT, "El predio debe ser un solo polígono")
    previo = await repositorio_infra.leer_plan(session, id_parcela, SUBMODULO_AGUA_SUBTERRANEA)
    if previo and datetime.now(timezone.utc) - datetime.fromisoformat(previo["actualizado"]) < timedelta(minutes=ENFRIAMIENTO_AGUA_SUBTERRANEA_MIN):
        return {**previo["resultado"], "reutilizado": True}
    grilla = [c for c in await leer_grilla(session, id_parcela) if c["fraccion"] >= FRACCION_MIN_CELDA]
    celdas, verano = await _celdas_agua_somera(session, id_parcela, grilla)
    somera = agua_somera.evaluar(celdas, float(parcela["hectareas"] or 0))
    if not somera.get("disponible"):
        raise HTTPException(status.HTTP_409_CONFLICT, "Falta el relieve del predio: abre primero «Dónde buscar agua primero» y vuelve en unos minutos")
    centros = {(c["i"], c["j"]): infra_agua_subterranea.centro(c["geometria"]) for c in grilla}
    leido = await asyncio.to_thread(_leer_termico_y_dga, perimetro, parcela["lat"], parcela["lon"], centros, hoy_local())
    termico = infra_agua_subterranea.anomalia_termica(leido["por_escena"]) if leido["por_escena"] else None
    plan = infra_agua_subterranea.evaluar(somera, termico, leido["escenas"], leido["pozos"], leido["sectores"], float(parcela["hectareas"] or 0))
    if plan.get("disponible"):
        if leido["termico_error"]:
            plan["avisos"].append("termico_no_responde")
        if leido["pozos"] is None or leido["sectores"] is None:
            plan["avisos"].append("dga_no_responde")
        geometria = {(c["i"], c["j"]): c["geometria"] for c in grilla}
        if plan["celdas"]:
            plan["mapa"] = {"type": "FeatureCollection", "features": [
                {"type": "Feature", "geometry": geometria[(c["i"], c["j"])],
                 "properties": {"nivel": c["nivel"], "nadi": c["nadi"], "puntaje": c["puntaje"],
                                "dif_termica_c": c["termico"]["dif_c"] if c["termico"] else None,
                                "fria": c["termico"]["fria"] if c["termico"] else None}} for c in plan.pop("celdas")]}
        else:
            plan.pop("celdas", None)
        plan["ventana_verano"] = verano
        plan["fuentes"] = {"relieve_hand_verdor": "Copernicus GLO-30, ASF/NASA HAND, Sentinel-2 (PR agua somera)",
                           "termico": "Landsat 8/9 Collection 2 Level-2 (USGS), vía Planetary Computer",
                           "pozos_y_sectores": "DGA (MOP), servicios ArcGIS REST públicos", "geologia": None}
        await repositorio_infra.guardar_plan(session, id_parcela, SUBMODULO_AGUA_SUBTERRANEA, {}, plan)
    return plan


@app.get("/api/parcelas/{id_parcela}/infraestructura/agua-subterranea")
async def leer_infra_agua_subterranea(id_parcela: int, session: AsyncSession = Depends(obtener_sesion),
                                      usuario: dict = Depends(usuario_actual)):
    """El ultimo plan de agua subterranea del predio, o 404 si todavia no hay."""
    await _parcela_autorizada(id_parcela, usuario, session)
    guardado = await repositorio_infra.leer_plan(session, id_parcela, SUBMODULO_AGUA_SUBTERRANEA)
    if guardado is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Todavía no hay un plan de agua subterránea")
    return guardado


@app.get("/api/parcelas/{id_parcela}/agua-config")
async def leer_config_agua(id_parcela: int, session: AsyncSession = Depends(obtener_sesion),
                           usuario: dict = Depends(usuario_actual)):
    """Lo que el productor ingreso para el canal de desague y el riego de cada cultivo."""
    await _parcela_autorizada(id_parcela, usuario, session)
    return await repositorio_agua.leer_config(session, id_parcela)


@app.put("/api/parcelas/{id_parcela}/agua-config")
async def guardar_config_agua(id_parcela: int, cuerpo: repositorio_agua.ConfigAgua,
                              session: AsyncSession = Depends(obtener_sesion), usuario: dict = Depends(usuario_actual)):
    """Guarda solo lo que viene (desague y/o riego de algunos cultivos); lo demas se conserva. Los rangos son los de
    GET /desague y GET /cultivos/{id}/agua-temporada, y los cultivos tienen que ser de este predio."""
    await _parcela_autorizada(id_parcela, usuario, session)
    ids = {int(k) for k in (cuerpo.riego or {})}
    if ids - await repositorio_agua.cultivos_del_predio(session, id_parcela, ids):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Hay un cultivo que no es de este predio")
    try:
        return await repositorio_agua.guardar_config(session, id_parcela, cuerpo)
    except ValueError:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Demasiados cultivos con configuracion")


@app.get("/api/parcelas/{id_parcela}/desague")
async def canal_desague(id_parcela: int, pendiente_pct: float | None = Query(None, gt=0, le=10),
                        largo_m: float | None = Query(None, gt=0, le=10000),
                        superficie_ha: float | None = Query(None, gt=0, le=HECTAREAS_MAX),
                        punto_bajo_lon: float | None = Query(None, ge=-180, le=180),
                        punto_bajo_lat: float | None = Query(None, ge=-90, le=90),
                        session: AsyncSession = Depends(obtener_sesion), usuario: dict = Depends(usuario_actual)):
    """El canal de tierra que saca la lluvia de 10 anos del predio en un dia (services/desague.py) y los dias del
    pronostico en que va a tener que trabajar. Sobre 50 ha calcula igual y avisa que conviene dividir en sectores."""
    parcela = await _parcela_autorizada(id_parcela, usuario, session)
    superficie = (superficie_ha or float(parcela.get("hectareas") or 0)) * 10000
    if superficie <= 0:
        raise HTTPException(status.HTTP_409_CONFLICT, "Falta la superficie del predio")
    hoy = hoy_local(parcela["lon"])
    guardado = (await repositorio_agua.leer_config(session, id_parcela))["desague"]   # lo que el productor dejo
    pendiente_pct = pendiente_pct or guardado.get("pendiente_pct")
    largo_m = largo_m or guardado.get("largo_m")
    if punto_bajo_lon is None or punto_bajo_lat is None:
        punto_bajo_lon, punto_bajo_lat = guardado.get("punto_bajo_lon"), guardado.get("punto_bajo_lat")
    relieve = await _relieve_canal(session, parcela, punto_bajo_lon, punto_bajo_lat)
    trazado = relieve.get("trazado")
    if trazado:
        pendiente_pct = pendiente_pct or trazado["pendiente_canal_pct"]
        largo_m = largo_m or trazado["largo_m"]
    resultado = {"id_parcela": id_parcela, "superficie_ha": round(superficie / 10000, 2), "relieve": relieve,
                 "perimetro": parcela["perimetro"],
                 **desague.disenar(await leer_historia(session, id_parcela), superficie, pendiente_pct, largo_m)}
    clima = await leer_clima_diario(session, id_parcela, hoy - timedelta(days=30))
    resultado["proximos_excesos"] = []
    if clima is not None and "caudal_l_s" in resultado:
        clima = clima[clima["horizonte"] != "estimado"]
        numerico = clima[["tmin", "tmax", "lluvia"]].astype(float).dropna()
        if len(numerico):
            awc = await _awc_parcela(session, id_parcela) or catalogo_especies.AWC_POR_DEFECTO_MM
            et0 = et0_hargreaves(numerico, parcela["lat"]) * factores_et0(await leer_factores_et0(session, id_parcela),
                                                                         numerico.index)
            exceso = balance_agua(numerico, parcela["lat"], awc, et0=et0)["exceso"]
            resultado["proximos_excesos"] = desague.proximos_excesos(exceso[exceso.index >= pd.Timestamp(hoy)],
                                                                     superficie, resultado["caudal_l_s"])
    return resultado


# ---------------------------------------------------------------- pastoreo rotativo (un rebano)

class RebanoPastoreo(BaseModel):
    vaca: int = Field(0, ge=0, le=5000)
    vaquilla_novillo: int = Field(0, ge=0, le=5000)
    ternero: int = Field(0, ge=0, le=5000)
    oveja: int = Field(0, ge=0, le=5000)
    superficie_ha: float | None = Field(None, gt=0, le=HECTAREAS_MAX)
    ocupacion_dias: int | None = Field(None, ge=1, le=30)

    @model_validator(mode="after")
    def _con_animales(self):
        if not (self.vaca or self.vaquilla_novillo or self.ternero or self.oveja):
            raise ValueError("Indica al menos un animal")
        return self


# ---------------------------------------------------------------- planificar infraestructura: sistema hidrico

SUBMODULO_HIDRICO = "hidrico"


async def _plan_hidrico(session: AsyncSession, usuario: dict, parcela: dict, datos: repositorio_infra.EntradaHidrica) -> dict:
    """Demanda de agua, combinaciones que el terreno permite y lo que se verifica en terreno. No guarda."""
    id_parcela = parcela["id"]
    relieve = None
    pendiente = None
    if _perimetro_dibujado(parcela):
        calculado = await _relieve_predio(session, parcela)
        if calculado:
            relieve = calculado["sistema_hidrico"]
            if calculado["plano"].get("confiable"):
                pendiente = calculado["plano"]["pendiente_pct"]
    sitio = await leer_sitio(session, id_parcela)
    hectareas = float(parcela["hectareas"])
    ghi = infra_hidrica.horas_sol_pico(sitio["ghi_mensual"], parcela["lat"])
    aporte = datos.aporte_l_s * 86.4                                  # l/s continuo -> m3/dia
    fuentes = {"relieve": "Copernicus GLO-30 (DEM 30 m)", "suelo": "SoilGrids", "radiacion": sitio["fuente_radiacion"]}

    if datos.cabezas is not None:
        reglas = await _reglas_ganado(session)
        ua = motor_pastoreo.unidades_animal({t: datos.cabezas.get(t, 0) for t in motor_pastoreo.TIPOS_ANIMAL}, reglas)["ua"]
        litros = motor_pastoreo.agua_bebida(1.0, reglas)["max_l_dia"]
        plan = infra_hidrica.planificar_ganado(ua=ua, litros_ua_dia=litros, hectareas=datos.superficie_m2 / 10000 if datos.superficie_m2 else hectareas,
                                               relieve=relieve, ghi_kwh_m2_dia=ghi, aporte_m3_dia=aporte)
        plan["tipo"] = "ganado"
        plan["ua"] = ua
    else:
        superficie = datos.superficie_m2 or hectareas * 10000
        temporada = await agua_temporada(
            datos.id_cultivo, eficiencia=1.0, superficie_m2=superficie, ua=0, aporte_l_s=0, acumula=True,
            caudal_canal_l_s=None, largo_surco_m=None, distancia_surcos_m=None, caudal_surco_l_s=None,
            pendiente_pct=None, horas_dia=8, dias_semana=6, estanque_largo_m=None, estanque_ancho_m=None,
            estanque_diametro_m=None, estanque_profundidad_m=None, pozo_l_s=0, pozo_horas_dia=8,
            session=session, usuario=usuario)
        plan = infra_hidrica.planificar(
            demanda=temporada["historico"], hectareas=superficie / 10000, superficie_m2=superficie, relieve=relieve,
            pendiente_pct=pendiente, arcilla_pct=sitio["arcilla_pct"], arena_pct=sitio["arena_pct"],
            ghi_kwh_m2_dia=ghi, aporte_m3_dia=aporte, canal_l_s=datos.canal_l_s)
        plan["tipo"] = "cultivo"
        plan["id_cultivo"] = datos.id_cultivo
    plan["terreno"] = {
        "relieve": None if relieve is None else {k: relieve.get(k) for k in ("disponible", "confiable", "motivo", "desnivel_m")},
        "pendiente_pct": pendiente, "arcilla_pct": sitio["arcilla_pct"], "arena_pct": sitio["arena_pct"],
        "anegable": infra_hidrica.zonas_anegables(await leer_cercania_cauce(session, id_parcela)),
        "clima_extremo": infra_hidrica.clima_extremo(await leer_historia(session, id_parcela)),
        "pastoreo": "Los potreros y su pasto por NDVI salen de POST /api/parcelas/{id}/pastoreo",
    }
    plan["fuentes"] = fuentes
    return plan


@app.post("/api/parcelas/{id_parcela}/infraestructura/hidrica")
async def calcular_infra_hidrica(id_parcela: int, datos: repositorio_infra.EntradaHidrica,
                                 session: AsyncSession = Depends(obtener_sesion), usuario: dict = Depends(usuario_actual)):
    """Planifica el sistema hidrico de un cultivo del predio o de un ganado: demanda de agua en ano normal y seco,
    estanque (volumen y cota), metodo de riego segun pendiente y suelo, bombeo solar en kWp, bebederos, zonas
    anegables y heladas o calor. Propone hasta 3 combinaciones ordenadas por % del ano seco cubierto y por trabajo, cada
    una con su confianza y lo que se verifica en terreno. Guarda el resultado como el plan vigente del predio."""
    parcela = await _parcela_autorizada(id_parcela, usuario, session)
    if datos.id_cultivo is not None:
        existe = (await session.execute(text("SELECT 1 FROM predio_cultivos WHERE id = :c AND id_parcela = :p"),
                                        {"c": datos.id_cultivo, "p": id_parcela})).first()
        if existe is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Cultivo no existe")
    plan = await _plan_hidrico(session, usuario, parcela, datos)
    if plan.get("disponible"):
        await repositorio_infra.guardar_plan(session, id_parcela, SUBMODULO_HIDRICO, datos.model_dump(), plan)
    return plan


@app.get("/api/parcelas/{id_parcela}/infraestructura/hidrica")
async def leer_infra_hidrica(id_parcela: int, session: AsyncSession = Depends(obtener_sesion),
                             usuario: dict = Depends(usuario_actual)):
    """El ultimo plan hidrico calculado del predio, o 404 si todavia no hay."""
    await _parcela_autorizada(id_parcela, usuario, session)
    guardado = await repositorio_infra.leer_plan(session, id_parcela, SUBMODULO_HIDRICO)
    if guardado is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Todavía no hay un plan hídrico")
    return guardado


SUBMODULO_ENERGIA = "energia"


@app.post("/api/parcelas/{id_parcela}/infraestructura/energia")
async def calcular_infra_energia(id_parcela: int, datos: repositorio_infra.EntradaEnergia,
                                 session: AsyncSession = Depends(obtener_sesion), usuario: dict = Depends(usuario_actual)):
    """Energia del predio: kWp fotovoltaico de la casa y del bombeo (el del plan hidrico vigente, salvo que se indique),
    kWh al mes por kWp, bateria si no hay red y area de colector solar para agua caliente. Guarda el resultado."""
    parcela = await _parcela_autorizada(id_parcela, usuario, session)
    sitio = await leer_sitio(session, id_parcela)
    kwp = datos.kwp_bombeo
    if kwp is None:
        kwp = repositorio_infra.kwp_de_plan_hidrico(await repositorio_infra.leer_plan(session, id_parcela, SUBMODULO_HIDRICO))
    plan = infra_energia.planificar(ghi_mensual=sitio["ghi_mensual"], lat=parcela["lat"], personas=datos.personas,
                                    consumo_casa_kwh_mes=datos.consumo_casa_kwh_mes, kwp_bombeo=kwp,
                                    conectada=datos.conectada, fuente_radiacion=sitio["fuente_radiacion"])
    if plan.get("disponible"):
        await repositorio_infra.guardar_plan(session, id_parcela, SUBMODULO_ENERGIA, datos.model_dump(), plan)
    return plan


@app.get("/api/parcelas/{id_parcela}/infraestructura/energia")
async def leer_infra_energia(id_parcela: int, session: AsyncSession = Depends(obtener_sesion),
                             usuario: dict = Depends(usuario_actual)):
    """El ultimo plan de energia calculado del predio, o 404 si todavia no hay."""
    await _parcela_autorizada(id_parcela, usuario, session)
    guardado = await repositorio_infra.leer_plan(session, id_parcela, SUBMODULO_ENERGIA)
    if guardado is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Todavía no hay un plan de energía")
    return guardado


SUBMODULO_MATERIALES = "materiales"


@app.post("/api/parcelas/{id_parcela}/infraestructura/materiales")
async def calcular_infra_materiales(id_parcela: int, datos: repositorio_infra.EntradaMateriales,
                                    session: AsyncSession = Depends(obtener_sesion), usuario: dict = Depends(usuario_actual)):
    """Materiales y normativa de una combinacion del plan hidrico vigente: tipo de obra y sello del estanque, clase de
    presion de la tuberia, estructura de los paneles (si hay plan de energia) y el tramite ante la DGA segun la
    Ley 21.759 / art. 294 del Codigo de Aguas. Exige el plan hidrico; guarda el resultado."""
    parcela = await _parcela_autorizada(id_parcela, usuario, session)
    hidrico = await repositorio_infra.leer_plan(session, id_parcela, SUBMODULO_HIDRICO)
    if hidrico is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Primero calcula el plan hídrico")
    energia = await repositorio_infra.leer_plan(session, id_parcela, SUBMODULO_ENERGIA)
    plan = infra_materiales.planificar(plan_hidrico=hidrico["resultado"], plan_energia=energia["resultado"] if energia else None,
                                       lat=parcela["lat"], indice=datos.combinacion, en_cauce=datos.en_cauce)
    if plan.get("disponible"):
        await repositorio_infra.guardar_plan(session, id_parcela, SUBMODULO_MATERIALES, datos.model_dump(), plan)
    return plan


@app.get("/api/parcelas/{id_parcela}/infraestructura/materiales")
async def leer_infra_materiales(id_parcela: int, session: AsyncSession = Depends(obtener_sesion),
                                usuario: dict = Depends(usuario_actual)):
    """El ultimo plan de materiales y normativa del predio, o 404 si todavia no hay."""
    await _parcela_autorizada(id_parcela, usuario, session)
    guardado = await repositorio_infra.leer_plan(session, id_parcela, SUBMODULO_MATERIALES)
    if guardado is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Todavía no hay un plan de materiales")
    return guardado


SUBMODULO_CAMINOS = "caminos"


def _leer_grillas_caminos(perimetro: dict, hectareas: float, lon_min: float, lat_min: float, lon_max: float, lat_max: float) -> dict:
    """DEM, HAND y cobertura de la caja del predio (bloqueante: va en un hilo). El DEM es obligatorio; HAND y cobertura
    son opcionales: si fallan, la ruta se calcula sin ellos y la respuesta lo dice."""
    baldosas = cliente_dem.leer_relieve(lon_min, lat_min, lon_max, lat_max)
    mejor = None
    for b in baldosas:
        dentro = ~rasterio_features.geometry_mask([perimetro], out_shape=b["altitud"].shape, transform=b["transform"],
                                                  all_touched=True)
        dentro &= np.isfinite(b["altitud"]) & (b["altitud"] > -100)
        if mejor is None or dentro.sum() > mejor[1].sum():
            mejor = (b, dentro)
    if mejor is None:
        return {"dem": None}
    dem, dentro = mejor
    faltan = []
    try:
        hand = infra_caminos.remuestrear(cliente_hand.leer_hand(lon_min, lat_min, lon_max, lat_max), "altitud",
                                         dem["transform"], dem["altitud"].shape, vacio=np.nan)
    except Exception:   # red o servidor del HAND
        hand = None
        faltan.append("hand")
    try:
        clase = infra_caminos.remuestrear(cliente_worldcover.leer_cobertura(lon_min, lat_min, lon_max, lat_max), "clase",
                                          dem["transform"], dem["altitud"].shape, vacio=0)
    except Exception:   # red o servidor de WorldCover
        clase = None
        faltan.append("cobertura")
    return {"dem": dem, "dentro": dentro, "hand": hand, "clase": clase, "faltan": faltan}


@app.post("/api/parcelas/{id_parcela}/infraestructura/caminos")
async def calcular_infra_caminos(id_parcela: int, datos: repositorio_infra.EntradaCaminos,
                                 session: AsyncSession = Depends(obtener_sesion), usuario: dict = Depends(usuario_actual)):
    """Red de caminos de menor costo entre el acceso, la casa, los corrales, el estanque y los potreros: pendiente bajo 8 %,
    entre 8 y 12 % solo en tramos cortos y en zigzag sobre 12 %; esquiva lo anegable (HAND bajo 2 m), el arbolado, los cultivos
    y lo que el productor marque. Marca alcantarillas, cunetas, ripio por arcilla, meses sin paso y laderas de sombra, y
    cita la Ley 20.283 cuando la ruta cruza arbolado. Guarda el resultado."""
    parcela = await _parcela_autorizada(id_parcela, usuario, session)
    if not _perimetro_dibujado(parcela):
        raise HTTPException(status.HTTP_409_CONFLICT, "Dibuja el perímetro del predio antes de trazar caminos")
    perimetro = parcela["perimetro"]
    anillo = perimetro["coordinates"][0] if perimetro["type"] == "Polygon" else perimetro["coordinates"][0][0]
    lons, lats = [c[0] for c in anillo], [c[1] for c in anillo]
    try:
        grillas = await asyncio.to_thread(_leer_grillas_caminos, perimetro, float(parcela["hectareas"]),
                                          min(lons), min(lats), max(lons), max(lats))
    except Exception:   # red o servidor del DEM
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "El relieve no responde, intenta de nuevo en un rato")
    if grillas["dem"] is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "No hay relieve para este predio")
    dem = grillas["dem"]
    evitar = None
    if datos.evitar:
        poligonos = [{"type": "Polygon", "coordinates": [z.anillo]} for z in datos.evitar]
        evitar = ~rasterio_features.geometry_mask(poligonos, out_shape=dem["altitud"].shape, transform=dem["transform"],
                                                  all_touched=True)
    sitio = await leer_sitio(session, id_parcela)
    relieve = await _relieve_predio(session, parcela)
    lineas = (relieve["sistema_hidrico"].get("lineas") or []) if relieve and relieve["sistema_hidrico"].get("disponible") else []
    plan = await asyncio.to_thread(
        infra_caminos.planificar, z=dem["altitud"], dentro=grillas["dentro"], transform=dem["transform"], lat=parcela["lat"],
        hectareas=float(parcela["hectareas"]), puntos=[p.model_dump() for p in datos.puntos], hand=grillas["hand"],
        clase=grillas["clase"], evitar=evitar, arcilla_pct=sitio["arcilla_pct"],
        lluvia_mensual_mm=infra_caminos.lluvia_mensual_mediana(await leer_historia(session, id_parcela)), lineas=lineas)
    if plan.get("disponible"):
        plan["fuentes"] = {"relieve": "Copernicus GLO-30 (30 m)", "hand": "ASF HAND sobre GLO-30" if grillas["hand"] is not None else None,
                           "cobertura": "ESA WorldCover 2021 (10 m)" if grillas["clase"] is not None else None,
                           "suelo": "SoilGrids", "sin_leer": grillas["faltan"]}
        if grillas["faltan"]:
            for r in plan["rutas"]:
                r["confianza"] = "baja"
        await repositorio_infra.guardar_plan(session, id_parcela, SUBMODULO_CAMINOS, datos.model_dump(), plan)
    return plan


@app.get("/api/parcelas/{id_parcela}/infraestructura/caminos")
async def leer_infra_caminos(id_parcela: int, session: AsyncSession = Depends(obtener_sesion),
                             usuario: dict = Depends(usuario_actual)):
    """El ultimo plan de caminos del predio, o 404 si todavia no hay."""
    await _parcela_autorizada(id_parcela, usuario, session)
    guardado = await repositorio_infra.leer_plan(session, id_parcela, SUBMODULO_CAMINOS)
    if guardado is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Todavía no hay un plan de caminos")
    return guardado


LOTE_VIGILANCIA_SEMANAL = 3


@app.post("/api/parcelas/{id_parcela}/infraestructura/vigilancia/revisar", status_code=status.HTTP_202_ACCEPTED)
async def revisar_entorno(id_parcela: int, tareas: BackgroundTasks, session: AsyncSession = Depends(obtener_sesion),
                          usuario: dict = Depends(usuario_actual)):
    """Pide una revision del entorno del predio (cuenca aguas arriba, anillo de 500 m, franja hacia el viento dominante y
    fuego a 2 km) con Sentinel-1 y Sentinel-2. Tarda uno o dos minutos: responde 202 y el resultado se lee con GET. Haberla
    pedido una vez deja el predio en la revision semanal automatica. Una por predio cada 6 horas."""
    parcela = await _parcela_autorizada(id_parcela, usuario, session)
    if not _perimetro_dibujado(parcela):
        raise HTTPException(status.HTTP_409_CONFLICT, "Dibuja el perímetro del predio antes de vigilar su entorno")
    if not (os.environ.get("COPERNICUS_CLIENT_ID") and os.environ.get("COPERNICUS_CLIENT_SECRET")):
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "La vigilancia del entorno no está disponible por ahora")
    id_revision, motivo = await repositorio_vigilancia.iniciar(session, id_parcela, "usuario")
    if id_revision is None:
        raise HTTPException(status.HTTP_409_CONFLICT if motivo == "en_curso" else status.HTTP_429_TOO_MANY_REQUESTS,
                            "Ya hay una revisión en curso" if motivo == "en_curso"
                            else "Este predio se revisó hace menos de 6 horas")
    tareas.add_task(revision_entorno.revisar_predio, id_parcela, id_revision)
    return {"estado": "en_curso", "id_revision": id_revision}


@app.get("/api/parcelas/{id_parcela}/infraestructura/vigilancia")
async def leer_vigilancia(id_parcela: int, session: AsyncSession = Depends(obtener_sesion),
                          usuario: dict = Depends(usuario_actual)):
    """El estado de la ultima revision, el resultado de la ultima completa (zonas, cobertura, fuentes y limites) y los avisos."""
    await _parcela_autorizada(id_parcela, usuario, session)
    return await repositorio_vigilancia.leer(session, id_parcela)


@app.post("/api/parcelas/{id_parcela}/infraestructura/vigilancia/avisos/{id_aviso}/visto")
async def marcar_aviso_visto(id_parcela: int, id_aviso: int, session: AsyncSession = Depends(obtener_sesion),
                             usuario: dict = Depends(usuario_actual)):
    await _parcela_autorizada(id_parcela, usuario, session)
    if not await repositorio_vigilancia.marcar_visto(session, id_parcela, id_aviso):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Aviso no encontrado")
    return {"visto": True}


@app.post("/api/interno/vigilancia/semanal", status_code=status.HTTP_202_ACCEPTED)
async def vigilancia_semanal(request: Request, tareas: BackgroundTasks, session: AsyncSession = Depends(obtener_sesion)):
    """Para el cron de Railway (una vez por hora basta): revisa hasta 3 predios que llevan mas de 7 dias sin revision. Se
    autentica con el encabezado X-Cron-Token contra VIGILANCIA_CRON_TOKEN; sin esa variable queda cerrado."""
    esperado = os.environ.get("VIGILANCIA_CRON_TOKEN", "")
    recibido = request.headers.get("x-cron-token", "")
    if not esperado or not hmac.compare_digest(esperado.encode(), recibido.encode()):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No encontrado")
    iniciadas = []
    for id_parcela in await repositorio_vigilancia.pendientes_semanales(session, LOTE_VIGILANCIA_SEMANAL):
        id_revision, _ = await repositorio_vigilancia.iniciar(session, id_parcela, "semanal")
        if id_revision is not None:
            tareas.add_task(revision_entorno.revisar_predio, id_parcela, id_revision)
            iniciadas.append(id_parcela)
    return {"iniciadas": iniciadas}


SUBMODULO_ARBOLES = "arboles"
MARGEN_DOSEL_M = 500.0


def _leer_dosel_y_viento(perimetro: dict, lat: float, lon: float, hoy: date) -> dict:
    """Alturas del dosel de la caja del predio (con 500 m de margen: los arboles de afuera tambien abrigan) y el viento dominante.
    Bloqueante: va en un hilo. El viento es opcional; sin el no hay cortinas nuevas ni proteccion."""
    anillo = perimetro["coordinates"][0]
    lons, lats = [c[0] for c in anillo], [c[1] for c in anillo]
    dlat = MARGEN_DOSEL_M / 110_540
    dlon = MARGEN_DOSEL_M / (111_320 * math.cos(math.radians(lat)))
    dosel = cliente_canopy.leer_alturas(min(lons) - dlon, min(lats) - dlat, max(lons) + dlon, max(lats) + dlat)
    if dosel is None:
        return {"dosel": None}
    poligono = {"type": "Polygon", "coordinates": [[list(cliente_canopy.a_mercator(c[0], c[1])) for c in anillo]]}
    predio = ~rasterio_features.geometry_mask([poligono], out_shape=dosel["altura"].shape, transform=dosel["transform"], all_touched=True)
    viento = None
    try:
        v = cliente_power.consultar_viento(round(lat, 2), round(lon, 2), (hoy - timedelta(days=365)).isoformat(),
                                           (hoy - timedelta(days=2)).isoformat())
        viento = infra_vigilancia.viento_dominante(v["dir"].to_numpy(), v["vel"].to_numpy())
    except Exception:   # servidor de POWER
        pass
    return {"dosel": dosel, "predio": predio, "viento": viento}


@app.post("/api/parcelas/{id_parcela}/infraestructura/arboles")
async def calcular_infra_arboles(id_parcela: int, datos: repositorio_infra.EntradaArboles,
                                 session: AsyncSession = Depends(obtener_sesion), usuario: dict = Depends(usuario_actual)):
    """Arboles del predio con el dosel de Meta/WRI (1 m): cortinas existentes y sus huecos, zona protegida de 10 a 15 alturas a
    sotavento, cortinas nuevas perpendiculares al viento dominante, sombra para el ganado a las 14:00 del 15 de enero (3,5 a 5 m2
    por vaca) y donde forestar. Las especies quedan pendientes de la tabla de INFOR. Guarda el resultado."""
    parcela = await _parcela_autorizada(id_parcela, usuario, session)
    if not _perimetro_dibujado(parcela):
        raise HTTPException(status.HTTP_409_CONFLICT, "Dibuja el perímetro del predio antes de planificar los árboles")
    perimetro = parcela["perimetro"]
    if perimetro["type"] != "Polygon":
        raise HTTPException(status.HTTP_409_CONFLICT, "El predio debe ser un solo polígono")
    try:
        leido = await asyncio.to_thread(_leer_dosel_y_viento, perimetro, parcela["lat"], parcela["lon"], hoy_local())
    except Exception:   # servidor de las alturas
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Las alturas del dosel no responden, intenta de nuevo en un rato")
    if leido["dosel"] is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "No hay alturas del dosel para este predio")
    dosel, predio = leido["dosel"], leido["predio"]
    punto = None
    if datos.punto_animales is not None:
        x, y = cliente_canopy.a_mercator(datos.punto_animales.lon, datos.punto_animales.lat)
        t = dosel["transform"]
        fila, col = int((y - t.f) / t.e), int((x - t.c) / t.a)
        if not (0 <= fila < predio.shape[0] and 0 <= col < predio.shape[1] and predio[fila, col]):
            raise HTTPException(422, "El punto de los animales debe estar dentro del predio")
        punto = (fila, col)
    plan = await asyncio.to_thread(
        infra_arboles.planificar, h=dosel["altura"], celda_m=dosel["celda_m"], predio=predio, transform=dosel["transform"],
        lat=parcela["lat"], lon=parcela["lon"], viento=leido["viento"], altura_objetivo_m=datos.altura_objetivo_m,
        vacas=datos.vacas, punto_animales=punto)
    if plan.get("disponible"):
        plan["fuentes"] = {"dosel": "Meta / WRI Canopy Height (1 m, Tolan et al. 2023)",
                           "viento": "NASA POWER (MERRA-2)" if leido["viento"] else None, "sol": "NOAA, fórmulas de Spencer"}
        await repositorio_infra.guardar_plan(session, id_parcela, SUBMODULO_ARBOLES, datos.model_dump(), plan)
    return plan


@app.get("/api/parcelas/{id_parcela}/infraestructura/arboles")
async def leer_infra_arboles(id_parcela: int, session: AsyncSession = Depends(obtener_sesion),
                             usuario: dict = Depends(usuario_actual)):
    """El ultimo plan de arboles del predio, o 404 si todavia no hay."""
    await _parcela_autorizada(id_parcela, usuario, session)
    guardado = await repositorio_infra.leer_plan(session, id_parcela, SUBMODULO_ARBOLES)
    if guardado is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Todavía no hay un plan de árboles")
    return guardado


AÑOS_VIENTO_ESCENA = 3            # tres anos de viento diario: unos 90 dias por mes, para que el dominante de cada mes no sea el de un ano raro
VIGENCIA_ESCENA_S = 24 * 3600
_escenas: dict[tuple, tuple[float, dict]] = {}


def _leer_escena(perimetro: dict, lat: float, lon: float, hoy: date) -> dict:
    """Relieve (GLO-30), dosel (Meta/WRI) y viento de cada mes (POWER) de la caja del predio. Bloqueante: va en un hilo. Sin
    dosel la escena sale sin arboles; sin viento, sin lineas de viento: solo el relieve es indispensable."""
    anillo = perimetro["coordinates"][0]
    lon_min, lat_min, lon_max, lat_max, _, _ = escena_3d.caja_lonlat(anillo)
    relieve = cliente_dem.leer_relieve(lon_min, lat_min, lon_max, lat_max)
    try:
        dosel = cliente_canopy.leer_alturas(lon_min, lat_min, lon_max, lat_max)
    except Exception:   # servidor de las alturas del dosel
        dosel = None
    viento = None
    try:
        v = cliente_power.consultar_viento(round(lat, 2), round(lon, 2), (hoy - timedelta(days=365 * AÑOS_VIENTO_ESCENA)).isoformat(),
                                           (hoy - timedelta(days=2)).isoformat())
        viento = escena_3d.viento_mensual(v.index, v["dir"].to_numpy(), v["vel"].to_numpy())
    except Exception:   # servidor de POWER
        pass
    return escena_3d.armar(anillo=anillo, relieve=relieve, dosel=dosel, viento_por_mes=viento)


@app.get("/api/parcelas/{id_parcela}/escena-3d")
async def escena_predio(id_parcela: int, session: AsyncSession = Depends(obtener_sesion), usuario: dict = Depends(usuario_actual)):
    """El terreno del predio para la vista 3D de sol, viento y sombras: relieve, altura de los arboles y viento dominante de cada
    mes, en metros locales. El sol, las sombras y el abrigo los calcula el navegador. Se guarda un dia en memoria."""
    parcela = await _parcela_autorizada(id_parcela, usuario, session)
    if not _perimetro_dibujado(parcela):
        raise HTTPException(status.HTTP_409_CONFLICT, "Dibuja el perímetro del predio antes de ver el terreno en 3D")
    perimetro = parcela["perimetro"]
    if perimetro["type"] != "Polygon":
        raise HTTPException(status.HTTP_409_CONFLICT, "El predio debe ser un solo polígono")
    clave = (id_parcela, json.dumps(perimetro["coordinates"]))
    guardada = _escenas.get(clave)
    if guardada and time.time() - guardada[0] < VIGENCIA_ESCENA_S:
        escena = guardada[1]
    else:
        try:
            escena = await asyncio.to_thread(_leer_escena, perimetro, parcela["lat"], parcela["lon"], hoy_local())
        except Exception:   # servidor del relieve
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "El relieve no responde, intenta de nuevo en un rato")
        if not escena.get("disponible"):
            return escena
        escena["fuentes"] = {"relieve": "Copernicus DEM GLO-30", "dosel": "Meta / WRI Canopy Height (1 m, Tolan et al. 2023)",
                             "viento": "NASA POWER (MERRA-2)" if escena["viento_mensual"] else None, "sol": "NOAA, fórmulas de Spencer"}
        _escenas[clave] = (time.time(), escena)
    # La energia se recalcula en cada pedido: depende del plan de energia, que puede cambiar dentro del dia.
    kwp, kwh_kwp = await _energia_del_predio(session, id_parcela)
    energia = await asyncio.to_thread(energia_predio.planificar, escena=escena, lat=parcela["lat"], lon=parcela["lon"],
                                      kwp=kwp, kwh_por_kwp_ano=kwh_kwp)
    return {**escena, "energia": energia}


async def _energia_del_predio(session: AsyncSession, id_parcela: int) -> tuple[float | None, float | None]:
    """kWp y kWh por kWp al ano del plan de energia guardado; sin plan, solo los kWh por kWp desde el GHI del sitio."""
    plan = await repositorio_infra.leer_plan(session, id_parcela, SUBMODULO_ENERGIA)
    fv = ((plan or {}).get("resultado") or {}).get("fotovoltaica") or {}
    if fv.get("kwp_total"):
        return float(fv["kwp_total"]), fv.get("kwh_por_kwp_ano")
    try:
        sitio = await leer_sitio(session, id_parcela)
    except Exception:   # sin datos del sitio todavia
        return None, None
    return None, energia_predio.kwh_por_kwp_ano(sitio.get("ghi_mensual"))


@app.post("/api/parcelas/{id_parcela}/pastoreo")
async def pastoreo(id_parcela: int, datos: RebanoPastoreo, session: AsyncSession = Depends(obtener_sesion),
                   usuario: dict = Depends(usuario_actual)):
    """Plan de pastoreo rotativo de un rebano: UA, potreros (cuantos y de que tamano), dias de ocupacion y descanso,
    pasto disponible por NDVI (Sentinel-2/HLS, con radar Sentinel-1 donde hubo nubes) y agua de bebida. No guarda
    nada: es un calculo. Sobre el techo de la v1 (60 UA o 50 ha) calcula igual y avisa."""
    parcela = await _parcela_autorizada(id_parcela, usuario, session)
    hoy = hoy_local(parcela["lon"])
    reglas = await _reglas_ganado(session)
    superficie = datos.superficie_ha or parcela.get("hectareas")
    if not superficie:
        raise HTTPException(status.HTTP_409_CONFLICT, "Falta la superficie de pastoreo")
    cabezas = {t: getattr(datos, t) for t in motor_pastoreo.TIPOS_ANIMAL}

    opticos = [{"fecha": o["fecha"], "ndvi": o["ndvi"]} for o in await leer_ndvi(session, id_parcela, hoy - timedelta(days=90))]
    radar = [{"fecha": f["periodo_inicio"] + (f["periodo_fin"] - f["periodo_inicio"]) / 2, "vv": f["valor"]}
             for f in (await session.execute(text(
                 "SELECT periodo_inicio, periodo_fin, valor FROM cache_consulta_grilla WHERE id_parcela = :id "
                 "AND capa = 'sentinel1_vv' AND valor IS NOT NULL AND periodo_inicio >= :desde ORDER BY periodo_inicio"),
                 {"id": id_parcela, "desde": hoy - timedelta(days=90)})).mappings().all()]
    serie = motor_pastoreo.serie_ndvi(opticos, radar)
    reciente = [p for p in serie if (pd.Timestamp(hoy) - p["fecha"]).days <= 20]
    pasto = motor_pastoreo.pasto_por_ndvi(reciente[-1]["ndvi"], reglas) if reciente else None

    ks_pasado = ks_proximo = 1.0
    tmedia = None
    clima = await leer_clima_diario(session, id_parcela, hoy - timedelta(days=60))
    if clima is not None:
        clima = clima[clima["horizonte"] != "estimado"]
        numerico = clima[["tmin", "tmax", "lluvia"]].astype(float).dropna()
        if len(numerico):
            awc = await _awc_parcela(session, id_parcela) or catalogo_especies.AWC_POR_DEFECTO_MM
            et0 = et0_hargreaves(numerico, parcela["lat"]) * factores_et0(await leer_factores_et0(session, id_parcela),
                                                                         numerico.index)
            # Ks del perfil: la extraccion cae linealmente bajo la mitad del agua aprovechable (motor_estres.balance_agua).
            ks = (balance_agua(numerico, parcela["lat"], awc, et0=et0)["agua"] / 0.5).clip(upper=1.0)
            pasado, futuro = ks[ks.index < pd.Timestamp(hoy)], ks[ks.index >= pd.Timestamp(hoy)]
            ks_pasado = float(pasado.tail(30).mean()) if len(pasado) else 1.0
            ks_proximo = float(futuro.mean()) if len(futuro) else ks_pasado
            proximos = numerico[numerico.index >= pd.Timestamp(hoy)]
            base_t = proximos if len(proximos) else numerico.tail(7)
            tmedia = float(((base_t["tmin"] + base_t["tmax"]) / 2).mean())
    tasa = motor_pastoreo.tasa_crecimiento(serie, hoy, tmedia, ks_pasado, ks_proximo, reglas)
    plan = motor_pastoreo.plan_pastoreo(cabezas, float(superficie), pasto, tasa["tasa"], reglas, datos.ocupacion_dias)
    return {"id_parcela": id_parcela, "hoy": hoy.isoformat(), "predio": _predio_leido(parcela), **plan,
            "crecimiento": {**tasa, "ks_pasado": round(ks_pasado, 2), "ks_proximo": round(ks_proximo, 2)},
            "ndvi": [{"fecha": p["fecha"].date().isoformat(), "ndvi": round(p["ndvi"], 3), "fuente": p["fuente"]}
                     for p in serie]}


# ---------------------------------------------------------------- fuentes nuevas (extension
# post-MVP: Copernicus + Explorador Solar, ver plan) -- solo admin, es ingesta/diagnostico,
# no algo que un agricultor consulte directo. No reemplazan la Fase 5 completa (POWER +
# AppEEARS orquestados) -- son las dos fuentes nuevas evaluadas, cada una verificada por
# separado contra services/cliente_solar.py y services/cliente_copernicus.py.

@app.post("/api/admin/parcelas/{id_parcela}/ingesta/solar")
async def ingesta_solar(id_parcela: int, session: AsyncSession = Depends(obtener_sesion),
                         _admin: dict = Depends(requerir_admin)):
    centroide = (await session.execute(
        text("SELECT ST_Y(ST_Centroid(geometria)) AS lat, ST_X(ST_Centroid(geometria)) AS lon "
             "FROM parcela WHERE id = :id"), {"id": id_parcela},
    )).mappings().first()
    if not centroide:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Predio no existe")
    lat, lon = centroide["lat"], centroide["lon"]

    if not await asyncio.to_thread(cliente_solar.disponibilidad, lat, lon):
        for capa in ("explorador_solar_ghi", "explorador_solar_dni", "explorador_solar_difh"):
            await guardar_consulta_grilla(session, id_parcela, capa, date(2004, 1, 1), date(2016, 12, 31),
                                           None, "1km", "explorador_solar_v1", "sin_dato")
        return {"disponible": False, "parcela": id_parcela, "lat": lat, "lon": lon}

    datos = await asyncio.to_thread(cliente_solar.consultar_vista_rapida, lat, lon)
    periodo_inicio, periodo_fin = date(2004, 1, 1), date(2016, 12, 31)  # periodo real de la climatologia
    guardado = {}
    for capa, valor in (("explorador_solar_ghi", datos["ghi_kwh_m2_dia"]),
                         ("explorador_solar_dni", datos["dni_kwh_m2_dia"]),
                         ("explorador_solar_difh", datos["difh_kwh_m2_dia"])):
        await guardar_consulta_grilla(session, id_parcela, capa, periodo_inicio, periodo_fin,
                                       valor, "1km", "explorador_solar_v1", "completa")
        guardado[capa] = valor
    return {"disponible": True, "parcela": id_parcela, "lat": lat, "lon": lon,
            "guardado_en_cache_consulta_grilla": guardado, "datos_completos": datos}


@app.post("/api/admin/parcelas/{id_parcela}/ingesta/suelo")
async def ingesta_suelo(id_parcela: int, session: AsyncSession = Depends(obtener_sesion),
                         _admin: dict = Depends(requerir_admin)):
    """CLSoilMaps -- agua disponible total (0-200cm). La primera llamada en un
    despliegue nuevo tarda ~20 min (extrae 328MB comprimidos del zip remoto de Zenodo,
    ver cliente_clsoilmaps.py); las siguientes son instantaneas (archivo ya en cache)."""
    centroide = (await session.execute(
        text("SELECT ST_Y(ST_Centroid(geometria)) AS lat, ST_X(ST_Centroid(geometria)) AS lon "
             "FROM parcela WHERE id = :id"), {"id": id_parcela},
    )).mappings().first()
    if not centroide:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Predio no existe")
    lat, lon = centroide["lat"], centroide["lon"]

    os.makedirs(_CACHE_CLSOILMAPS, exist_ok=True)
    destino = os.path.join(_CACHE_CLSOILMAPS, "Total_AWC_0_200cm.tif")
    async with ingesta_predio._candado_clsoilmaps:    # el mismo candado que la ingesta: una sola extraccion de 328 MB a la vez
        archivo = await asyncio.to_thread(cliente_clsoilmaps.extraer_archivo, _CLSOILMAPS_ARCHIVO_INTERNO, destino)
    valor = await asyncio.to_thread(cliente_clsoilmaps.leer_valor_punto, archivo, lat, lon)

    # Sin dimension temporal real (mapa estatico) -- se usa el periodo de publicacion
    # (Zenodo, dic-2022) como marca, igual que el 2004-2016 del Explorador Solar.
    await guardar_consulta_grilla(session, id_parcela, "clsoilmaps_awc_total_mm",
                                   date(2022, 1, 1), date(2022, 12, 31), valor,
                                   "100m", "CLSoilMaps_v1", "sin_dato" if valor is None else "completa")
    return {"parcela": id_parcela, "lat": lat, "lon": lon, "agua_disponible_total_mm": valor}


@app.post("/api/admin/parcelas/{id_parcela}/ingesta/suelo_quimico")
async def ingesta_suelo_quimico(id_parcela: int, session: AsyncSession = Depends(obtener_sesion),
                                 _admin: dict = Depends(requerir_admin)):
    """SoilGrids (ISRIC) -- pH, textura, carbono organico. Complementa a CLSoilMaps
    (/ingesta/suelo), que no tiene pH -- ver cliente_soilgrids.py. Sin dimension temporal
    (mapa estatico, igual tratamiento que CLSoilMaps/Explorador Solar)."""
    centroide = (await session.execute(
        text("SELECT ST_Y(ST_Centroid(geometria)) AS lat, ST_X(ST_Centroid(geometria)) AS lon "
             "FROM parcela WHERE id = :id"), {"id": id_parcela},
    )).mappings().first()
    if not centroide:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Predio no existe")
    lat, lon = centroide["lat"], centroide["lon"]

    datos = await asyncio.to_thread(cliente_soilgrids.consultar_suelo, lat, lon)
    periodo_inicio, periodo_fin = date(2020, 1, 1), date(2020, 12, 31)  # version de SoilGrids v2.0 (2020)
    guardado = {}
    for capa, valor in (("soilgrids_ph", datos["ph"]), ("soilgrids_arcilla_pct", datos["arcilla_pct"]),
                         ("soilgrids_arena_pct", datos["arena_pct"]), ("soilgrids_limo_pct", datos["limo_pct"]),
                         ("soilgrids_carbono_organico_g_kg", datos["carbono_organico_g_kg"])):
        await guardar_consulta_grilla(session, id_parcela, capa, periodo_inicio, periodo_fin, valor,
                                       "250m", "SoilGrids_v2.0", "sin_dato" if valor is None else "completa")
        guardado[capa] = valor
    return {"parcela": id_parcela, "lat": lat, "lon": lon, "guardado_en_cache_consulta_grilla": guardado}


@app.post("/api/admin/parcelas/{id_parcela}/ingesta/incendios")
async def ingesta_incendios(id_parcela: int, dias: int = Query(5, ge=1, le=5), radio_grados: float = Query(0.1, gt=0, le=1),
                             session: AsyncSession = Depends(obtener_sesion),
                             _admin: dict = Depends(requerir_admin)):
    """NASA FIRMS -- focos de calor reales (VIIRS). Necesita FIRMS_MAP_KEY en el entorno
    (clave gratuita por email, ver cliente_firms.py). dias: 1-5 (limite real de la API
    para productos _NRT). radio_grados: medio lado del cuadrado alrededor del predio
    -- un foco de incendio es un evento regional, no tiene sentido pedir solo el centroide
    como las demas fuentes puntuales."""
    map_key = os.environ.get("FIRMS_MAP_KEY")
    if not map_key:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Falta FIRMS_MAP_KEY en el entorno")

    centroide = (await session.execute(
        text("SELECT ST_Y(ST_Centroid(geometria)) AS lat, ST_X(ST_Centroid(geometria)) AS lon "
             "FROM parcela WHERE id = :id"), {"id": id_parcela},
    )).mappings().first()
    if not centroide:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Predio no existe")
    lat, lon = centroide["lat"], centroide["lon"]
    bbox = (lon - radio_grados, lat - radio_grados, lon + radio_grados, lat + radio_grados)

    try:
        focos = await asyncio.to_thread(cliente_firms.consultar_focos, map_key, bbox, dias=dias)
    except cliente_firms.ErrorFirms as error:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(error))
    hoy = hoy_local()
    desde = hoy - timedelta(days=dias - 1)
    frp_max = float(focos["frp"].max()) if len(focos) else None
    await guardar_consulta_grilla(session, id_parcela, "firms_focos_detectados", desde, hoy,
                                   float(len(focos)), "375m_VIIRS", "VIIRS_NOAA20_NRT", "completa")
    await guardar_consulta_grilla(session, id_parcela, "firms_frp_max", desde, hoy,
                                   frp_max, "375m_VIIRS", "VIIRS_NOAA20_NRT",
                                   "sin_dato" if frp_max is None else "completa")
    return {"parcela": id_parcela, "bbox": bbox, "dias": dias, "focos_detectados": len(focos),
            "frp_maximo": frp_max, "detalle": focos.to_dict("records")}


@app.get("/api/admin/parcelas/{id_parcela}/idoneidad")
async def idoneidad_parcela(id_parcela: int, especies: str | None = None, limite: int = 50,
                             session: AsyncSession = Depends(obtener_sesion),
                             _admin: dict = Depends(requerir_admin)):
    """catalogo_especies.calcular_idoneidad() real -- pH real (SoilGrids), agua
    disponible real (CLSoilMaps), y la serie DIARIA real de clima (hoy CR2MET) para
    correr la simulacion real por fase en las especies que ya tienen perfil fenologico
    (ver _idoneidad_simulada en catalogo_especies.py) -- no solo el promedio ciego de
    tmin/tmax, que es lo unico que se podia hacer antes de esto. `especies`: lista
    separada por coma, cada entrada 'especie' o 'especie:variedad_local' (ej.
    'papa,solanum_tuberosum:yagana') -- BUG REAL corregido: antes esto siempre consultaba
    la fila generica (variedad_local NULL), sin forma de pedir una variedad especifica
    aunque requisitos_especie/regla_dano_especie si tienen esa columna.

    Sin `especies`: BUG REAL corregido, otro -- antes el default (3 nombres a mano) era
    lo UNICO que se podia evaluar sin que alguien ya supiera de antemano el nombre
    cientifico exacto a escribir; las 2068 especies de EcoCrop quedaban invisibles para
    cualquier consulta real. Ahora recorre el catalogo real via
    `repo.listar_especies()` -- `limite` (default 50) por el costo real de evaluar cada
    una (una consulta a Postgres por especie, no instantaneo sobre 2071 filas); pasar
    `limite=0` corre el catalogo completo, mas lento pero sin tope."""
    centroide = (await session.execute(
        text("SELECT ST_Y(ST_Centroid(geometria)) AS lat FROM parcela WHERE id = :id"), {"id": id_parcela},
    )).mappings().first()
    if not centroide:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Predio no existe")
    lat = centroide["lat"]

    # Lista explicita de capas por variable -- BUG REAL corregido: antes era
    # `capa LIKE '%tmin%'`/`'%tmax%'`, que promediaria en silencio cualquier capa futura
    # que tuviera esa substring en el nombre, sin que quien llama se entere. Agregar una
    # fuente nueva de temperatura significa agregarla aca explicito, a proposito.
    CAPAS_TMIN = ("cr2met_tmin",)
    CAPAS_TMAX = ("cr2met_tmax",)
    fila = (await session.execute(text("""
        SELECT
          avg(valor) FILTER (WHERE capa = 'soilgrids_ph') AS ph,
          avg(valor) FILTER (WHERE capa = 'clsoilmaps_awc_total_mm') AS awc_mm,
          avg(valor) FILTER (WHERE capa = ANY(:capas_tmin)) AS tmin,
          avg(valor) FILTER (WHERE capa = ANY(:capas_tmax)) AS tmax
        FROM cache_consulta_grilla WHERE id_parcela = :id
    """), {"id": id_parcela, "capas_tmin": list(CAPAS_TMIN), "capas_tmax": list(CAPAS_TMAX)})).mappings().first()
    if fila is None or all(v is None for v in fila.values()):
        raise HTTPException(status.HTTP_404_NOT_FOUND,
                             "Predio sin datos en cache_consulta_grilla todavia -- correr las ingestas primero")
    sitio = dict(fila)

    filas_clima = (await session.execute(text("""
        SELECT periodo_inicio AS fecha, capa, valor FROM cache_consulta_grilla
        WHERE id_parcela = :id AND capa IN ('cr2met_tmin', 'cr2met_tmax', 'cr2met_lluvia')
        ORDER BY periodo_inicio
    """), {"id": id_parcela})).mappings().all()
    clima = None
    if filas_clima:
        import pandas as pd
        df = pd.DataFrame(filas_clima)
        clima = df.pivot(index="fecha", columns="capa", values="valor")
        clima.index = pd.to_datetime(clima.index)
        clima = clima.rename(columns={"cr2met_tmin": "tmin", "cr2met_tmax": "tmax", "cr2met_lluvia": "lluvia"})

    repo = RepositorioPostgres(session)
    if especies is None:
        lista_especies = await repo.listar_especies()
        if limite > 0:
            lista_especies = lista_especies[:limite]
    else:
        lista_especies = []
        for entrada in especies.split(","):
            if ":" in entrada:
                especie, variedad = entrada.split(":", 1)
            else:
                especie, variedad = entrada, None
            lista_especies.append((especie.strip(), variedad.strip() if variedad else None))

    resultado = await catalogo_especies.calcular_idoneidad(sitio, lista_especies, repo, clima=clima, lat=lat)
    return {"parcela": id_parcela, "sitio": sitio, "especies_evaluadas": len(lista_especies),
            "clima_dias_reales_usados": len(clima) if clima is not None else 0, "idoneidad": resultado}


@app.post("/api/admin/parcelas/{id_parcela}/ingesta/appeears")
async def ingesta_appeears(id_parcela: int, dias: int = 60, session: AsyncSession = Depends(obtener_sesion),
                            _admin: dict = Depends(requerir_admin)):
    """Landsat (HLS, reflectancia + NDVI/NDMI, filtrado por nube real), SMAP (humedad de
    suelo superficial) y ECOSTRESS (temperatura de superficie, estres termico) -- las tres
    tareas 'point' se piden primero y se esperan despues, no una por una, para no sumar
    los minutos de las tres en serie. Necesita EARTHDATA_USUARIO/EARTHDATA_CLAVE en el
    entorno (cuenta real de Earthdata Login -- ver Fase 4: el login debe ser por
    usuario/clave reales, no por email ni por el token de usuario de EDL, que no
    funciona federado contra esta API)."""
    usuario, clave = os.environ.get("EARTHDATA_USUARIO"), os.environ.get("EARTHDATA_CLAVE")
    if not usuario or not clave:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Faltan EARTHDATA_USUARIO/EARTHDATA_CLAVE en el entorno")

    centroide = (await session.execute(
        text("SELECT ST_Y(ST_Centroid(geometria)) AS lat, ST_X(ST_Centroid(geometria)) AS lon "
             "FROM parcela WHERE id = :id"), {"id": id_parcela},
    )).mappings().first()
    if not centroide:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Predio no existe")
    lat, lon = centroide["lat"], centroide["lon"]

    token = cliente_appeears.iniciar_sesion(usuario, clave)
    os.makedirs(_CACHE_APPEEARS, exist_ok=True)
    punto = [{"latitude": lat, "longitude": lon, "id": f"parcela_{id_parcela}", "category": "parcela"}]
    hoy, desde = hoy_local(), hoy_local() - timedelta(days=dias)
    rango = (desde.strftime("%m-%d-%Y"), hoy.strftime("%m-%d-%Y"))

    # Las cuatro se piden de entrada -- corren en paralelo del lado de AppEEARS, esperar
    # una antes de pedir la siguiente desperdiciaria los minutos de cola de cada una.
    # Landsat pide B02/B07 ademas de B04/B05/B06 -- las necesitan EVI/SAVI/NBR/BSI y los
    # indices minerales (arcillas/oxidos de hierro), ver calcular_indices_opticos().
    tareas = {
        "landsat": cliente_appeears.solicitar_extraccion_multicapa(
            token, f"mogewe_p{id_parcela}_landsat",
            [("HLSL30.020", "B02"), ("HLSL30.020", "B04"), ("HLSL30.020", "B05"),
             ("HLSL30.020", "B06"), ("HLSL30.020", "B07"), ("HLSL30.020", "Fmask")],
            punto, *rango),
        "smap": cliente_appeears.solicitar_extraccion_puntual(
            token, f"mogewe_p{id_parcela}_smap", "SPL4SMGP.008", "Geophysical_Data_sm_surface", punto, *rango),
        "ecostress": cliente_appeears.solicitar_extraccion_puntual(
            token, f"mogewe_p{id_parcela}_ecostress", "ECO_L2_LSTE.002", "LST", punto, *rango),
        # LST propio de Landsat (TIRS), distinto del de ECOSTRESS -- misma variable fisica,
        # dos sensores/resoluciones distintas (30m vs 70m), ver clasificacion NASA/USGS
        # que trajo el usuario. ST_B10 viene en Kelvin ya escalado por AppEEARS (verificar
        # igual contra el valor real antes de usarlo para decidir algo).
        "landsat_lst": cliente_appeears.solicitar_extraccion_puntual(
            token, f"mogewe_p{id_parcela}_landsat_lst", "L08_ST.002", "ST_B10", punto, *rango),
    }

    resultados, filas_escritas = {}, 0
    for nombre, task_id in tareas.items():
        destino = os.path.join(_CACHE_APPEEARS, f"p{id_parcela}_{nombre}.csv")
        archivo = cliente_appeears.esperar_y_descargar(token, task_id, destino, intervalo_s=15, max_intentos=40)
        if archivo is None:
            resultados[nombre] = {"estado": "no_disponible"}
            continue
        import pandas as pd
        df = pd.read_csv(archivo)

        if nombre == "landsat":
            df = cliente_appeears.filtrar_nubes_hls(df, "HLSL30_020_Fmask")
            if df.empty:
                resultados[nombre] = {"dias_sin_nube": 0}
                continue
            indices = cliente_appeears.calcular_indices_opticos(df, "HLSL30.020")
            capas_indices = ("ndvi", "ndmi", "evi", "savi", "nbr", "bsi", "arcilla_ratio", "oxido_hierro_ratio")
            for _, fila in indices.iterrows():
                dia = date.fromisoformat(fila["Date"])
                for capa in capas_indices:
                    await guardar_consulta_grilla(session, id_parcela, f"landsat_{capa}", dia, dia,
                                                   float(fila[capa]), "30m", "HLSL30.020", "completa")
                    filas_escritas += 1
            resultados[nombre] = {"dias_sin_nube": len(df),
                                   **{f"{c}_ultimo": float(indices.iloc[-1][c]) for c in capas_indices}}

        elif nombre == "landsat_lst":
            col = cliente_appeears.nombre_columna_valor("L08_ST.002", "ST_B10")
            for _, fila in df.iterrows():
                dia = date.fromisoformat(str(fila["Date"])[:10])
                await guardar_consulta_grilla(session, id_parcela, "landsat_lst_kelvin", dia, dia,
                                               float(fila[col]), "30m", "L08_ST.002", "completa")
                filas_escritas += 1
            resultados[nombre] = {"pases": len(df)}

        elif nombre == "smap":
            col = cliente_appeears.nombre_columna_valor("SPL4SMGP.008", "Geophysical_Data_sm_surface")
            df["dia"] = df["Date"].str[:10]
            diario = df.groupby("dia")[col].mean()
            for dia_str, valor in diario.items():
                dia = date.fromisoformat(dia_str)
                await guardar_consulta_grilla(session, id_parcela, "smap_humedad_superficial", dia, dia,
                                               float(valor), "9km", "SPL4SMGP.008", "completa")
                filas_escritas += 1
            resultados[nombre] = {"dias": len(diario), "humedad_promedio": float(diario.mean())}

        elif nombre == "ecostress":
            col = cliente_appeears.nombre_columna_valor("ECO_L2_LSTE.002", "LST")
            for _, fila in df.iterrows():
                dia = date.fromisoformat(str(fila["Date"])[:10])
                await guardar_consulta_grilla(session, id_parcela, "ecostress_lst", dia, dia,
                                               float(fila[col]), "70m", "ECO_L2_LSTE.002", "completa")
                filas_escritas += 1
            resultados[nombre] = {"pases": len(df)}

    return {"parcela": id_parcela, "lat": lat, "lon": lon, "filas_escritas_en_cache": filas_escritas,
            "resultados": resultados}


@app.get("/api/admin/copernicus/sentinel2/disponibilidad")
async def disponibilidad_sentinel2(lat: float, lon: float, dias: int = 30, nube_max: float = 30.0,
                                    _admin: dict = Depends(requerir_admin)):
    hoy = hoy_local()
    desde = date.fromordinal(hoy.toordinal() - dias)
    escenas = cliente_copernicus.buscar_sentinel2(lat, lon, desde.isoformat(), hoy.isoformat(), nube_max=nube_max)
    return {"lat": lat, "lon": lon, "desde": desde.isoformat(), "hasta": hoy.isoformat(),
            "nube_max_pct": nube_max, "escenas_encontradas": len(escenas), "escenas": escenas}


@app.get("/api/admin/copernicus/sentinel1/disponibilidad")
async def disponibilidad_sentinel1(lat: float, lon: float, dias: int = 14,
                                    _admin: dict = Depends(requerir_admin)):
    hoy = hoy_local()
    desde = date.fromordinal(hoy.toordinal() - dias)
    escenas = cliente_copernicus.buscar_sentinel1(lat, lon, desde.isoformat(), hoy.isoformat())
    return {"lat": lat, "lon": lon, "desde": desde.isoformat(), "hasta": hoy.isoformat(),
            "escenas_encontradas": len(escenas), "escenas": escenas}


@app.post("/api/admin/parcelas/{id_parcela}/ingesta/cr2met")
async def ingesta_cr2met(id_parcela: int, dias: int = 90, session: AsyncSession = Depends(obtener_sesion),
                          _admin: dict = Depends(requerir_admin)):
    """Un dia de clima = una fila (mismo patron que POWER/AppEEARS, ver comentario en
    database/schema.sql sobre cache_consulta_grilla) -- no un solo valor agregado."""
    centroide = (await session.execute(
        text("SELECT ST_Y(ST_Centroid(geometria)) AS lat, ST_X(ST_Centroid(geometria)) AS lon "
             "FROM parcela WHERE id = :id"), {"id": id_parcela},
    )).mappings().first()
    if not centroide:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Predio no existe")
    lat, lon = centroide["lat"], centroide["lon"]

    hoy = hoy_local()
    desde = hoy - timedelta(days=dias)
    clima = await asyncio.to_thread(
        cliente_cr2met.consultar_cr2met, lat, lon, desde.isoformat(), hoy.isoformat(), _CACHE_CR2MET)

    filas_escritas = 0
    for fecha, fila in clima.iterrows():
        dia = fecha.date()
        for capa, valor in (("cr2met_tmin", fila["tmin"]), ("cr2met_tmax", fila["tmax"]),
                             ("cr2met_lluvia", fila["lluvia"])):
            if valor != valor:  # NaN real (dia todavia sin dato por la latencia del NRT)
                continue
            await guardar_consulta_grilla(session, id_parcela, capa, dia, dia,
                                           float(valor), "0.05deg_~5km", "cr2met_v2.5_nrt", "completa")
            filas_escritas += 1
    return {"parcela": id_parcela, "lat": lat, "lon": lon, "dias_con_dato": len(clima),
            "filas_escritas_en_cache": filas_escritas, "ultimo_dia_real": str(clima.index.max().date())}


@app.post("/api/admin/parcelas/{id_parcela}/ingesta/copernicus")
async def ingesta_copernicus(id_parcela: int, dias: int = 30, intervalo_dias: int = 10,
                              session: AsyncSession = Depends(obtener_sesion),
                              _admin: dict = Depends(requerir_admin)):
    """NDVI (Sentinel-2, enmascarado por nubes) + backscatter VV (Sentinel-1, sin nubes)
    via Statistical API -- necesita COPERNICUS_CLIENT_ID/COPERNICUS_CLIENT_SECRET en el
    entorno (OAuth client de dataspace.copernicus.eu, no el usuario/clave de la cuenta)."""
    client_id, client_secret = os.environ.get("COPERNICUS_CLIENT_ID"), os.environ.get("COPERNICUS_CLIENT_SECRET")
    if not client_id or not client_secret:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE,
                             "Faltan COPERNICUS_CLIENT_ID/COPERNICUS_CLIENT_SECRET en el entorno")

    fila_parcela = (await session.execute(
        text("SELECT ST_XMin(geometria) AS xmin, ST_YMin(geometria) AS ymin, "
             "ST_XMax(geometria) AS xmax, ST_YMax(geometria) AS ymax FROM parcela WHERE id = :id"),
        {"id": id_parcela},
    )).mappings().first()
    if not fila_parcela:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Predio no existe")
    bbox = [fila_parcela["xmin"], fila_parcela["ymin"], fila_parcela["xmax"], fila_parcela["ymax"]]

    hoy = hoy_local()
    desde = hoy - timedelta(days=dias)
    token = await asyncio.to_thread(cliente_copernicus.obtener_token_oauth, client_id, client_secret)
    ndvi = await asyncio.to_thread(
        cliente_copernicus.ndvi_estadistico, token, bbox, desde.isoformat(), hoy.isoformat(), intervalo_dias)
    vv = await asyncio.to_thread(
        cliente_copernicus.backscatter_estadistico, token, bbox, desde.isoformat(), hoy.isoformat(), "VV", intervalo_dias)

    filas_escritas = 0
    for capa, serie in (("sentinel2_ndvi", ndvi), ("sentinel1_vv", vv)):
        for intervalo in serie:
            sin_dato = intervalo["noDataCount"] == intervalo["sampleCount"]
            await guardar_consulta_grilla(
                session, id_parcela, capa, date.fromisoformat(intervalo["desde"][:10]),
                date.fromisoformat(intervalo["hasta"][:10]),
                None if sin_dato else float(intervalo["mean"]), "10m",
                "sentinel-2-l2a" if capa == "sentinel2_ndvi" else "sentinel-1-grd",
                "sin_dato" if sin_dato else "completa",
            )
            filas_escritas += 1
    return {"parcela": id_parcela, "bbox": bbox, "filas_escritas_en_cache": filas_escritas,
            "ndvi": ndvi, "backscatter_vv": vv}
