import { useState, type ReactNode } from 'react'

// Tabla de dos columnas (dato | valor) y desplegable con resumen a la derecha: la lectura base del módulo de agua.
export function TablaDatos({ filas }: { filas: [ReactNode, ReactNode][] }) {
  return (
    <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '1fr auto', fontSize: 'var(--fs-sm)' }}>
      {filas.map(([dato, valor], i) => (
        <div key={i} style={{ display: 'contents' }}>
          <dt style={{ padding: 'var(--space-2) 0', borderTop: i ? '1px solid var(--linea)' : undefined, color: 'var(--texto-tenue)' }}>{dato}</dt>
          <dd style={{ margin: 0, padding: 'var(--space-2) 0 var(--space-2) var(--space-4)', borderTop: i ? '1px solid var(--linea)' : undefined, fontWeight: 'var(--fw-fuerte)', textAlign: 'right' }}>{valor}</dd>
        </div>
      ))}
    </dl>
  )
}

export function TablaColumnas({ columnas, filas }: { columnas: string[]; filas: ReactNode[][] }) {
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--fs-sm)' }}>
      <thead>
        <tr>{columnas.map((c, i) => <th key={c} style={{ textAlign: i ? 'right' : 'left', padding: 'var(--space-2) 0', color: 'var(--texto-tenue)', fontWeight: 'var(--fw-fuerte)', borderBottom: '1px solid var(--linea)' }}>{c}</th>)}</tr>
      </thead>
      <tbody>
        {filas.map((f, j) => (
          <tr key={j}>{f.map((v, i) => <td key={i} style={{ textAlign: i ? 'right' : 'left', padding: 'var(--space-2) 0', fontWeight: i ? 'var(--fw-medio)' : 'var(--fw-fuerte)', borderBottom: j < filas.length - 1 ? '1px solid var(--linea)' : undefined }}>{v}</td>)}</tr>
        ))}
      </tbody>
    </table>
  )
}

export function Desplegable({ titulo, resumen, abierto, nivel = 3, boton, children }: { titulo: string; boton?: boolean; resumen?: ReactNode; abierto?: boolean; nivel?: 2 | 3; children: ReactNode }) {
  const [abiertoAhora, setAbierto] = useState(!!abierto)
  return (
    <details open={abierto || undefined} onToggle={(e) => setAbierto((e.currentTarget as HTMLDetailsElement).open)} className={boton ? 'ps-detalle-boton' : undefined} style={boton ? undefined : { borderTop: '1px solid var(--linea)' }}>
      <summary style={{ cursor: 'pointer', display: 'flex', alignItems: 'baseline', gap: 'var(--space-3)', padding: 'var(--space-3) 0', fontWeight: 'var(--fw-fuerte)', fontSize: nivel === 2 ? 'var(--fs-lg)' : 'var(--fs-sm)', listStyle: 'none' }}>
        <span aria-hidden="true" style={{ display: 'inline-block', width: 12, transform: abiertoAhora ? 'rotate(90deg)' : undefined, transition: 'transform .15s', color: 'var(--verde)' }}>▸</span>
        <span style={{ flex: 1 }}>{titulo}</span>
        {resumen ? <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', color: 'var(--texto-tenue)' }}>{resumen}</span> : null}
      </summary>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', paddingBottom: 'var(--space-4)' }}>{children}</div>
    </details>
  )
}
