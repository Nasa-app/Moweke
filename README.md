# Mogewe

API (FastAPI) y aplicación web (React) para decidir qué sembrar, cuándo regar y cómo va un cultivo, a partir del clima, el suelo y el relieve de cada predio.

El código es MIT (ver `LICENSE`). Los datos de terceros tienen sus propias condiciones: están abajo.

## Fuentes de datos

| Fuente | Qué se usa | Licencia o condiciones | Estado |
|---|---|---|---|
| CR2MET (CR2, Chile) | Temperatura y lluvia diaria, 5 km | Citar a CR2 | Condiciones exactas por confirmar con CR2 |
| NASA POWER | Clima y radiación fuera de Chile; humedad del aire; clima de 35 años (1991 en adelante, celda de ~55 km) | Datos abiertos de NASA | Citar a NASA POWER |
| Daymet (ORNL DAAC) | Corrección del clima en Norteamérica | Datos abiertos, con cita | Citar a ORNL DAAC |
| MET Norway (Locationforecast 2.0) | Pronóstico de unos 9 días, tiempo de ahora y avisos de calor y viento del ganado (2 a 3 días) | CC BY 4.0, uso comercial permitido: citar "MET Norway" | Pide un User-Agent con el sitio de la app, menos de 20 consultas por segundo y respetar `Expires` |
| SoilGrids (ISRIC) | pH, arcilla, arena, limo y carbono | CC BY 4.0 | Límite de unas 5 consultas por minuto |
| CLSoilMaps (Dondé et al., CR2) | Agua disponible del suelo, Chile | CC BY 4.0, doi:10.5281/zenodo.7464210 | |
| Copernicus DEM GLO-30 | Altura y pendiente | © DLR e.V. 2010-2014 y © Airbus Defence and Space GmbH 2014-2018, provisto por la Unión Europea y la ESA bajo COPERNICUS | Texto exacto por confirmar con la fuente |
| HAND (ASF DAAC, sobre Copernicus GLO-30) | Altura sobre el cauce | Datos abiertos, con atribución a ASF DAAC | Texto exacto por confirmar con la fuente |
| Sentinel-2 y Sentinel-1 (Copernicus) | Verdor y nubosidad | "Contains modified Copernicus Sentinel data" | |
| NASA HLS (Earthdata) | Verdor | Datos abiertos de NASA, sin restricción de uso comercial | Con `EARTHDATA_USUARIO`/`EARTHDATA_CLAVE` el token de 60 días se renueva solo. `EARTHDATA_TOKEN` queda como respaldo y vence |
| NASA FIRMS | Focos de calor | Datos abiertos de NASA | Requiere `FIRMS_MAP_KEY` |
| Explorador Solar (Ministerio de Energía, Chile) | Radiación solar, Chile | Sin términos publicados: se consulta un endpoint que no es una API oficial | Confirmar el uso con el Ministerio antes de publicar |
| Mapbox Satellite (Raster Tiles API) | Imagen satelital del mapa | Uso comercial permitido: 750.000 teselas al mes gratis, después pago por uso. Exige logo de Mapbox y atribución (© Mapbox, © Maxar, © OpenStreetMap, "Improve this map") a la vista | Requiere `VITE_MAPBOX_TOKEN`. Sin ella el mapa cae a Esri World Imagery, que sirve solo para desarrollo y uso no comercial. Confirmar con Mapbox que el uso no cae en su licencia comercial aparte ("business intelligence or analytics") |
| OpenStreetMap | Mapa de calles | ODbL: citar "© OpenStreetMap contributors". Sus servidores son de mejor esfuerzo | |
| Nominatim (OpenStreetMap) | País y región del predio | Una consulta por segundo y un User-Agent con contacto (`GEOCODIFICACION_CONTACTO`) | |

Qué sale del dispositivo: cada tesela del mapa se pide a Mapbox u OpenStreetMap por la zona que se mira, así que su ubicación aproximada llega a esos servicios. Las demás fuentes reciben la ubicación del predio desde el servidor.

## Variables de entorno

`DATABASE_URL`, `JWT_SECRET_KEY`, `CORS_ORIGENES`, `FIRMS_MAP_KEY`, `COPERNICUS_CLIENT_ID`, `COPERNICUS_CLIENT_SECRET`, `EARTHDATA_USUARIO`, `EARTHDATA_CLAVE` (o `EARTHDATA_TOKEN`, que vence), `GEOCODIFICACION_CONTACTO`, `CLSOILMAPS_CACHE_DIR` (por defecto `/tmp/clsoilmaps_cache`: en un despliegue sin volumen se vuelve a bajar 328 MB tras cada reinicio).

Frontend (se leen al compilar, así que tienen que estar en el servicio del frontend antes del build): `VITE_API_URL`, `VITE_MAPBOX_TOKEN` (clave pública `pk.` de Mapbox; restríngela a los dominios de la app en la cuenta de Mapbox. Sin ella el satélite usa Esri, solo válido para desarrollo).
