"""
Deriva database/cmip6_chile.nc: el cambio de clima mes a mes que proyectan los modelos de NEX-GDDP-CMIP6 (NASA)
para cada celda de 0,25 grados de Chile, entre 1995-2014 y 2031-2050, en SSP2-4.5 y SSP5-8.5.

Se corre UNA vez (o cuando se quiera cambiar modelos o periodos); la app solo lee el archivo que deja. Cada archivo
de NEX-GDDP es un ano diario del mundo entero (~220 MB) partido en bloques de un dia completo, asi que no se puede
leer un punto sin bajar el ano: el script baja cada ano del bucket publico de AWS, recorta Chile, guarda la suma y
la cuenta de cada mes en CACHE (para poder retomar) y borra el archivo. Son 900 archivos; con 4 descargas a la vez
toma un par de horas. El servicio de recorte de la NASA (ds.nccs.nasa.gov) habria bajado solo Chile, pero en
diciembre de 2026 responde con errores de servidor.

Licencia: NEX-GDDP-CMIP6 se publica bajo CC0 (sin restricciones, uso comercial incluido).
Cita: Thrasher et al. (2022), Scientific Data 9:262, doi:10.1038/s41597-022-01393-4.

Uso:  python database/derivar_cmip6_chile.py [--cache /tmp/cmip6_cache] [--hilos 4]
"""
from __future__ import annotations

import argparse
import os
import re
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

import netCDF4
import numpy as np
import requests
import xarray as xr

BUCKET = "https://nex-gddp-cmip6.s3.us-west-2.amazonaws.com"
# Cinco modelos que cubren el rango de sensibilidad climatica de CMIP6 (de ~2,5 a ~4,7 C por duplicar el CO2):
# NorESM2-MM y MPI-ESM1-2-HR abajo, MRI-ESM2-0 al medio, EC-Earth3 y ACCESS-CM2 arriba.
MODELOS = {"ACCESS-CM2": "r1i1p1f1", "EC-Earth3": "r1i1p1f1", "MPI-ESM1-2-HR": "r1i1p1f1",
           "MRI-ESM2-0": "r1i1p1f1", "NorESM2-MM": "r1i1p1f1"}
ESCENARIOS = ("ssp245", "ssp585")
VARIABLES = ("tasmin", "tasmax", "pr")
BASE = range(1995, 2015)                    # los ultimos 20 anos del experimento historical
FUTURO = range(2031, 2051)                  # centrado en 2040 (multianual.HORIZONTE_PROYECCION)
LAT = (-56.0, -17.0)                        # Chile continental, Chiloe y Magallanes
LON = (-76.0, -66.0)

# La HDF5 que trae netCDF4 no es segura entre hilos (se cayo con un segfault): se baja en paralelo, se lee de a uno.
_LECTURA = threading.Lock()

SALIDA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cmip6_chile.nc")


def _llaves(modelo: str, escenario: str, variable: str) -> list[str]:
    miembro = MODELOS[modelo]
    prefijo = f"NEX-GDDP-CMIP6/{modelo}/{escenario}/{miembro}/{variable}/"
    llaves, token = [], None
    while True:
        params = {"list-type": "2", "prefix": prefijo}
        if token:
            params["continuation-token"] = token
        r = requests.get(BUCKET + "/", params=params, timeout=60)
        r.raise_for_status()
        llaves += re.findall(r"<Key>([^<]+\.nc)</Key>", r.text)
        m = re.search(r"<NextContinuationToken>([^<]+)</NextContinuationToken>", r.text)
        if not m:
            return llaves
        token = m.group(1)


def _version(llave: str) -> tuple:
    """La NASA corrigio algunos anos y los publico como _v1.1 y luego _v2.0 junto al original: se usa la mas nueva."""
    m = re.search(r"_v(\d+)\.(\d+)\.nc$", llave)
    return (int(m.group(1)), int(m.group(2))) if m else (0, 0)


def archivos_por_anio(modelo: str, escenario: str, variable: str, anios) -> dict[int, str]:
    elegidos: dict[int, str] = {}
    for llave in _llaves(modelo, escenario, variable):
        m = re.search(r"_(\d{4})(?:_v\d+\.\d+)?\.nc$", llave)
        if not m or int(m.group(1)) not in anios:
            continue
        anio = int(m.group(1))
        if anio not in elegidos or _version(llave) > _version(elegidos[anio]):
            elegidos[anio] = llave
    faltan = set(anios) - set(elegidos)
    if faltan:
        raise RuntimeError(f"{modelo} {escenario} {variable}: faltan los anos {sorted(faltan)}")
    return elegidos


def _recorte_mensual(ruta: str, variable: str) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """(suma[12, lat, lon], dias[12], lat, lon) del recorte de Chile. pr se pasa a mm/dia y las temperaturas a C."""
    with netCDF4.Dataset(ruta) as nc:
        lat = nc["lat"][:].data
        lon = nc["lon"][:].data
        lon_180 = np.where(lon > 180, lon - 360, lon)
        ilat = np.where((lat >= LAT[0]) & (lat <= LAT[1]))[0]
        ilon = np.where((lon_180 >= LON[0]) & (lon_180 <= LON[1]))[0]
        tiempo = netCDF4.num2date(nc["time"][:], nc["time"].units, getattr(nc["time"], "calendar", "standard"))
        meses = np.array([t.month for t in tiempo])
        datos = nc[variable][:, ilat.min():ilat.max() + 1, ilon.min():ilon.max() + 1]
        datos = np.ma.filled(datos.astype("float64"), np.nan)
    datos = datos * 86400.0 if variable == "pr" else datos - 273.15
    suma = np.stack([np.sum(datos[meses == m], axis=0) for m in range(1, 13)])      # el mar queda NaN
    dias = np.array([(meses == m).sum() for m in range(1, 13)])
    return suma, dias, lat[ilat], lon_180[ilon]


def procesar(llave: str, variable: str, cache: str) -> str:
    destino = os.path.join(cache, os.path.basename(llave).replace(".nc", ".npz"))
    if os.path.exists(destino):
        return destino
    for intento in range(4):
        try:
            with tempfile.NamedTemporaryFile(suffix=".nc", dir=cache) as tmp:
                with requests.get(f"{BUCKET}/{llave}", stream=True, timeout=120) as r:
                    r.raise_for_status()
                    for bloque in r.iter_content(chunk_size=8 * 2**20):
                        tmp.write(bloque)
                tmp.flush()
                with _LECTURA:
                    suma, dias, lat, lon = _recorte_mensual(tmp.name, variable)
            np.savez(destino + ".tmp.npz", suma=suma, dias=dias, lat=lat, lon=lon)
            os.replace(destino + ".tmp.npz", destino)
            return destino
        except (requests.RequestException, OSError) as e:
            if intento == 3:
                raise
            print(f"  reintento {intento + 1} de {llave}: {e}", flush=True)
            time.sleep(10 * 2**intento)
    raise AssertionError("no se llega aqui")


def climatologia(rutas: list[str]) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Promedio diario de cada mes sobre los anos de `rutas`: (media[12, lat, lon], lat, lon)."""
    suma, dias, lat, lon = None, None, None, None
    for ruta in rutas:
        z = np.load(ruta)
        suma = z["suma"] if suma is None else suma + z["suma"]
        dias = z["dias"] if dias is None else dias + z["dias"]
        lat, lon = z["lat"], z["lon"]
    return suma / dias[:, None, None], lat, lon


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--cache", default=os.path.join(tempfile.gettempdir(), "cmip6_cache"))
    p.add_argument("--hilos", type=int, default=4)
    args = p.parse_args()
    os.makedirs(args.cache, exist_ok=True)

    trabajos = []        # (modelo, periodo, variable, llave)
    for modelo in MODELOS:
        for variable in VARIABLES:
            for anio, llave in archivos_por_anio(modelo, "historical", variable, BASE).items():
                trabajos.append((modelo, "historical", variable, llave))
            for esc in ESCENARIOS:
                for anio, llave in archivos_por_anio(modelo, esc, variable, FUTURO).items():
                    trabajos.append((modelo, esc, variable, llave))
    print(f"{len(trabajos)} archivos", flush=True)

    hechos: dict[tuple, list[str]] = {}
    with ThreadPoolExecutor(args.hilos) as ex:
        futuros = {ex.submit(procesar, t[3], t[2], args.cache): t for t in trabajos}
        for i, f in enumerate(as_completed(futuros), 1):
            modelo, periodo, variable, _ = futuros[f]
            hechos.setdefault((modelo, periodo, variable), []).append(f.result())
            if i % 25 == 0:
                print(f"{i}/{len(trabajos)}", flush=True)

    # Cambio de cada modelo y escenario: sumado para las temperaturas (C), como razon para la lluvia.
    d_tmin, d_tmax, r_pr = [], [], []
    for modelo in MODELOS:
        base = {v: climatologia(hechos[(modelo, "historical", v)]) for v in VARIABLES}
        lat, lon = base["pr"][1], base["pr"][2]
        fila_tmin, fila_tmax, fila_pr = [], [], []
        for esc in ESCENARIOS:
            fut = {v: climatologia(hechos[(modelo, esc, v)])[0] for v in VARIABLES}
            fila_tmin.append(fut["tasmin"] - base["tasmin"][0])
            fila_tmax.append(fut["tasmax"] - base["tasmax"][0])
            # Con menos de 0,1 mm/dia de lluvia media en la base, la razon se dispara (desierto): se deja en 1.
            with np.errstate(divide="ignore", invalid="ignore"):
                razon = np.where(base["pr"][0] >= 0.1, fut["pr"] / base["pr"][0], 1.0)
            fila_pr.append(np.clip(razon, 0.0, 30.0))
        d_tmin.append(fila_tmin), d_tmax.append(fila_tmax), r_pr.append(fila_pr)

    # NEX-GDDP solo trae tierra. Los primeros recortes se guardaron con nansum, que deja el mar en 0 y no en NaN: una
    # maxima media de exactamente 0 C los doce meses no existe en tierra, asi que esa celda se marca como mar.
    mar = np.zeros_like(d_tmin[0][0], dtype=bool)
    for modelo in MODELOS:
        mx = climatologia(hechos[(modelo, "historical", "tasmax")])[0]
        mar |= np.isnan(mx) | (mx == -273.15) | (mx == 0.0)
    mar = mar.all(axis=0)
    for arr in (d_tmin, d_tmax, r_pr):
        for fila in arr:
            for a in fila:
                a[:, mar] = np.nan

    dims = ("modelo", "escenario", "mes", "lat", "lon")
    coords = {"modelo": list(MODELOS), "escenario": list(ESCENARIOS), "mes": np.arange(1, 13), "lat": lat, "lon": lon}
    ds = xr.Dataset({
        "delta_tmin": (dims, np.array(d_tmin, dtype="float32"), {"units": "degC", "long_name": "cambio de la minima media"}),
        "delta_tmax": (dims, np.array(d_tmax, dtype="float32"), {"units": "degC", "long_name": "cambio de la maxima media"}),
        "factor_lluvia": (dims, np.array(r_pr, dtype="float32"), {"units": "1", "long_name": "lluvia futura / lluvia base"}),
    }, coords=coords, attrs={
        "fuente": "NEX-GDDP-CMIP6 (NASA), licencia CC0",
        "cita": "Thrasher et al. 2022, Scientific Data 9:262, doi:10.1038/s41597-022-01393-4",
        "periodo_base": f"{BASE.start}-{BASE.stop - 1}", "periodo_futuro": f"{FUTURO.start}-{FUTURO.stop - 1}",
        "derivado_con": "database/derivar_cmip6_chile.py",
    })
    # Dos decimales alcanzan (0,01 C, 1 % de lluvia) y dejan el archivo en pocos MB.
    codif = {v: {"zlib": True, "complevel": 9, "dtype": "int16", "scale_factor": 0.01 if v != "factor_lluvia" else 0.001,
                 "_FillValue": -32768} for v in ds.data_vars}
    ds.to_netcdf(SALIDA, encoding=codif)
    print(f"listo: {SALIDA} ({os.path.getsize(SALIDA) / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
