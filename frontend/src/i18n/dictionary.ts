import { textos as textosLib } from './textos/lib'
import { textos as textosAnalisis } from './textos/analisis'
import { textos as textosGanado } from './textos/ganado'
import { textos as textosAgua } from './textos/agua'
import { textos as textosSol } from './textos/sol'
import { textos as textosInicio } from './textos/inicio'
import { textos as textosOnboarding } from './textos/onboarding'
import { textos as textosInfra } from './textos/infra'
import { textos as textosTareas } from './textos/tareas'
import { textos as textosComun } from './textos/comun'
import { textos as textosNavegacion } from './textos/navegacion'
import { textos as textosVocaciones } from './textos/vocaciones'
import { textos as textosEtapas } from './textos/etapas'

export type Idioma = 'es' | 'en'

// Diccionario de la interfaz (navegación, botones, títulos y textos compartidos).
// Los nombres de especie y variedad vienen por idioma desde el API (lib/nombres.ts); fechas y
// cifras del satélite no se traducen aquí.
const base: Record<string, { es: string; en: string }> = {
  // navegación inferior
  nav_hoy: { es: 'Hoy', en: 'Today' },
  nav_principal: { es: 'Menú principal', en: 'Main menu' },
  nav_saltar: { es: 'Saltar al contenido', en: 'Skip to content' },
  aviso_cerrar: { es: 'Cerrar aviso', en: 'Dismiss message' },
  avisos_aria: { es: 'Avisos', en: 'Messages' },
  nav_cultivos: { es: 'Cultivos', en: 'Crops' },
  nav_planificar: { es: 'Planificar', en: 'Plan' },
  nav_ganado: { es: 'Ganado', en: 'Livestock' },
  nav_terreno: { es: 'Terreno', en: 'Land' },

  // acciones comunes
  volver: { es: 'Volver', en: 'Back' },
  seguir: { es: 'Seguir', en: 'Next' },
  empezar: { es: 'Empezar', en: 'Get started' },
  error_pantalla_titulo: { es: 'Algo salió mal', en: 'Something went wrong' },
  error_pantalla_texto: { es: 'Esta pantalla no se pudo mostrar. Tus datos no se perdieron.', en: 'This screen could not be shown. Your data was not lost.' },
  error_pantalla_recargar: { es: 'Volver a cargar', en: 'Reload' },
  error_pantalla_inicio: { es: 'Ir a Hoy', en: 'Go to Today' },
  continuar: { es: 'Continuar', en: 'Continue' },
  ya_tengo_cuenta: { es: 'Ya tengo cuenta', en: 'I already have an account' },
  guardar: { es: 'Guardar', en: 'Save' },
  enviar: { es: 'Enviar', en: 'Send' },
  cancelar: { es: 'Cancelar', en: 'Cancel' },
  deshacer: { es: 'Deshacer', en: 'Undo' },
  cerrar: { es: 'Cerrar', en: 'Close' },
  opcional: { es: 'Opcional', en: 'Optional' },
  si: { es: 'Sí', en: 'Yes' },
  no: { es: 'No', en: 'No' },
  cargando: { es: 'Cargando…', en: 'Loading…' },
  reintentar: { es: 'Reintentar', en: 'Retry' },

  // portada / sesión
  // portada: galería tutorial
  hoy_siguiente_paso: { es: 'Tu siguiente paso', en: 'Your next step' },
  tutorial_aria: { es: 'Cómo funciona mogen', en: 'How mogen works' },
  tutorial_ir: { es: 'Ir a la pantalla', en: 'Go to screen' },
  tutorial_1_titulo: { es: 'Marca tu predio', en: 'Mark your plot' },
  tutorial_1_texto: { es: 'Dibuja tu terreno en el mapa y reunimos el clima, el suelo y las imágenes de satélite de ese lugar.', en: 'Draw your land on the map and we gather the weather, soil and satellite imagery for that spot.' },
  tutorial_2_titulo: { es: 'Mira cómo está hoy', en: 'See how today looks' },
  tutorial_2_texto: { es: 'El tiempo, las alertas y cómo van tus cultivos, en una sola pantalla.', en: 'Weather, alerts and how your crops are doing, on one screen.' },
  tutorial_3_titulo: { es: 'Descubre qué sembrar', en: 'Find what to plant' },
  tutorial_3_texto: { es: 'Te mostramos qué especies y variedades se dan mejor en tu predio, y por qué.', en: 'We show which species and varieties suit your plot best, and why.' },
  tutorial_4_titulo: { es: 'Planifica la rotación', en: 'Plan your rotation' },
  tutorial_4_texto: { es: 'Organiza qué sembrar después, alternando especies para cuidar el suelo.', en: 'Plan what to plant next, alternating species to look after the soil.' },
  mowege_slogan: { es: 'Cuándo sembrar, cuidar y cosechar.', en: 'When to sow, tend and harvest.' },
  telefono: { es: 'Teléfono', en: 'Phone' },
  contrasena: { es: 'Contraseña', en: 'Password' },
  nombre: { es: 'Nombre', en: 'Name' },
  iniciar_sesion: { es: 'Iniciar sesión', en: 'Log in' },
  crear_cuenta: { es: 'Crear cuenta', en: 'Create account' },

  // explorar
  explorar_titulo: { es: 'Explorar tu zona', en: 'Explore your area' },
  lo_nuevo_zona: { es: 'Lo nuevo en tu zona', en: "What's new in your area" },
  datos_predio: { es: 'Datos para tu predio', en: 'Data for your plot' },
  analisis_terreno: { es: 'Análisis del terreno y qué sembrar', en: 'Land analysis and what to plant' },
  agregar_predio: { es: 'Agregar mi predio', en: 'Add my plot' },
  seguir_mirando: { es: 'Seguir mirando', en: 'Keep looking' },

  // onboarding
  onb_predio_titulo: { es: 'Tu predio', en: 'Your plot' },
  onb_sector: { es: 'Sector', en: 'Sector' },
  onb_marcar_parcela: { es: 'Marcar mi predio', en: 'Mark my plot' },
  onb_privacidad_titulo: { es: 'Privacidad', en: 'Privacy' },
  onb_acepto: { es: 'Acepto que se guarde dónde está mi predio', en: 'I agree to save where my plot is' },
  onb_acepto_falta: { es: 'Marca la casilla para seguir. Sin tu permiso no podemos guardar el predio.', en: 'Tick the box to continue. We can\'t save the plot without your permission.' },
  onb_seguir_marcar: { es: 'Seguir y marcar mi predio', en: 'Continue and mark my plot' },
  onb_quedarme: { es: 'Quedarme con el predio que ya marqué', en: 'Keep the plot I already marked' },
  onb_priv_titulo: { es: 'Qué pasa con tus datos', en: 'What happens to your data' },
  onb_priv_nombre: { es: 'No te pedimos el nombre: tu cuenta es anónima.', en: "We don't ask for your name: your account is anonymous." },
  onb_priv_uso: { es: 'Guardamos dónde está tu predio solo para mostrarte su clima y qué conviene sembrar. No lo vendemos. Para traerte esos datos, pedimos clima, suelo y mapas a servicios externos (NASA, Copernicus, MET Norway, Mapbox, OpenStreetMap) con la ubicación aproximada de tu predio.', en: 'We save where your plot is only to show you its weather and what to plant. We never sell it. To bring you that data, we ask outside services for weather, soil and maps (NASA, Copernicus, MET Norway, Mapbox, OpenStreetMap) using the approximate location of your plot.' },
  onb_priv_borrar: { es: 'Cuando quieras, borras todo desde tu perfil.', en: 'Whenever you want, you can delete everything from your profile.' },
  onb_leer_mas: { es: 'Leer más', en: 'Read more' },
  onb_antes_titulo: { es: '¿Qué sembraste antes?', en: 'What did you plant before?' },
  onb_antes_sub: { es: 'Es opcional. Queda en este teléfono y sirve para avisarte si repites la misma especie.', en: "It's optional. It stays on this phone and lets us warn you if you repeat the same crop." },
  onb_antes_opcional: { es: 'Contar qué sembraste antes (opcional)', en: 'Tell us what you planted before (optional)' },
  onb_no_me_acuerdo: { es: 'No me acuerdo', en: "I don't remember" },
  onb_meta_titulo: { es: '¿Ya produces o estás empezando?', en: 'Are you already farming or just starting?' },
  onb_ya_produzco: { es: 'Ya produzco', en: "I'm already farming" },
  onb_ya_produzco_sub: { es: 'Tengo cultivos o animales y quiero seguirlos día a día', en: 'I have crops or animals and want to follow them day by day' },
  onb_estoy_empezando: { es: 'Estoy empezando', en: "I'm just starting" },
  onb_estoy_empezando_sub: { es: 'Quiero saber para qué sirve mi parcela y por dónde partir', en: 'I want to know what my land is good for and where to start' },
  onb_cambiar_despues: { es: 'Puedes cambiarlo después', en: 'You can change it later' },
  onb_cultivos_titulo: { es: '¿Qué sembraste ahora?', en: 'What are you planting now?' },
  onb_cuando: { es: '¿Cuándo?', en: 'When?' },
  onb_listo_titulo: { es: 'Tu predio está listo', en: 'Your plot is ready' },
  onb_ver_que_sembrar: { es: 'Ver qué sembrar', en: 'See what to plant' },
  onb_ir_a_hoy: { es: 'Ir a Hoy', en: 'Go to Today' },
  onb_ir_a_campo: { es: 'Ir a Mi campo', en: 'Go to My farm' },

  // perfil
  perfil_mi_parcela: { es: 'Mi predio', en: 'My plot' },
  perfil_anio_pasado: { es: 'Año pasado', en: 'Last year' },
  perfil_idioma: { es: 'Idioma', en: 'Language' },
  perfil_borrar_datos: { es: 'Borrar mis datos', en: 'Delete my data' },
  perfil_privacidad: { es: 'Privacidad', en: 'Privacy' },
  perfil_cerrar_sesion: { es: 'Cerrar sesión', en: 'Log out' },

  // hoy / inicio
  hoy_mi_perfil: { es: 'Mi perfil', en: 'My profile' },
  hoy_ves_flores: { es: '¿Ves flores en la papa?', en: 'Do you see flowers on the potato?' },
  hoy_fases_luna: { es: 'Fases de la luna', en: 'Moon phases' },
  hoy_saber_williche: { es: 'Saber williche', en: 'Williche knowledge' },
  emergencia_aviso: { es: 'Aviso preventivo de mogen', en: 'mogen preventive notice' },
  emergencia_que_hacer: { es: 'Qué hacer', en: 'What to do' },

  // cultivo
  cultivo_titulo: { es: 'Cultivos', en: 'Crops' },
  cultivo_reportar: { es: 'Reportar', en: 'Report' },
  cultivo_fases: { es: 'Etapas', en: 'Stages' },
  cultivo_tizon: { es: 'Tizón', en: 'Blight' },
  cultivo_dias: { es: 'Días', en: 'Days' },
  cultivo_fuentes: { es: '¿De dónde salen estos datos?', en: 'Where does this data come from?' },

  // reportar / observación
  reportar_titulo: { es: '¿Cómo está tu papa?', en: 'How is your potato doing?' },
  observacion_titulo: { es: '¿Qué ves en tu campo?', en: 'What do you see in your field?' },
  observacion_sub: { es: 'Marca lo que viste esta semana', en: 'Mark what you saw this week' },
  observacion_fecha: { es: 'Fecha de registro', en: 'Record date' },
  observacion_color_hojas: { es: 'Color de las hojas', en: 'Leaf colour' },
  observacion_otra: { es: 'Otra', en: 'Other' },
  observacion_indicadores: { es: 'Indicadores de tu zona', en: 'Indicators in your area' },
  observacion_indicadores_sub: { es: 'Marca los que viste en la fecha de arriba', en: 'Mark the ones you saw on the date above' },
  observacion_sin_indicadores: {
    es: 'Tu zona todavía no tiene indicadores definidos. Cuando la comunidad los defina, aparecerán aquí.',
    en: 'Your area has no indicators yet. Once the community defines them, they will appear here.',
  },
  observacion_fuera_de_mes: { es: 'No cuenta en este mes', en: 'Does not count this month' },
  observacion_error_envio: {
    es: 'No pudimos enviar todas las señales. Revisa tu conexión e inténtalo de nuevo.',
    en: 'We could not send all the signs. Check your connection and try again.',
  },
  riego_titulo: { es: 'Riego', en: 'Irrigation' },
  riego_agua: { es: 'Agua en la zona de raíces', en: 'Water in the root zone' },
  riego_umbral: { es: 'se riega bajo', en: 'irrigate below' },
  riego_ultimo: { es: 'último riego', en: 'last irrigation' },
  riego_ya_regue: { es: 'Ya regué hoy', en: 'I irrigated today' },
  riego_anotado: { es: 'Riego de hoy anotado', en: "Today's irrigation recorded" },
  riego_deshacer: { es: 'Deshacer', en: 'Undo' },
  senales_zona_titulo: { es: 'Señales de tu zona', en: 'Signs in your area' },
  senales_zona_origen: { es: 'Conocimiento local · no es un pronóstico', en: 'Local knowledge · not a forecast' },
  senales_zona_vio_uno: { es: 'agricultor lo vio', en: 'farmer saw it' },
  senales_zona_vio_varios: { es: 'agricultores lo vieron', en: 'farmers saw it' },
  senales_zona_en_observacion: {
    es: 'Hay señales reportadas, pero todavía no las confirman suficientes agricultores.',
    en: 'Some signs were reported, but not enough farmers confirm them yet.',
  },
  senales_zona_sin_reportes: {
    es: 'Nadie de tu zona ha reportado señales todavía.',
    en: 'Nobody in your area has reported signs yet.',
  },
  senales_zona_reportar: { es: 'Reportar lo que viste', en: 'Report what you saw' },
  confirmacion_gracias: { es: 'Gracias', en: 'Thank you' },
  conexion_sin_red: { es: 'Sin conexión. Ves lo último que se guardó en este teléfono.', en: 'No connection. You are seeing what was last saved on this phone.' },
  conexion_dato_viejo: { es: 'No se pudo actualizar. Algunos datos son de hace {edad}.', en: 'Could not update. Some data is {edad} old.' },
  edad_menos_1h: { es: 'menos de 1 hora', en: 'less than 1 hour' },
  edad_horas: { es: '{n} h', en: '{n} h' },
  edad_dias: { es: '{n} días', en: '{n} days' },
  confirmacion_actualizado: { es: 'Tu reporte quedó en el registro del cultivo.', en: 'Your report was added to the crop record.' },
  confirmacion_volver_hoy: { es: 'Volver a Hoy', en: 'Back to Today' },

  // alertas / clima
  alertas_titulo: { es: 'Alertas', en: 'Alerts' },
  alertas_emergencias: { es: 'Emergencias', en: 'Emergencies' },
  alertas_cultivo: { es: 'Cultivo', en: 'Crop' },
  alertas_riesgo_semana: { es: 'Riesgo por semana', en: 'Risk by week' },
  alertas_avisos_celular: { es: 'Avisos al celular', en: 'Phone alerts' },
  clima_titulo: { es: 'Clima', en: 'Weather' },
  clima_proximos_dias: { es: 'Próximos días', en: 'Coming days' },

  // planificar
  planificar_titulo: { es: 'Planificar', en: 'Plan' },
  planificar_que_sembrar: { es: '¿Qué sembrar?', en: 'What to plant?' },
  planificar_lo_sembrado: { es: 'Lo que has sembrado', en: 'What you have planted' },
  planificar_ver: { es: 'Ver', en: 'See' },
  planificar_especies: { es: 'Especies', en: 'Species' },
  planificar_historial: { es: 'Historial', en: 'History' },

  // terreno / perímetro / zonas
  terreno_titulo: { es: 'Tu terreno', en: 'Your land' },
  terreno_nombre: { es: 'Nombre de tu predio', en: 'Name of your plot' },
  terreno_nombre_ejemplo: { es: 'Ej. Huerta de abajo', en: 'E.g. Lower orchard' },
  terreno_nombre_guardar: { es: 'Guardar nombre', en: 'Save name' },
  terreno_nombre_guardado: { es: 'Nombre guardado', en: 'Name saved' },
  terreno_ubicacion_osm: { es: 'Ubicación: © OpenStreetMap contributors', en: 'Location: © OpenStreetMap contributors' },
  perimetro_nombre: { es: 'Nombre del predio (opcional)', en: 'Plot name (optional)' },
  terreno_zonas_sembrar: { es: 'Mapa de tu predio', en: 'Map of your plot' },
  terreno_mis_parcelas: { es: 'Ver mis predios', en: 'See my plots' },
  terreno_cambio_20_anios: { es: 'Cómo viene cambiando · 20 años', en: 'How it has been changing · 20 years' },
  terreno_medido: { es: 'Medido en tu predio', en: 'Measured on your plot' },
  terreno_riesgos: { es: 'Riesgos en tu predio', en: 'Risks on your plot' },
  perimetro_titulo: { es: 'Marca tu predio', en: 'Mark your plot' },
  perimetro_paso_punto: { es: 'Ubicación', en: 'Location' },
  perimetro_paso_perimetro: { es: 'Esquinas', en: 'Corners' },
  perimetro_toca_esquinas: { es: 'Toca las esquinas de tu predio', en: "Tap your plot's corners" },
  perimetro_usar_ubicacion: { es: 'Usar mi ubicación', en: 'Use my location' },
  perimetro_gps_bloqueado: {
    es: 'El permiso de ubicación está bloqueado. Actívalo en la configuración de este sitio en tu navegador, o mueve el mapa hasta tu predio.',
    en: 'Location access is blocked. Turn it on in this site\'s settings in your browser, or move the map to your plot.',
  },
  perimetro_gps_bloqueado_ios: {
    es: 'La ubicación está bloqueada. En Safari toca «aA» junto a la dirección, luego «Ajustes del sitio web» y permite la ubicación. Si sigue igual, revisa Ajustes > Privacidad > Localización. O mueve el mapa hasta tu predio.',
    en: 'Location is blocked. In Safari tap "aA" next to the address, then "Website Settings" and allow location. If it persists, check Settings > Privacy > Location Services. Or move the map to your plot.',
  },
  perimetro_gps_bloqueado_android: {
    es: 'La ubicación está bloqueada. Toca el ícono a la izquierda de la dirección, entra en «Permisos» y permite la ubicación. Si sigue igual, activa la ubicación del teléfono. O mueve el mapa hasta tu predio.',
    en: 'Location is blocked. Tap the icon to the left of the address, open "Permissions" and allow location. If it persists, turn on the phone\'s location. Or move the map to your plot.',
  },
  perimetro_gps_apagada: {
    es: 'No se pudo leer la ubicación. Revisa que la ubicación del teléfono esté activada y vuelve a intentar, o mueve el mapa hasta tu predio.',
    en: 'We could not read your location. Check that the phone\'s location is turned on and try again, or move the map to your plot.',
  },
  perimetro_analizar: { es: 'Analizar mi predio', en: 'Analyse my plot' },
  zonas_titulo: { es: 'Mapa de tu predio', en: 'Map of your plot' },
  zonas_conviene: { es: 'conviene', en: 'works well' },

  // especies / análisis
  especies_titulo: { es: 'Qué sembrar', en: 'What to plant' },
  especies_si_clima_cambia: { es: 'Si el clima cambia…', en: 'If the climate changes…' },
  especies_nada: { es: 'Nada', en: 'Nothing' },
  especies_algo: { es: 'Algo', en: 'Some' },
  especies_mucho: { es: 'Mucho', en: 'A lot' },
  especies_precision: { es: 'Confianza', en: 'Confidence' },
  analisis_compatible: { es: 'Compatible con tu terreno', en: 'Compatible with your land' },
  analisis_variedad: { es: 'Variedad', en: 'Variety' },
  analisis_variedad_placeholder: { es: 'Escribe tu variedad', en: 'Type your variety' },
  analisis_rendimiento: { es: 'Cuánto rinde si el clima…', en: 'Yield if the climate…' },
  analisis_sigue_igual: { es: 'Sigue igual', en: 'Stays the same' },
  analisis_cambia_algo: { es: 'Cambia algo', en: 'Changes a bit' },
  analisis_cambia_mucho: { es: 'Cambia mucho', en: 'Changes a lot' },
  analisis_sus_fases: { es: 'Sus fases', en: 'Its stages' },
  analisis_usar_plan: { es: 'Usar en mi plan', en: 'Use in my plan' },

  // historial / plan / red
  historial_titulo: { es: 'Lo que sembraste', en: 'What you planted' },
  historial_agregar_temporada: { es: 'Agregar temporada', en: 'Add season' },
  historial_que_siembro: { es: '¿Qué siembro ahora?', en: 'What should I plant now?' },

  // fuentes
  fuentes_titulo: { es: '¿De dónde salen los datos?', en: 'Where does the data come from?' },
  fuentes_mas_precision: { es: 'Datos más exactos: marca tu predio', en: 'More accurate data: mark your plot' },
}

// Los textos por grupo de pantallas viven en i18n/textos/*.ts, con la clave prefijada por su grupo.
export const diccionario: Record<string, { es: string; en: string }> = {
  ...base,
  ...textosLib,
  ...textosAnalisis,
  ...textosGanado,
  ...textosAgua,
  ...textosSol,
  ...textosInicio,
  ...textosOnboarding,
  ...textosInfra,
  ...textosTareas,
  ...textosComun,
  ...textosNavegacion,
  ...textosVocaciones,
  ...textosEtapas,
}

// Idioma en uso para el código que no es un componente (lib/*.ts): lo fija el I18nProvider en cada
// render, igual que lib/nombres.ts. Un componente que muestre texto debe llamar a useI18n() para
// volver a pintarse cuando cambia el idioma.
let idiomaActivo: Idioma = 'es'

export function fijarIdioma(idioma: Idioma): void {
  idiomaActivo = idioma
}

export function idiomaVigente(): Idioma {
  return idiomaActivo
}

// Formato local de fechas y números: es-CL para español, en-US para inglés.
export function localeVigente(): string {
  return idiomaActivo === 'en' ? 'en-US' : 'es-CL'
}

export type Variables = Record<string, string | number>

// Reemplaza {nombre} por su valor. Una clave sin entrada se devuelve tal cual, para que se note.
export function traducir(idioma: Idioma, clave: string, variables?: Variables): string {
  const entrada = diccionario[clave]
  if (!entrada) return clave
  const texto = entrada[idioma]
  return variables ? texto.replace(/\{(\w+)\}/g, (_, k: string) => (k in variables ? String(variables[k]) : `{${k}}`)) : texto
}

export function tr(clave: string, variables?: Variables): string {
  return traducir(idiomaActivo, clave, variables)
}
