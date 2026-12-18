# Capas del mapa

Cómo se dibuja cada cosa sobre el mapa del predio (Leaflet, `frontend/src/components/Mapa.tsx`).
**Vigente** = está en el código (main o PR 11). **Propuesta** = todavía no existe: úsala al construir la pantalla y agrega su token a `tokens.css`.

## Reglas comunes

- Base: satélite Esri por defecto, con selector Satélite/Mapa arriba a la derecha (`SelectorBase`). La atribución siempre visible.
- Borde del predio: línea de 3 px, **blanca sobre satélite** y `--mapa-linea-claro` (#2b2823) sobre el mapa claro (`colorLinea(base)`), sin relleno.
- Leaflet dibuja con atributos SVG, que no entienden `var(--token)`: pasa el color con `colorDeToken('--token')` de `lib/escalas.ts`.
- Todo punto es `circleMarker` con borde blanco de 3 px y relleno lleno. Radio 9 (importante), 7 (secundario) y 6 (auxiliar).
- Rótulo de un punto: `bindTooltip(texto, { permanent: true, direction: 'top' })`, texto corto ("Alto", "Salida").
- Líneas: `lineCap: 'round'`, opacidad 0.95, `interactive: false` salvo que se puedan tocar.
- Punteado: `dashArray: '6 8'` para lo propuesto o lo auxiliar; línea llena para lo que existe o se mide.
- Rasters (sombra, abrigo, sol del año): `imageOverlay` recortado al predio, opacidad 0.7–0.8.
- Brújula "N↑" abajo a la izquierda en vistas de sol y viento (círculo blanco de 34 px, letra `--semaforo-rojo`).
- Mapa con el gesto cooperativo: Ctrl/⌘ + rueda o dos dedos. No lo quites.
- La leyenda va fuera del mapa, en la tarjeta de abajo, con la misma muestra que se dibuja: línea → barra de 22×5, punto → círculo de 14 con borde blanco, área → cuadro de 22×12.

## Agua (sistema hídrico, desagüe, agua somera)

| Elemento | Estado | Dibujo | Color | Token |
|---|---|---|---|---|
| Línea de desagüe (acumulación) | Vigente | polyline, peso `3 + 6·√(celdas/tope)` | #1f6fd1 | `--mapa-canal` |
| Canal de desagüe trazado | Vigente | polyline, peso 7 | #1f6fd1 | `--mapa-canal` |
| Flechas de bajada del agua | Vigente | polylines cortas, peso 3 | #7fd0ff | `--mapa-flecha` |
| Punto más alto | Vigente | circleMarker r9 | #c0392b | `--mapa-punto-alto` |
| Punto más bajo / salida | Vigente | circleMarker r9 | #1f6fd1 | `--mapa-canal` |
| Punto bajo marcado a mano | Vigente | circleMarker r7, borde 2 | #c0392b | `--mapa-punto-bajo` |
| Agua somera: poco probable | Vigente | celda, relleno 0.78 | #d9cbb0 | `--mapa-somera-1` |
| Agua somera: segunda opción | Vigente | celda, relleno 0.78 | #7fb3e0 | `--mapa-somera-2` |
| Agua somera: buscar primero | Vigente | celda, relleno 0.78 | #1f4fa3 | `--mapa-somera-3` |
| Estanque propuesto | Propuesta | polígono, borde blanco 3, relleno 0.9 | #2b6480 | `--agua` |
| Pozo de control DGA cercano | Propuesta | circleMarker r7 | #2b6480 | `--agua` |
| Área de restricción o prohibición DGA | Propuesta | polígono sin relleno, línea punteada 3 | #a9542f | `--semaforo-rojo` |
| Celda más fría (Landsat térmico) | Propuesta | celda con borde 2 punteado, sin relleno | #7fd0ff | `--mapa-flecha` |

## Capas de celdas (Mapa de tu predio)

Celdas de la grilla con relleno 0.78, borde 1 px (4 px la elegida). Celda sin dato: relleno `#33302c` a 0.35 y borde punteado `4 4`.

| Capa | Escala | Dominio |
|---|---|---|
| Verdor (NDVI) | #d9cbb0 → #d9a85b → #829e30 → #3f611c | fijo 0,1–0,9 (`lib/escalas.ts`) |
| Altura | #eef4d9 → #d9a85b → #8e4b2c | el del predio |
| Pendiente | #617f26 → #d9a85b → #a9542f | fijo 0–30 % |
| Cauce (HAND) | #2f6f9f → #9cc3d8 → #eef4d9 | fijo 0–10 m |

Leyenda: barra de degradado de 14 px y radio 7, extremos rotulados y mínimo/mitad/máximo debajo (`referencias/mapa-pendiente-leyenda.png`).

## Sol, viento y energía (PR 11)

| Elemento | Estado | Dibujo | Color |
|---|---|---|---|
| Zona en sombra | Vigente | raster, opacidad 0.8 | #603aa8 (`--mapa-sombra`) |
| Sol a la hora elegida | Vigente | rayo desde el centro, peso 5 + punto r12 "☀ 14:00" | #f7c948 (`--mapa-sol`) |
| Rumbo de salida y puesta | Vigente | rayos punteados, peso 3 + puntos r6 con la hora | #d9a85b (`--ilus-sol`) |
| Flechas de viento del mes | Vigente | polylines, peso `2 + min(4, 0,8·v)` | #ffffff (`--blanco`) |
| Abrigo fuerte (< 10 alturas) | Vigente | raster | #2b6480 (`--agua`) |
| Abrigo leve (10–15 alturas) | Vigente | raster | #8ec3dd (`--celeste`) |
| Sol del año | Vigente | raster, opacidad 0.7, escala 60 % → 85 % → 100 % | #4b3f72 → #c99a4e → #f7d046 (`--mapa-sol-anio-1/2/3`) |
| Paneles | Vigente | polígono, borde blanco 3, relleno 0.9, rótulo "x kWp" | #1f3a63 (`--mapa-panel`) |
| Molino | Vigente | circleMarker r9 con rótulo | #f4f4f0 (`--mapa-molino`) |

`PanelSolViento.tsx` toma todos estos colores de `tokens.css`: `hex()` para Leaflet y los rasters, `var()` para la leyenda.

## Caminería (propuesta)

Basado en `services/infra_caminos.py`: ruta de menor costo entre acceso, casa, corrales, estanque y potreros.

| Elemento | Dibujo | Color |
|---|---|---|
| Camino propuesto, pendiente hasta 8 % | polyline peso 5, punteada `6 8` (es anteproyecto) | #f4f4f0 |
| Tramo entre 8 y 12 % | mismo trazo | `--semaforo-amarillo` |
| Tramo en zigzag (> 12 %) | mismo trazo | `--semaforo-rojo` |
| Cruce obligado de un obstáculo (cauce, arbolado, cultivo) | circleMarker r7 con rótulo | `--semaforo-rojo` |
| Acceso, casa, corral, estanque | circleMarker r9 con rótulo | `--verde`; estanque `--agua` |
| Zona que se evita (HAND < 2 m, marcada por el productor) | polígono sin relleno, punteado | #ffffff |

## Árboles del predio (propuesta)

Basado en `services/infra_arboles.py`.

| Elemento | Dibujo | Color |
|---|---|---|
| Cortina existente | polyline peso 5 | `--oliva` con borde blanco (dos líneas: blanca peso 8 debajo) |
| Hueco en la cortina | polyline peso 5 | `--semaforo-amarillo` |
| Cortina nueva sugerida | polyline peso 4, punteada `6 8` | `--oliva` |
| Zona protegida del viento | raster, igual que el abrigo de Sol y viento | `--agua` / `--celeste` |
| Sombra a las 14:00 del 15 de enero | raster, igual que la sombra de Sol y viento | #603aa8 |
| Hilera de sombra sugerida | polyline peso 4, punteada | `--ilus-sol` |

## Vigilancia del entorno (propuesta)

Basado en `services/infra_vigilancia.py`. Las zonas están fuera del predio: el mapa abre con más zoom afuera para que se vean.

| Elemento | Dibujo | Color |
|---|---|---|
| Cuenca aguas arriba | polígono sin relleno, punteado `6 8`, peso 2 | `--mapa-flecha` |
| Anillo de 500 m | polígono sin relleno, punteado, peso 2 | #ffffff |
| Franja del lado del viento | polígono relleno 0.15, sin borde | #ffffff |
| Aviso de cambio (tala, tranque, movimiento de tierra, anegamiento) | polígono borde 3, relleno 0.35, rótulo con el tipo | confianza media `--semaforo-amarillo`, baja `--texto-tenue` |
| Aviso ya visto | mismo polígono, relleno 0, borde punteado | igual que arriba |

## Energía y materiales

Energía y materiales son sobre todo tablas y cifras: tarjeta de cifra principal (kWp, m³, tipo de obra) y `TablaDatos`. Si energía usa mapa, reusa la pestaña Energía de Sol y viento; no hagas un mapa nuevo.
