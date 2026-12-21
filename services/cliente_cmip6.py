"""
Cliente CMIP6 -- cuanto cambia el clima de un predio hacia 2040 segun los modelos climaticos, y que significa eso
en dias de helada, de calor, rachas secas y grados-dia.

La fuente es NEX-GDDP-CMIP6 (NASA, licencia CC0): CMIP6 reducido a 0,25 grados (~25 km). La app no lo baja en
cada consulta -- cada ano del mundo pesa ~220 MB --: database/derivar_cmip6_chile.py dejo en
database/cmip6_chile.nc el cambio mes a mes de cinco modelos para cada celda de Chile, entre 1995-2014 y
2031-2050, en SSP2-4.5 (emisiones moderadas) y SSP5-8.5 (emisiones altas).

Como se usa: metodo delta. El cambio del modelo (no su clima, que tiene sesgo) se suma a la temperatura medida por
CR2MET en el predio y multiplica su lluvia, mes a mes. Es el ajuste "Scaling" de xsdba/xclim por mes: corrige la
media de cada mes, no la forma de la distribucion, asi que los extremos se mueven lo mismo que la media (un ajuste
por cuantiles necesitaria las series diarias de los modelos, ~100 veces mas pesadas).
"""
from __future__ import annotations

import functools
import os
import warnings

import numpy as np
import pandas as pd
import xarray as xr

ARCHIVO = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "database", "cmip6_chile.nc")
ESCENARIOS = ("ssp245", "ssp585")
CENTRO_BASE = 2004.5          # mitad de 1995-2014
CENTRO_FUTURO = 2040.5        # mitad de 2031-2050
RADIO_BUSQUEDA_GRADOS = 0.5   # un predio en la costa puede caer en una celda de mar: se usa la de tierra mas cercana
UMBRAL_CALOR_C = 25.0         # dia de calor: la maxima llega a 25 C (en el sur, ya estresa a la pradera y al ganado)
UMBRAL_SECO_MM = 1.0          # dia seco: menos de 1 mm
BASE_GRADOS_DIA_C = 5.0       # base de crecimiento de pradera y cultivos de clima templado


@functools.lru_cache(maxsize=1)
def _datos() -> xr.Dataset | None:
    if not os.path.exists(ARCHIVO):
        return None
    with xr.open_dataset(ARCHIVO) as ds:
        return ds.load()


def cambio_en_punto(lat: float, lon: float, escenario: str) -> dict | None:
    """El cambio mensual de la celda del punto: {'mensual': DataFrame indexado por mes (1..12) con delta_tmin,
    delta_tmax (C) y factor_lluvia (la mediana de los modelos), 'resumen': cifras anuales con el rango entre modelos}.
    None si no hay archivo, el escenario no existe o el punto queda fuera de Chile."""
    ds = _datos()
    if ds is None or escenario not in ESCENARIOS:
        return None
    if not (ds.lat.min() - RADIO_BUSQUEDA_GRADOS <= lat <= ds.lat.max() + RADIO_BUSQUEDA_GRADOS
            and ds.lon.min() - RADIO_BUSQUEDA_GRADOS <= lon <= ds.lon.max() + RADIO_BUSQUEDA_GRADOS):
        return None
    esc = ds.sel(escenario=escenario)
    valida = esc["delta_tmax"].notnull().all(("modelo", "mes"))
    dist = np.hypot(ds.lat - lat, (ds.lon - lon) * np.cos(np.radians(lat)))
    dist = dist.where(valida)
    if int(dist.notnull().sum()) == 0 or float(dist.min()) > RADIO_BUSQUEDA_GRADOS:
        return None
    i, j = np.unravel_index(int(np.argmin(dist.fillna(np.inf).values)), dist.shape)
    celda = esc.isel(lat=i, lon=j)

    mediana = celda.median("modelo")
    mensual = pd.DataFrame({v: mediana[v].values.astype(float) for v in ("delta_tmin", "delta_tmax", "factor_lluvia")},
                           index=pd.Index(range(1, 13), name="mes"))
    # cifras anuales de cada modelo: temperatura promedio de los meses, lluvia como cambio del total (aprox. 30 dias/mes)
    t_modelo = ((celda["delta_tmin"] + celda["delta_tmax"]) / 2).mean("mes").values
    ll_modelo = (celda["factor_lluvia"].mean("mes").values - 1) * 100
    resumen = {
        "fuente": "NEX-GDDP-CMIP6 (NASA)", "escenario": escenario, "modelos": [str(m) for m in celda.modelo.values],
        "periodo_base": ds.attrs.get("periodo_base"), "periodo_futuro": ds.attrs.get("periodo_futuro"),
        "celda": {"lat": float(celda.lat), "lon": float(celda.lon)},
        "temp_c": round(float(np.median(t_modelo)), 2),
        "temp_c_rango": [round(float(t_modelo.min()), 2), round(float(t_modelo.max()), 2)],
        "lluvia_pct": round(float(np.median(ll_modelo)), 1),
        "lluvia_pct_rango": [round(float(ll_modelo.min()), 1), round(float(ll_modelo.max()), 1)],
    }
    return {"mensual": mensual, "resumen": resumen}


def fraccion_hasta(anio: int, horizonte: int) -> float:
    """Que parte del cambio base->futuro le falta al ano `anio` para llegar a `horizonte`. Un ano de 2018 ya trae
    parte del calentamiento desde 2004: solo se le suma el tramo que le falta."""
    return max(horizonte - anio, 0) / (CENTRO_FUTURO - CENTRO_BASE)


def aplicar(df: pd.DataFrame, mensual: pd.DataFrame, fraccion: float) -> pd.DataFrame:
    """El clima diario `df` (tmin, tmax, lluvia) con `fraccion` del cambio mensual: las temperaturas suben el delta
    de su mes y la lluvia se multiplica por su factor."""
    out = df.copy()
    meses = out.index.month
    out["tmin"] = out["tmin"] + mensual["delta_tmin"].reindex(meses).values * fraccion
    out["tmax"] = out["tmax"] + mensual["delta_tmax"].reindex(meses).values * fraccion
    out["lluvia"] = out["lluvia"] * (1 + (mensual["factor_lluvia"].reindex(meses).values - 1) * fraccion)
    return out


def indicadores(anios: list[pd.DataFrame]) -> dict | None:
    """Promedio por ano de los indicadores agroclimaticos de xclim sobre los anos dados (cada uno un DataFrame diario
    con tmin, tmax, lluvia): dias de helada, dias de calor, la racha seca mas larga y los grados-dia. None sin anos."""
    if not anios:
        return None
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")      # xclim avisa de cosas opcionales (matplotlib) al importarse
        import xclim.compute as xi
    filas = []
    for df in anios:
        df = df.sort_index()
        df = df[~df.index.duplicated()].asfreq("D")
        if df[["tmin", "tmax", "lluvia"]].isna().any().any():
            continue
        tiempo = xr.DataArray(df.index.values, dims="time", name="time")
        da = lambda col, u: xr.DataArray(df[col].values, coords={"time": tiempo}, dims="time", attrs={"units": u})
        tn, tx, pr = da("tmin", "degC"), da("tmax", "degC"), da("lluvia", "mm/d")
        tg = (tn + tx) / 2
        tg.attrs["units"] = "degC"
        valor = lambda x: float(x.sum().values)
        filas.append({
            "dias_helada": valor(xi.frost_days(tn, freq="YS")),
            "dias_calor": valor(xi.tx_days_above(tx, thresh=f"{UMBRAL_CALOR_C} degC", freq="YS")),
            "racha_seca_max_dias": float(xi.maximum_consecutive_dry_days(pr, thresh=f"{UMBRAL_SECO_MM} mm/d", freq="YS").max().values),
            "grados_dia": valor(xi.growing_degree_days(tg, thresh=f"{BASE_GRADOS_DIA_C} degC", freq="YS")),
        })
    if not filas:
        return None
    media = pd.DataFrame(filas).mean()
    return {"anios": len(filas), "dias_helada": round(float(media["dias_helada"]), 1),
            "dias_calor": round(float(media["dias_calor"]), 1),
            "racha_seca_max_dias": round(float(media["racha_seca_max_dias"]), 1),
            "grados_dia": round(float(media["grados_dia"]))}
