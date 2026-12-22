# Guía visual de mogen

Léela antes de crear o cambiar una pantalla. Describe cómo se ve la app hoy, según el código de `main` al 22-dic-2026.
Si algo de aquí choca con el código, manda el código: corrige esta guía en el mismo PR.

- Fuente de los valores: `frontend/src/styles/tokens.css` (variables) y `frontend/src/styles/global.css` (clases `ps-*`).
  `tokens.json` de esta carpeta es un espejo para leer, no se importa en ningún lado.
- Estilos de las capas del mapa: [`capas-mapa.md`](capas-mapa.md).
- Capturas aprobadas: [`referencias/`](referencias/) (tabla al final).

## 1. Principios

1. **Celular primero, una columna.** La pantalla mide hasta 430 px de ancho (`.ps-screen`). No hay diseño de escritorio.
2. **Se usa en terreno.** Letra grande, contraste alto y zonas de toque de 44 px o más (`--toque-min`). Botón principal de 56 px de alto.
3. **Simple y sobre el terreno.** Hanna lo pidió así para Sol y viento: mapa satelital plano con capas, no 3D. El 3D queda como botón secundario "Ver en 3D".
4. **Primero la cifra, después la explicación.** Cifra grande, una frase de lectura y el detalle dentro de un desplegable.
5. **Honestidad del dato.** Cada cifra muestra su fuente (`.ps-atribucion`) y, si es estimación, lo dice con un `Aviso tono="advertencia"`. No se muestra confianza "alta" para datos satelitales de 30 m.
6. **Se destaca un valor, nunca un ícono.** Lo grande o con color es siempre un dato: una cifra, un nivel o un estado. Un ícono que solo repite el nombre de al lado no va. Quedan los que hacen algo: menú inferior, flecha de lo que se toca, alerta, tipo de clima o de peligro.
7. **Cada cosa tiene su forma.** Lo que se lee va hundido y sin marco (`Dato`); lo que se toca, con marco y flecha (`Cuadro`); el estado, en un `Chip`; las opciones, en `.ps-grupo-pestanas`.
8. **El color nunca va solo.** Todo estado lleva texto o ícono además del color (`Chip` con punto, `Aviso` con ícono, leyenda con rótulo).

### Números y dibujos

- **Número adelante** cuando la persona tiene que contar, medir, comprar o agendar: vacas que aguanta el pasto, mm a regar, °C y hora de la helada, m³ del estanque, metros de cortina, fechas de siembra.
- **Solo dibujo** cuando se compara o se ve un patrón: aptitud por vocación, años buenos y malos, mapa, curvas del año.
- Cada color va con una palabra ("Bien", "Cuidado", "Peligro") y cada dato se puede tocar para ver de dónde sale.
- Usa el ancho: datos y botones en 2 columnas, botones de una palabra de a 3. Sin carruseles laterales.

## 2. Color

Usa siempre `var(--token)`. No escribas hex en un componente nuevo. Si falta un color, agrégalo a `tokens.css` con nombre y úsalo desde ahí.

| Rol | Token | Valor | Uso |
|---|---|---|---|
| Fondo de pantalla | `--arena` | #ffffff | fondo de `.ps-screen` |
| Fondo hundido | `--hundido` | #f2f5ea | `.ps-card-plana`, grupo de pestañas, pills sin elegir |
| Línea | `--linea` | #e3e9d6 | separadores de tabla, bordes suaves |
| Borde de control | `--borde-control` | #75806f | inputs (2 px) y opción elegida (1 px) |
| Borde de recuadro | `--borde-cuadro` | #c3cbb5 | línea fina de lo que se toca (`Cuadro`, niveles) y divisiones de `.ps-tira` |
| Texto | `--carbon` | #33302c | texto principal |
| Texto tenue | `--texto-tenue` | #4f4943 | notas, rótulos de tabla, atribuciones |
| Verde de acción | `--verde` | #3f611c | botón principal, pill activa (borde), enlaces, foco |
| Verde oscuro | `--verde-oscuro` | #1d4939 | marca, texto sobre menta |
| Menta | `--menta` | #eef4d9 | fondo de lo elegido |
| Agua | `--agua` | #2b6480 | tarjetas de agua (fondo azul con texto blanco) |
| Cielo | `--cielo` | #dceef6 | fondo de chips y botones de clima |
| Semáforo | `--semaforo-verde / -amarillo / -rojo` | #617f26 / #c99a4e / #a9542f | barras, puntos de chip, escalas de 3 niveles |
| Estados (fondo/texto) | `--favorable-*`, `--precaucion-*`, `--riesgo-*` | ver tokens | `Chip`, `Aviso` |
| Mapa | `--mapa-*` | ver `capas-mapa.md` | capas del mapa (agua, agua somera, sol y sombra, paneles) |
| Ilustración | `--ilus-*` | ver tokens | dibujos SVG (`DibujosTutorial`, `grafico/`) |

Regla del relleno: el verde lleno es para la acción principal (`.ps-btn`) y para la opción elegida dentro de `.ps-grupo-pestanas`. Fuera de un grupo, lo elegido se marca con menta y borde verde (`.ps-pill.activo`, `Cuadro elegido`).

### Navegación

Cuatro pestañas, una por pregunta: **Hoy** (qué hago hoy), **Cultivos** (cómo va lo que sembré), **Animales** (qué necesitan) y **Mi campo** (cómo está el predio y qué puede dar). Lo que se decide una vez (rotación, agua, obras) se abre con **Mejorar mi campo**, la acción principal de Mi campo (`/planificar`). Lo que se deja listo una vez (predio, cultivos, animales, potreros, suelo, agua de riego, idioma y cuenta) está en **Configurar** (`/configurar`), el texto verde arriba a la derecha (`BotonConfigurar`) de cada pestaña; cada fila dice qué hay o qué falta. Hoy muestra hasta dos pendientes en "Para completar tu campo" (`ParaCompletar`), después de las tareas, y desaparece cuando no falta nada. En Hoy va lo que se hace; el resto está donde corresponde: el riego y las etapas en Cultivos, el verdor en Mi campo, las señales de la zona y la luna en Clima, y cómo funciona mogen en Configurar. **Mi campo abre con el predio completo, no con un menú**: el mapa es la base y el panel que sube sobre él dice qué muestra, cómo cambió en la temporada, para qué sirve y su clima.

El orden de las pestañas es fijo y la app abre siempre en Hoy.

**La entrada** son tres pasos y termina en Hoy, sin menú inferior: 1) dibujar el campo (`/terreno/perimetro?desde=onboarding`, con el permiso de ubicación ahí mismo); 2) su potencial (`/onboarding/potencial`): la conclusión, los cuatro usos con su nivel y los cultivos que mejor se dan; espera sola el clima y nunca impide seguir; 3) lo que ya hay (`/onboarding/tengo`): cultivos y animales, los dos opcionales. Cada paso lleva `Paso` ("Paso 2 de 3") sobre el título. Mientras el campo esté vacío, Hoy ofrece "Agregar lo que tengo" y "Ver qué sembrar".

### Plan por etapas

`/planificar/etapas` (`pages/Etapas.tsx`, lógica en `lib/etapas.ts`): 5 etapas en una línea de tiempo (`.ps-etapas`). Cada etapa tiene un número en un círculo (`--etapa-num`, verde si está hecha, ocre si es la actual, gris después), una línea que la une con la siguiente (`--etapa-linea`), una tarjeta con título, cuándo conviene y por qué va en ese orden, sus obras en `Cuadro` de a dos y, abajo, botones `.ps-pill` para marcar cada obra como hecha (queda en el teléfono). Arriba, un aviso ocre dice por dónde partir; al final, lo que el plan no incluye (costos y cercos). El orden sale de qué obra depende de otra y de la época del año (hemisferio sur), nunca de precios.

## 3. Tipografía

Fuente única: Atkinson Hyperlegible Next (`--font-texto`), hecha para baja visión; su cero lleva una raya. La marca "mogen" usa `--font-marca`.
Ocho tamaños, ninguno suelto:

| Token | px | Peso | Uso | Clase |
|---|---|---|---|---|
| `--fs-3xl` | 32 | 600 | cifra principal: una por pantalla | `.ps-cifra`, `.ps-conclusion-cifra` |
| `--fs-2xl` | 24 | 600 | lo principal: la tarea o la conclusión, y las cifras de un recuadro | `.ps-conclusion h2`, `.ps-dato dd`, `.ps-cifra-media` |
| `--fs-lg` | 20 | 600 | títulos de pantalla y de sección, y botones | `.ps-h1`, `.ps-h2`, `.ps-btn` |
| `--fs-sm` | 16 | 400–600 | todo lo demás: lectura, etiquetas, notas, menú; 600 si es un nombre | `.ps-cuerpo`, `.ps-lectura`, `.ps-detalle` |
| `--fs-xs` | 13 | 400 | solo la atribución del mapa y los rótulos de los gráficos | |

**Es norma fija de Hanna**: cuatro tamaños, cada uno con un solo uso. No se agregan pasos intermedios ni se baja la letra de los botones para alivianar.

Pesos: 600 (`--fw-fuerte`) para títulos, cifras, botones y lo elegido; 500 (`--fw-medio`) para lo que acompaña a una cifra; 400 para leer y para rótulos. Nada más pesado que 600, salvo la marca. Usa el token, no el número.
Cifras con unidad: `numero()` de `lib/formato.ts` (coma decimal, punto de miles) y la unidad más chica al lado (ver tarjeta "14 mm").

## 4. Espaciado, radios y sombras

- Espaciado: `--space-1..6` = 4, 8, 12, 16, 24, 32 px. Usa el token, no el número.
- Margen lateral: uno solo, 16 px, para títulos, texto, tarjetas y botones (`.ps-pad-16`). Solo el mapa de Mi campo llega al borde.
- Ritmo: 32 px entre secciones (`--sep-seccion`), 12 px dentro de una sección (del título al contenido y entre tarjetas), 16 px entre el título de la pantalla y lo primero. Las `.ps-card` seguidas forman un grupo y van a 12 px.
- Al deslizar: en las pantallas sin "Volver", el título de la sección (`section > .ps-h2`, primero de su sección) queda fijo arriba hasta que llega la siguiente, y la barra con la marca se va con el contenido. Con "Volver", la barra queda fija y los títulos no.
- El texto va a la izquierda. Las fuentes largas van en `DeDondeSale`, no entre dos secciones.
- Radios: chip 8 · control 14 · botón 16 · tarjeta 20 · píldora 22. El grupo de pestañas usa el de control.
- Sombras: `--sombra-1` para tarjetas y mapa; `--sombra-2` para lo que flota. Ni los botones ni el menú llevan sombra.

## 5. Componentes

Reusa antes de crear. Todos están en `frontend/src/components/`.

| Necesito | Uso | Notas |
|---|---|---|
| Pantalla | `Screen` + `BarraSuperior volverA="..."` | `derecha` para un dato de contexto (`.ps-contexto`, p. ej. "7,91 ha") |
| Cabecera de una pestaña | `CabeceraPestana` (`Screen.tsx`) | título de 20 y Configurar en una línea, sin la marca. Hoy lleva el día: "Martes 22" |
| Título de pantalla | `.ps-h1` | uno por pantalla |
| Tarjeta | `.ps-card` (blanca con sombra) o `.ps-card-plana` (hundida, para leyendas) | padding 16; 24 si es la tarjeta principal |
| Pestañas de capa | `.ps-grupo-pestanas` (`role="group"`) con `.ps-pill` dentro, un solo marco y la elegida en verde lleno; `--columnas` fija cuántas por fila | máximo 4 por fila. `Opciones` de `Infra.tsx` lo arma para elecciones excluyentes (sí/no, opción 1/2/3) |
| Opción sí/no | dos `.ps-pill` o `.ps-btn` + `.ps-btn-secundario` | el elegido lleno solo si es la acción |
| Botón principal | `.ps-btn` | uno por vista |
| Botón que abre una sección | `.ps-btn` si está abierta, `.ps-btn-secundario` si no, `aria-pressed`, alto 48 | patrón "Sistema hídrico" / "Riego" |
| Estado corto | `Chip tono=...` | favorable, precaucion, riesgo, acento, clima, neutro |
| Aviso | `Aviso tono=...` | error, advertencia, exito, info. Siempre con texto de qué hacer |
| Tabla de datos | `TablaDatos filas={[[rótulo, valor]]}` | rótulo tenue a la izquierda, valor a la derecha |
| Tabla con columnas | `TablaColumnas` | primera columna a la izquierda, el resto a la derecha |
| Detalle plegado | `Desplegable titulo resumen nivel` | "Cómo se calculó", "Cómo leer el mapa", "Lo que esta vista no muestra" |
| Mapa | `MapaCeldas`, `MapaCanal`, `MapaSolViento` (`Mapa.tsx`) | `.ps-mapa`: 380 px de alto, radio 22. `MapaSolViento` sirve para cualquier capa de líneas, polígonos y puntos (`onTocar`, `brujula`). Ver `capas-mapa.md` |
| Predio con capas de color | `MapaPredio idParcela perimetro nombre detalle cauce children` | base de Mi campo: mapa de `--mapa-predio-alto` pegado arriba (`.ps-mapa-base`), con el nombre, la cuenta y las capas flotando encima. El panel (`.ps-panel`, radio 24) lo tapa 24 px y abre con la conclusión de la capa (`.ps-conclusion`): frase de 24, cifra de 32 y su fecha. Debajo van la escala y la fuente en `DeDondeSale`. "Poco verdor" (menos de 40 de 100) dice dónde mirar, nunca que algo ande mal |
| Verdor en varias fechas | `SerieVerdor` | hasta 4 fechas repartidas en la temporada, de 0 a 100. Cada fecha es un botón que cambia el mapa; línea punteada para el mismo momento del año pasado |
| Tres datos en una tira | `<dl className="ps-tira">` con `Dato` | fondo hundido, separados por una línea fina; solo se leen |
| Leyenda del mapa | `LeyendaMapa items={[{ forma, color, punteada, texto }]}` (`Infra.tsx`) | una fila, texto 16 / 600 |
| Deslizador | `input type=range` con `accentColor: var(--verde)` y rótulo + valor arriba | ver `Deslizador` en `PanelSolViento.tsx` |
| Campo de texto | `.ps-campo` dentro de `label.ps-etiqueta`; para números, `CampoNumero` de `Infra.tsx` (lee coma o punto con `leerNumero`) | alto 48, borde 2 px, radio 14, letra 20 / 500 |
| Cifra principal | `CifraInfra` de `Infra.tsx`: rótulo, cifra 48 con unidad 22 y frase de lectura | `agua` la pinta azul (estanque, desagüe) |
| Barra y título de una pantalla del módulo | `EncabezadoInfra` de `Infra.tsx` | volver al índice y hectáreas a la derecha |
| Qué revisar en terreno | `ListaVerificar claves={...}` | textos en `infra_verificar_<clave>` |
| Lo principal de una pestaña | `Principal cifra titulo detalle children` (`Accion.tsx`) | uno por pantalla en Hoy, Cultivos y Animales. A la izquierda `AnilloValor` (116 px) con la cifra de 32 y su rótulo; a la derecha qué hacer (24) y por qué o hasta cuándo (16). Pegados abajo, el `.ps-btn` ("Ya regué") y un `.ps-btn-secundario` ("Ver cómo", "Otra labor"). Sin nada que hacer no hay botón lleno |
| Cifra de la tarea | `AnilloValor valor rotulo fraccion tono` (`grafico/`) | el anillo se llena solo si la cifra es parte de un todo (% de agua, % más de comida, % de pérdida). Con mm o grados va sin `fraccion`: círculo hundido liso |
| Lista con acción | `Fila titulo detalle children` dentro de `<ul className="ps-filas">` | nombre en 600, detalle de una línea y un botón de 48 px con un verbo corto ("Regué", "Revisar", "Editar") |
| Tareas del día | `TareasDelDia` (Hoy) | la más urgente va en `Principal` y el resto en `Fila`, bajo "Después"; lo hecho queda al final con ✓ y "Deshacer". Junta todos los cultivos y lotes del predio. Qué toca sale de `lib/tareas.ts`; cómo se dice, de `lib/textoTarea.ts`. `useHechas` marca igual en Hoy, Cultivos y Animales: riego y fungicida van al registro del cultivo, lo demás queda en el teléfono |
| Elegir cultivo o lote | `Fichas` | fila que se desliza con "+ Agregar" fijo a la derecha. Agregar o editar ocupa la pantalla mientras se hace |
| Todo el campo o por potrero | `SelectorVista` (Mi campo) | dos pestañas arriba del panel; Potreros es `/campo?vista=potreros`, para poder volver a ella |
| Lista de potreros | `PotrerosCampo` con `.ps-fila-potrero` | cuadro con el color del mapa, nombre, cuánto cambió desde la foto anterior y el verdor (24). El de menos verdor va primero. Bajo el nombre, hace cuánto tiene animales o descansa (`ocupacion`), si se sabe. La fila entera abre su ficha |
| Ficha de un potrero | `pages/Potrero.tsx` | el mapa con los demás apagados, si el verdor sube, baja o se mantiene (menos de 5 puntos no es un cambio), la serie solo de lectura y un botón según lo que hay: "Anotar aquí", "Qué necesitan hoy" o "Elegir qué hay aquí", con "Historial" al lado |
| Dibujar un potrero | `pages/PotreroNuevo.tsx` | `MapaDibujo` con `fondo` (borde del predio y potreros hechos). "Guardar y otro" deja el mapa listo para el siguiente. El servidor recorta lo que se sale o se monta en otro |
| Qué hay en un potrero | `UsoPotrero` | `.ps-pill` con los cultivos, los lotes y "Pradera o en descanso". Si los animales ya están en otro, dice de dónde se mueven. Cuando entran o salen animales pregunta el día en un `.ps-campo` de fecha, con hoy puesto |
| Historial del predio | `pages/Historial.tsx` con `.ps-tiempo` | una línea de tiempo: punto vacío, por hacer (con su botón de 48 px); lleno, hecho u observado; ocre, un aviso de la vigilancia con "Ver". Título en 600 y debajo la fecha y de dónde sale. Muestra 8 y "Ver lo anterior"; lo de hoy se puede deshacer. `.ps-pill` para ver un cultivo o un potrero (`/historial?ver=`). Qué entra y cómo se dice sale de `lib/historial.ts` |
| Anotar algo | `AnotarAlgo` | abre etapa, labor y señal en `Cuadro`. Secundario en Hoy; en Historial es el botón lleno y suma "Siembra" |
| Etapas del cultivo | `EtapasCultivo` | una barra por etapa, llena si ya pasó, con nombre y fecha. El título dice la que viene |
| Un valor por día | `BarrasEnergia` (`grafico/`) | 7 días con la cifra sobre cada barra; un día en cero queda con una marca baja. Si todos son cero no se dibuja |
| Anotar en Hoy | botón "Anotar algo" que abre `.ps-grid-3` con `Cuadro`: Etapa, Labor, Señal | |
| Permiso de ubicación | `CasillaAcepto acepto falta onCambio` | antes de guardar un predio, en Marca tu predio: una frase corta y "Qué pasa con tus datos" plegado. El botón no se bloquea: al tocarlo sin permiso, el foco va a la casilla y sale un `Aviso tono="error"`. Nada fijo encima de la casilla |
| Avisos en Hoy y Cultivos | `peligrosVigentes` de `lib/alertas.ts` | cuenta peligros en curso o en el pronóstico y cambios fuertes de clima, uno por tipo. No cuenta lo terminado ni lo estimado con el año anterior. Va en una `Fila` con "Revisar"; sin avisos no hay fila. El foco de calor reciente sale aparte, en rojo, arriba de todo |
| Momento de un daño | `momentoEvento` de `lib/alertas.ts` | En curso (riesgo), Pronóstico (precaución), Ya ocurrió y Estimado (neutro). "Ya ocurrió" solo si pasó su último día |
| Barra 0–100 | `.ps-barra` | |
| Índice de botones | `IndiceSeccion titulo sub entradas` | título, frase y `Cuadro` de a dos. Usado por los grupos de Mejorar mi campo; lleva `volverA`. Cada entrada puede llevar `estado` y `tono`: en Mejorar mi campo, el estado de cada obra (Calculado en favorable, Por calcular, Primero el estanque en precaución) sale de `useEstadoObras` |
| Para qué sirve el terreno | `VocacionesPredio` (en Mi campo) | 4 niveles en una fila (`.ps-niveles`), del mejor al peor: `AnilloNivel` de 48 px con el nivel de 1 a 4 y el nombre. Tocar uno abre debajo el nivel en palabras, las especies que lo sostienen, qué lo frena y a dónde seguir |
| Clima hacia 2040 | Qué sembrar → "Probar otro clima" | 3 `.ps-pill` en radiogroup: Como hasta ahora, Emisiones medias, Emisiones altas (modelos CMIP6). Debajo, en `.ps-lectura`, qué supone el escenario con el rango entre modelos y una segunda línea con heladas, días de 25 °C y racha sin lluvia, hoy → hacia 2040 (`textoIndicadoresClima`) |
| Opciones de rotación | `Cuadro` de a dos con el puntaje en grande | la recomendada sigue grande arriba; tocar otra muestra debajo su secuencia y avisos. Las que no respetan la rotación lo dicen en el detalle |
| Lo que se toca | `Cuadro valor estado titulo detalle tono destino/onTocar elegido marca` | marco fino de 1 px (`--borde-cuadro`) y flecha gris arriba a la derecha (o `marca`, ✓). Arriba a la izquierda, el `valor` (cifra de 24 o `AnilloNivel`) o, si no hay, el `estado` en un chip; sin ninguno, sube el nombre. Va en `.ps-grid-2` o `.ps-grid-3` |
| Lo que se lee | `Dato rotulo valor tono palabra` (`Cuadro.tsx`), dentro de `<dl className="ps-grid-2">` | fondo hundido, sin marco ni flecha. Rótulo de 16 y cifra de 28; `palabra` si el valor no es una cifra |
| Nivel de 1 a 4 | `AnilloNivel nivel` (`grafico/`) | cuatro tramos y el número al centro. La palabra del nivel va siempre al lado |
| Fuente de un dato | `DeDondeSale` | botón "¿De dónde sale?" que abre la fuente en `.ps-lectura`. Reemplaza la línea de fuente en letra chica |
| Años buenos y malos | `PuntosAnios anios={[{anio, bueno}]}` (`grafico/`) | un punto por año, verde o rosado con borde, con leyenda. El patrón se lee sin contar |
| Cuánto alcanza | `ConteoDibujos cifras filas` (`grafico/`) | cifras grandes arriba (`.ps-cifra-media`, 24) y dibujos de apoyo abajo, p. ej. vacas que aguanta el pasto contra las que hay |
| Dos series por mes | `SerieMensual comparar rotulos` | `comparar` dibuja una segunda barra al lado (lluvia contra lo que pide el cultivo); `rotulos` escribe bajo el mes lo que falta, en rojo |
| Medidor de llenado | `VasoAgua fraccion ariaLabel` | `fraccion` 0–1 para cualquier cosa que se llena (estanque, agua en la tierra) |
| Gráficos | `components/grafico/` (`SerieMensual`, `TiraDias`, `VasoAgua`, `ArcoSol`...) | SVG propio, sin librerías de gráficos |
| Íconos | `icons.tsx` (`IconoSol`, `IconoLluvia`, `IconoAlerta`...) | no agregues librerías de íconos. Heredan el color del texto; `stroke` lo cambia (blanco sobre un círculo verde). Contraste mínimo 3:1 con el fondo |

## 6. Patrón de pantalla "Planificar infraestructura"

Todas las pantallas del módulo (sistema hídrico, energía, caminería, materiales, vigilancia del entorno, agua subterránea, árboles del predio, sol y viento) siguen el mismo orden. El modelo es `TarjetaSistemaHidrico.tsx` (en Agua) y `PanelSolViento.tsx` (PR 11).

El índice del módulo es Mejorar mi campo (`/planificar`): primero el plan por etapas y después tres grupos, Agua, Siembra y árboles, y Obras (`?grupo=agua`, `siembra` u `obras`), con el estado de cada obra arriba en su cuadro. Vigentes: Sol, viento y sombras (`/terreno/sol-viento`), Estanque y riego (`InfraAgua.tsx`), Energía (`InfraEnergia.tsx`), Materiales y permisos (`InfraMateriales.tsx`), Caminos (`InfraCaminos.tsx`) y Árboles del predio (`InfraArboles.tsx`).

Pantallas con mapa (caminos, árboles): reusan `MapaSolViento`; para marcar puntos se le pasa `onTocar` y `textoMarcar` (muestra la mira y el botón "Marcar el centro del mapa"). La leyenda va con `LeyendaMapa` de `Infra.tsx`, arriba de la `TablaDatos`.

Pantallas de cálculo sin mapa (estanque, energía, materiales): cifra principal (`CifraInfra`), pestañas de opción si hay más de una, tarjeta con `TablaDatos`, avisos, y una tarjeta con los desplegables "Qué revisar en terreno", "Cómo se calculó", "Lo que esta vista no muestra" y "Tus datos" (el formulario con el único `.ps-btn`). Sin cálculo guardado, el formulario va abierto en su tarjeta. Si una pantalla depende de otra (materiales necesita el estanque), muestra un aviso amarillo con enlace a la que falta.

1. `BarraSuperior` con volver y la superficie del predio a la derecha.
2. `.ps-h1` con el nombre de la pantalla.
3. Grupo de pestañas, si hay más de una capa.
4. Mapa satelital plano del predio, con su selector Satélite/Mapa y el borde del predio.
5. Controles de la capa (pills de mes o de estación, deslizadores), justo bajo el mapa.
6. Tarjeta con la **leyenda en una fila** (texto 18, peso 600, muestra de color + rótulo) y la `TablaDatos` de cifras.
7. Avisos de confianza (`Aviso tono="advertencia"`) si el resultado es estimación o falta un dato.
8. Desplegables: "Cómo se calculó", "Cómo leer el mapa", "Lo que esta vista no muestra".
9. Fuentes en `.ps-atribucion` al pie, con enlace a `/fuentes`.
10. Botón secundario para la vista alternativa ("Ver en 3D") al final, nunca arriba.

Si el predio es chico para el dato, se dice con un aviso amarillo y se dibuja menos, no se inventa detalle. Ejemplos: el canal de desagüe sin pendiente medible pide marcar el punto bajo a mano (`referencias/muestra-trazado-falta.png`), y el agua somera bajo 2 ha muestra un solo nivel para todo el predio.

## 7. Textos

- Todo texto visible pasa por `t('clave')`. Los textos van en `frontend/src/i18n/textos/<modulo>.ts` con `es` y `en`, y se registran en `dictionary.ts`.
- Español de Chile llano, sin jerga: "Por dónde va el canal", no "Trazado hidráulico". Frases cortas en presente.
- Números con `numero()`, fechas con `fechaCorta()` y `diaSemana()`.
- No uses emojis en la interfaz, salvo los que ya existen en Sol y viento (☀, ▶, ⏸).

## 8. No hacer

- Hex, tamaños de letra o radios sueltos en componentes nuevos.
- Librerías de UI, íconos, gráficos o mapas nuevas. El mapa es Leaflet; el 3D (PR 11) es la única excepción.
- Más de un botón verde lleno por vista.
- Íconos de adorno en círculos de color.
- Pantallas en 3D o con mucho adorno cuando un mapa plano con leyenda alcanza.
- Mostrar una cifra sin unidad ni fuente.
- Toques menores a 44 px.

## 9. Deuda conocida

Arreglar al tocar estos archivos, no en un PR aparte:

- `const CAMPO` se repite en `TarjetaAguaTemporada`, `TarjetaDesague`, `TarjetaPastoreo` y `FormularioLote` con alturas distintas (44 y 48). Ya existe `.ps-campo`: cámbialas al tocarlas.

## 10. Referencias

Capturas de pantallas aprobadas. Úsalas para copiar el ritmo y la jerarquía, no las cifras.

| Archivo | Qué muestra |
|---|---|
| `mi-campo.png` | **Estilo vigente (22-dic-2026)**: mapa como base, panel con la conclusión, fechas, `AnilloNivel` y menú nuevo. Predio y verdor de prueba, sin foto satelital. Las capturas de abajo son anteriores: valen por su estructura, no por su letra ni sus pestañas |
| `hoy-cultivos-animales.png` | **Estilo vigente (22-dic-2026)**: las tres pestañas con `Principal`, `Fila`, etapas y barras por día. Datos de prueba |
| `entrada.png` | **Estilo vigente (22-dic-2026)**: la entrada completa, de la portada a Hoy. Datos de prueba, sin foto satelital |
| `configurar.png` | **Estilo vigente (22-dic-2026)**: Configurar, lo que falta en Hoy y Mejorar mi campo en tres grupos. Datos de prueba |
| `potreros.png` | **Estilo vigente (22-dic-2026)**: potreros en Mi campo, la ficha de uno y el dibujo. Datos de prueba, sin foto satelital |
| `traslados.png` | **Estilo vigente (22-dic-2026)**: días de descanso en la lista, la fecha al mover animales y el traslado en el Historial. Datos de prueba |
| `historial.png` | **Estilo vigente (22-dic-2026)**: Historial de todo el predio, de un cultivo y el acceso desde la ficha de un potrero. Datos de prueba |
| `mapa-capas-pestanas.png` | Mapa del predio: pestañas Verdor/Altura/Pendiente/Cauce, satélite con cuadros, escala con mínimo/mitad/máximo y botón "Sistema hídrico" |
| `mapa-pendiente-leyenda.png` | Detalle de la escala de color con extremos rotulados, chip "Dato fijo del terreno" y fuente al pie |
| `muestra-sistema-hidrico.png` | Sistema hídrico: líneas de desagüe, puntos alto y bajo y leyenda en lista |
| `muestra-hidrico-tablas.png` | La forma vigente: leyenda en una fila y cifras en `TablaDatos` |
| `muestra-hidrico-desplegables.png` | Desplegables encadenados dentro de la tarjeta |
| `muestra-desague-simple.png` | Tarjeta azul de cifra principal (14 mm) con tres cifras debajo |
| `muestra-flechas-terreno.png` | Flechas de bajada del agua, canal y punto de salida sobre el mapa |
| `muestra-trazado-falta.png` | Aviso de predio chico en lugar del trazado |
| `muestra-canal-rotacion.png` | Calendario semanal: tira de semanas, días con clima y barras de riego |
| `preview-barra-mes.png` | Barras de semanas con la elegida marcada y la semana fuera de pronóstico rayada |
| `preview-tarjetas.png` | Formularios en tarjeta: campos en dos columnas, botón principal, avisos amarillos |
| `muestra-mapa-plano.png` | **Sol y viento vigente (PR 11)**: 4 pestañas, sombra morada, flechas de viento, abrigo, agua y energía en mapa plano |
| `muestra-sombra-invierno.png` | Versión 3D anterior. Solo vale para el botón "Ver en 3D", no como forma principal |
