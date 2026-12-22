// A qué pestaña del menú inferior pertenece cada pantalla, y en cuáles el menú se esconde.

export type Seccion = 'hoy' | 'campo' | 'planificar' | 'ayuda'

// Una pantalla pertenece a la pestaña desde la que se llega a ella. Las que no aparecen (por ejemplo /fuentes, que se
// abre desde varios lados) no marcan ninguna.
const SECCIONES: ReadonlyArray<readonly [Seccion, readonly string[]]> = [
  // Planificar va antes que Mi campo: el agua, el sol y las obras viven bajo /terreno pero se deciden desde Planificar.
  ['planificar', ['/planificar', '/terreno/infra', '/terreno/agua', '/terreno/sol-viento']],
  ['ayuda', ['/ayuda', '/perfil', '/fuentes']],
  ['hoy', ['/hoy', '/alertas', '/clima', '/reportar']],
  ['campo', ['/campo', '/cultivo', '/ganado', '/terreno', '/especies', '/historial']],
]

function incluye(base: string, pathname: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`)
}

export function seccionDe(pathname: string): Seccion | null {
  for (const [seccion, rutas] of SECCIONES) {
    if (rutas.some((r) => incluye(r, pathname))) return seccion
  }
  return null
}

// Flujos de una sola tarea (iniciar sesión, el alta, marcar el perímetro, llenar una observación): el menú compite con su
// botón principal y ofrece salidas que dejarían la tarea a medias. Se vuelve al terminar o con "Volver".
const SIN_MENU: readonly string[] = ['/sesion', '/explorar', '/onboarding', '/terreno/perimetro', '/reportar/observacion']

export function rutaSinMenu(pathname: string): boolean {
  return pathname === '/' || SIN_MENU.some((r) => incluye(r, pathname))
}
