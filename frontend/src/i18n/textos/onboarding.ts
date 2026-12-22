export const textos: Record<string, { es: string; en: string }> = {
  // portada
  portada_logo_alt: {
    es: 'Logo de mogen: una planta con raíces entre el sol y la lluvia',
    en: 'mogen logo: a plant with roots between the sun and the rain',
  },

  portada_ingresar: { es: 'Ingresar mi campo', en: 'Add my farm' },
  portada_tiempo: { es: 'Solo ver el tiempo', en: 'Just see the weather' },

  // potencial del campo y lo que ya hay en él
  onb_potencial_titulo: { es: 'El potencial de tu campo', en: "Your farm's potential" },
  onb_potencial_espera: { es: 'Estamos reuniendo su clima y su suelo. La primera vez tarda unos minutos.', en: 'We are gathering its weather and soil. The first time takes a few minutes.' },
  onb_potencial_mientras: { es: 'Seguir mientras llega', en: 'Continue while it arrives' },
  onb_potencial_toca: { es: 'Toca un uso para ver por qué.', en: 'Tap a use to see why.' },
  onb_potencial_y: { es: '{varios} y {ultimo}', en: '{varios} and {ultimo}' },
  onb_potencial_muy_bueno: { es: 'Tu campo es muy bueno para {usos}', en: 'Your farm is very good for {usos}' },
  onb_potencial_bueno: { es: 'Tu campo es bueno para {usos}', en: 'Your farm is good for {usos}' },
  onb_potencial_regular: { es: 'Tu campo es regular para {usos}', en: 'Your farm is fair for {usos}' },
  onb_potencial_dificil: { es: 'Tu campo es difícil para {usos}', en: 'Your farm is hard for {usos}' },
  onb_potencial_cultivos: { es: 'Cultivos que mejor se dan', en: 'Crops that grow best' },
  onb_potencial_sin_especies: { es: 'Ningún cultivo se da bien aquí sin mejoras. En Mi campo ves qué lo frena.', en: 'No crop does well here without improvements. My farm shows what holds it back.' },
  onb_tengo_titulo: { es: '¿Ya tienes cultivos o animales?', en: 'Do you already have crops or animals?' },
  onb_tengo_detalle: { es: 'Agrégalos para saber qué hacer cada día. Si no tienes, sigue a Hoy.', en: 'Add them to know what to do each day. If you have none, go on to Today.' },
  onb_tengo_agregar: { es: 'Agregar', en: 'Add' },
  onb_tengo_ninguno: { es: 'Ninguno todavía', en: 'None yet' },
  onb_tengo_error: { es: 'No cargó', en: "Didn't load" },
  onb_tengo_error_detalle: { es: 'No pudimos leer lo que ya registraste. Puedes seguir a Hoy.', en: 'We could not read what you already added. You can go on to Today.' },
  onb_antes_guardar: { es: 'Guardar', en: 'Save' },

  // explorar
  explorar_humedad: { es: 'Humedad', en: 'Humidity' },
  explorar_lluvia: { es: 'Lluvia', en: 'Rain' },
  explorar_viento: { es: 'Viento', en: 'Wind' },
  explorar_hoy_fecha: { es: 'Hoy · {fecha}', en: 'Today · {fecha}' },
  explorar_nov_heladas: { es: 'Heladas', en: 'Frost' },
  explorar_helada_dia: { es: 'Posible el {dia}', en: 'Possible on {dia}' },
  explorar_helada_ninguna: { es: 'Sin heladas esta semana', en: 'No frost this week' },
  explorar_pronostico: { es: 'Pronóstico', en: 'Forecast' },
  explorar_sin_datos: { es: 'No pudimos traer el tiempo de tu zona. Prueba de nuevo en un rato.', en: 'We could not get the weather for your area. Try again in a while.' },
  explorar_cargando: { es: 'Buscando el tiempo de tu zona…', en: 'Looking up the weather for your area…' },
  explorar_tu_ubicacion: { es: 'Tu ubicación', en: 'Your location' },
  explorar_sin_ubicacion: { es: 'Permite la ubicación para ver el tiempo donde estás.', en: 'Allow location access to see the weather where you are.' },
  explorar_reintentar_ubicacion: { es: 'Usar mi ubicación', en: 'Use my location' },
  explorar_alertas_titulo: { es: 'Alertas de tu predio', en: 'Alerts for your plot' },
  explorar_alertas_ver: { es: 'Ver todas', en: 'See all' },
  explorar_alertas_ninguna: { es: 'Sin cambios fuertes de clima hasta el {fecha}.', en: 'No strong weather changes until {fecha}.' },
  explorar_alertas_sin_datos: { es: 'Todavía no hay clima de tu predio para avisarte.', en: 'There is no weather for your plot yet to warn you.' },
  explorar_alertas_fallo: { es: 'No pudimos revisar el clima de tu predio.', en: 'We could not check the weather for your plot.' },
  alerta_clima_helada: { es: 'Helada', en: 'Frost' },
  alerta_clima_calor: { es: 'Calor fuerte', en: 'Strong heat' },
  alerta_clima_lluvia_fuerte: { es: 'Lluvia fuerte', en: 'Heavy rain' },
  alerta_clima_calentamiento_brusco: { es: 'Sube la temperatura de golpe', en: 'Sudden warm-up' },
  alerta_clima_enfriamiento_brusco: { es: 'Baja la temperatura de golpe', en: 'Sudden cool-down' },
  alerta_clima_helada_fuerte: { es: 'Helada fuerte', en: 'Hard frost' },
  alerta_clima_valor_temp: { es: '{valor}°', en: '{valor}°' },
  alerta_clima_valor_salto: { es: '{valor}° de un día al otro', en: '{valor}° from one day to the next' },
  alerta_clima_valor_lluvia: { es: '{valor} mm en un día', en: '{valor} mm in one day' },
  explorar_fuente_1: { es: 'Pronóstico de modelo, no medición:', en: 'Model forecast, not a measurement:' },

  // onboarding: qué sembraste antes
  onb_antes_esta: { es: 'Esta temporada', en: 'This season' },
  onb_antes_pasado: { es: 'Año pasado', en: 'Last year' },
  onb_antes_hace2: { es: 'Hace 2 años', en: '2 years ago' },
  onb_antes_papa: { es: 'Papa', en: 'Potato' },
  onb_antes_ajo: { es: 'Ajo', en: 'Garlic' },
  onb_antes_haba: { es: 'Haba', en: 'Fava bean' },
  onb_antes_avena: { es: 'Avena', en: 'Oats' },
  onb_antes_nada: { es: 'Nada', en: 'Nothing' },
  onb_antes_otro: { es: 'Otro', en: 'Other' },
  onb_antes_parcela: { es: 'Sobre tu predio (opcional)', en: 'About your plot (optional)' },
  onb_antes_sector: { es: 'Sector o localidad', en: 'Area or village' },
  onb_antes_sector_ejemplo: { es: 'Por ejemplo, Aucar', en: 'For example, Aucar' },

  // perímetro
  perimetro_sub: {
    es: 'Mueve el mapa hasta tu predio y toca cada esquina. Puedes arrastrar una esquina para corregirla.',
    en: 'Move the map to your plot and tap each corner. You can drag a corner to fix it.',
  },
  perimetro_sin_gps: {
    es: 'Este dispositivo no entrega ubicación. Mueve el mapa hasta tu predio.',
    en: "This device can't give us your location. Move the map to your plot.",
  },
  perimetro_gps_fallo: {
    es: 'No se pudo obtener tu ubicación. Mueve el mapa hasta tu predio.',
    en: "We couldn't get your location. Move the map to your plot.",
  },
  perimetro_error_guardar: {
    es: 'No se pudo guardar el predio. Revisa las esquinas que marcaste e intenta otra vez.',
    en: 'We could not save the plot. Check the corners you marked and try again.',
  },
  perimetro_esquina_una: { es: '1 esquina', en: '1 corner' },
  perimetro_esquinas: { es: '{n} esquinas', en: '{n} corners' },
  perimetro_borrar: { es: 'Borrar', en: 'Clear' },
  perimetro_medida: {
    es: 'Mueve las esquinas: el predio debe medir entre {min} y {max} hectáreas.',
    en: 'Move the corners: the plot must be between {min} and {max} hectares.',
  },

  // reportar
  reportar_fase_brote: { es: 'Brote', en: 'Sprout' },
  reportar_fase_hojas: { es: 'Hojas', en: 'Leaves' },
  reportar_fase_flor: { es: 'Flor', en: 'Flower' },
  reportar_fase_fruto: { es: 'Fruto o raíz', en: 'Fruit or root' },
  reportar_fase_amarilla: { es: 'Amarilla', en: 'Yellowing' },
  reportar_fase_cosecha: { es: 'Cosecha', en: 'Harvest' },
  reportar_sin_cultivo_titulo: { es: 'Todavía no tienes un cultivo', en: "You don't have a crop yet" },
  reportar_sin_cultivo_sub: {
    es: 'Para contarnos cómo va, primero dinos qué sembraste.',
    en: 'To tell us how it is going, first tell us what you planted.',
  },
  reportar_agregar_siembra: { es: 'Agregar qué sembraste', en: 'Add what you planted' },
  reportar_titulo_especie: { es: '¿Cómo está tu {especie}?', en: 'How is your {especie} doing?' },
  reportar_grupo: { es: 'Etapa de tu cultivo', en: 'Stage of your crop' },
  reportar_leyenda: { es: 'Elige la etapa que más se parece', en: 'Choose the stage that looks most like yours' },

  // observación
  observacion_hoy_por_defecto: {
    es: 'Hoy por defecto. Cámbiala si lo viste otro día.',
    en: 'Today by default. Change it if you saw it on another day.',
  },
  observacion_color_verde: { es: 'Verde', en: 'Green' },
  observacion_color_amarillo: { es: 'Amarillo', en: 'Yellow' },
  observacion_color_seco: { es: 'Seco', en: 'Dry' },
  observacion_senal_una: { es: '{n} señal', en: '{n} sign' },
  observacion_senales: { es: '{n} señales', en: '{n} signs' },

  // confirmación
  confirmacion_en_telefono: { es: 'Tu reporte quedó guardado en tu teléfono y se enviará solo.', en: 'Your report is saved on your phone and will be sent automatically.' },
  confirmacion_corregir: { es: 'Corregir el reporte', en: 'Correct the report' },
  confirmacion_senal: { es: 'Tu aviso ayuda a confirmar lo que se ve en la zona.', en: 'Your notice helps confirm what is seen in the area.' },
  confirmacion_senal_detalle: { es: 'Ya está registrado en tu zona', en: 'It is now recorded for your area' },
  confirmacion_enviado: { es: 'Enviado', en: 'Sent' },
  confirmacion_enviado_detalle: { es: 'Ya está en el registro de tu cultivo', en: 'It is now in your crop record' },
  confirmacion_guardado: { es: 'Guardado', en: 'Saved' },
  confirmacion_en_cola: { es: 'En tu cola, se sube cuando haya señal', en: 'In your queue, it uploads when there is signal' },

  // ruta privada
  ruta_privada_titulo: { es: 'No pudimos conectar', en: "We couldn't connect" },
  ruta_privada_sub: { es: 'Revisa tu conexión e inténtalo de nuevo.', en: 'Check your connection and try again.' },
}
