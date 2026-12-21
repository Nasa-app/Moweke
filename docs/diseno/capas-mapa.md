# Capas del mapa

Cómo se dibuja cada cosa sobre el mapa del predio (Leaflet, `frontend/src/components/Mapa.tsx`).
**Vigente** = está en el código (main o PR 11). **Propuesta** = todavía no existe: úsala al construir la pantalla y agrega su token a `tokens.css`.

## Reglas comunes

- Base: satélite Mapbox por defecto (Esri solo en desarrollo, sin `VITE_MAPBOX_TOKEN`), con selector Satélite/Mapa arriba a la derecha (`SelectorBase`). La atribución siempre visible; sobre el satélite Mapbox lleva el logo de Mapbox (`.ps-mapa-logo`, alto `--mapa-logo-alto`) y el enlace "Mejora este mapa".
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
| Verdor (NDVI) | #d9cbb0 → #d9a85b → #829e30 → #3f611c (`--escala-ndvi-1..4`) | fijo 0,1–0,9 (`lib/escalas.ts`) |
| Altura | #eef4d9 → #d9a85b → #8e4b2c (`--escala-altura-1..3`) | el del predio |
| Pendiente | #617f26 → #d9a85b → #a9542f (`--escala-pendiente-1..3`) | fijo 0–30 % |
| Cauce (HAND) | #2f6f9f → #9cc3d8 → #eef4d9 (`--escala-hand-1..3`) | fijo 0–10 m |

Las escalas se escriben como nombres de token: `coloresDeTokens()` da los hex para `colorEnEscala` y `degradado()` arma la barra de la leyenda.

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

## Caminería

Pantalla `InfraCaminos.tsx` sobre `MapaSolViento` con `onTocar` (el productor marca los puntos), sin brújula. Basado en `services/infra_caminos.py`: ruta de menor costo entre la entrada, casa, corrales, estanque y potreros. Cada ruta se corta por sus tramos (`cortarLinea` de `lib/infraMapa.ts`) para colorear la pendiente.

| Elemento | Estado | Dibujo | Color |
|---|---|---|---|
| Camino propuesto, pendiente hasta 8 % | Vigente | polyline peso 5, punteada `6 8` (es anteproyecto) | `--mapa-camino` (#f4f4f0) |
| Tramo entre 8 y 12 % | Vigente | mismo trazo | `--semaforo-amarillo` |
| Tramo en zigzag (> 12 %) | Vigente | mismo trazo | `--semaforo-rojo` |
| Alcantarilla (cruce con una línea de desagüe) | Vigente | circleMarker r7, borde 2, sin rótulo (lo explica la leyenda, para no tapar los puntos marcados) | `--mapa-canal` |
| Entrada, casa, corrales, potrero | Vigente | circleMarker r9 con rótulo | `--verde` |
| Estanque | Vigente | circleMarker r9 con rótulo | `--agua` |
| Cruce obligado de un obstáculo (arbolado, cultivo) | Propuesta | circleMarker r7 con rótulo | `--semaforo-rojo` |
| Zona que se evita (marcada por el productor) | Vigente | polígono borde 3, relleno 0.25; mientras se marca, borde punteado y esquinas r6. No va en blanco punteado para no confundirse con el camino propuesto | `--semaforo-rojo` |

## Potreros

Pantalla `InfraPotreros.tsx` sobre `MapaSolViento`, sin brújula. Basado en `services/infra_potreros.py`. Los círculos para arrastrar solo salen en "Mover cercos" y solo en los postes que comparten dos potreros.

| Elemento | Estado | Dibujo | Color |
|---|---|---|---|
| Potrero | Vigente | área con borde 4 y relleno 0.12, con su número al centro | `--mapa-potrero` (#ffd84d) |
| Franja de la estación elegida (cerco eléctrico) | Vigente | polyline peso 3, punteada `6 8` | `--blanco` |
| Bajo húmedo apartado | Vigente | área con borde 2 y relleno 0.45 | `--mapa-somera-2` |
| Árboles apartados | Vigente | área con borde 2 y relleno 0.45 | `--oliva` |
| No pastorear (marcado por el productor) | Vigente | área con borde 3 y relleno 0.25; mientras se marca, borde punteado y esquinas r6 | `--semaforo-rojo` |
| Bebedero propuesto | Vigente | circleMarker r7 | `--mapa-canal` |
| Agua del productor | Vigente | circleMarker r9 con rótulo | `--agua` |
| Poste que se puede mover | Vigente | marcador `.ps-esquina` sin número, zona de toque de 44 px | `--verde` |

## Árboles del predio

Pantalla `InfraArboles.tsx` sobre `MapaSolViento` con brújula. El servicio no devuelve rasters: la protección y la sombra se dan como cifras, no como capa. Las cortinas se dibujan como un segmento desde su centro, a lo largo de su eje (`segmento` de `lib/infraMapa.ts`).

| Elemento | Estado | Dibujo | Color |
|---|---|---|---|
| Cortina existente | Vigente | polyline peso 5 sobre una blanca de peso 8 | `--oliva` |
| Hueco en la cortina | Vigente | polyline peso 5, del largo del hueco (mínimo 8 m) | `--semaforo-amarillo` |
| Hilera nueva sugerida | Vigente | polyline peso 5, punteada `6 8`, sobre borde blanco peso 8 para leerse en el satélite | `--oliva` |
| Hilera de sombra sugerida (si falta sombra) | Vigente | polyline peso 5, punteada, sobre borde blanco peso 8 | `--ilus-sol` |
| Dónde se juntan los animales | Vigente | circleMarker r7 con rótulo | `--ilus-techo` |
| Zona protegida del viento | Propuesta (falta raster en el servicio) | raster, igual que el abrigo de Sol y viento | `--agua` / `--celeste` |
| Sombra a las 14:00 del 15 de enero | Propuesta (falta raster en el servicio) | raster, igual que la sombra de Sol y viento | `--mapa-sombra` |

## Vigilancia del entorno

Pantalla `InfraVigilancia.tsx`, basada en `services/infra_vigilancia.py`. Las zonas y los avisos están fuera del predio: el mapa encuadra el predio, las zonas y los avisos (`ajustarPuntos`, margen 56 para que no queden bajo los botones). Las formas salen de `iv.contorno`: la máscara de cada zona a 30 m como MultiPolygon, y la de cada cambio a 10 m. Las revisiones anteriores al 19-dic-2026 no traen formas: el mapa muestra solo los puntos.

| Elemento | Estado | Dibujo | Color |
|---|---|---|---|
| Cuenca aguas arriba | Vigente | área sin relleno, punteada `6 8`, peso 2 | `--mapa-flecha` |
| Anillo de 500 m | Vigente | área sin relleno (con el predio como hueco), punteada, peso 2 | `--blanco` |
| Franja del lado del viento | Vigente | área con relleno 0.35 y borde continuo peso 2, encima del anillo (con 0.15 sin borde no se leía sobre el satélite) | `--blanco` |
| Contorno del cambio (tala, tranque, movimiento de tierra, anegamiento) | Vigente | área con borde 3 y relleno 0.35 | confianza media `--semaforo-amarillo`, baja `--texto-tenue` |
| Contorno de un cambio ya revisado | Vigente | misma área, sin relleno y con borde punteado | igual que arriba |
| Punto del cambio | Vigente | circleMarker r9 con borde blanco 3, para verlo a la escala de 3 km; sin relleno si ya se revisó | igual que arriba |
| Foco de calor (FIRMS) | Vigente, sin mapa | solo tarjeta: el servicio no entrega su punto | — |

## Agua subterránea

Pantalla `InfraSubterranea.tsx`, basada en `services/infra_agua_subterranea.py`. Es el mapa de agua somera con el indicio térmico encima.

| Elemento | Estado | Dibujo | Color |
|---|---|---|---|
| Celda por nivel (buscar primero, segunda opción, poco probable) | Vigente | polígono de la celda, relleno 0.6, borde 1 del mismo color | `--mapa-somera-3`, `--mapa-somera-2`, `--mapa-somera-1` |
| Celda más fresca en verano (Landsat) | Vigente | mismo polígono con borde 3 | `--agua` |
| Pozos de control de la DGA | No se dibujan | están hasta 15 km: van en la tabla | — |

## Energía y materiales

Energía y materiales son sobre todo tablas y cifras: tarjeta de cifra principal (kWp, m³, tipo de obra) y `TablaDatos`. Si energía usa mapa, reusa la pestaña Energía de Sol y viento; no hagas un mapa nuevo.
