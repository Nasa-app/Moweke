# Moweke (mogen)

## Interfaz

Antes de crear o cambiar una pantalla o un componente de `frontend/`, lee `docs/diseno/DISENO.md` y, si toca el mapa,
`docs/diseno/capas-mapa.md`. Compara con las capturas de `docs/diseno/referencias/`.

- Colores, tamaños, radios y sombras solo desde `frontend/src/styles/tokens.css`. Si falta uno, agrégalo ahí con nombre.
- Reusa los componentes y clases `ps-*` existentes antes de crear otros. No agregues librerías de UI, íconos ni gráficos.
- Todo texto visible va por `t()` con versión `es` y `en`.
- Si cambias cómo se ve algo, actualiza la guía en el mismo PR.
