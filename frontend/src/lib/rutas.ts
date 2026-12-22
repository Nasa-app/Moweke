// A qué pestaña del menú inferior pertenece cada pantalla, y en cuáles el menú se esconde.

export type Seccion = 'hoy' | 'cultivos' | 'animales' | 'campo'

// Una pantalla pertenece a la pestaña desde la que se llega a ella. Las que no aparecen (la cuenta, la ayuda y las
// fuentes, que se abren desde cualquier pestaña) no marcan ninguna.
const SECCIONES: ReadonlyArray<readonly [Seccion, readonly string[]]> = [
  ['hoy', ['/hoy', '/alertas', '/clima']],
  ['cultivos', ['/cultivo', '/especies', '/reportar']],
  ['animales', ['/ganado']],
  // Mejorar mi campo (/planificar) y sus obras se deciden mirando el campo.
  ['campo', ['/campo', '/historial', '/terreno', '/planificar']],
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
const SIN_MENU: readonly string[] = ['/sesion', '/explorar', '/onboarding', '/terreno/perimetro', '/campo/potrero/nuevo', '/reportar/observacion']

export function rutaSinMenu(pathname: string): boolean {
  return pathname === '/' || SIN_MENU.some((r) => incluye(r, pathname))
}
