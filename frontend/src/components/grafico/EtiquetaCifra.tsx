// El número grande con su unidad, en una tarjeta de color: lo primero que se lee de un dato. Es texto de verdad (no va
// dentro de un SVG): se lee con lector de pantalla y sigue el idioma.
export function EtiquetaCifra({ cifra, unidad, tono = 'neutro' }: { cifra: string; unidad: string; tono?: 'neutro' | 'alerta' }) {
  const alerta = tono === 'alerta'
  return (
    <div
      style={{
        display: 'inline-flex',
        flexDirection: 'column',
        alignItems: 'center',
        padding: '6px 12px',
        borderRadius: 16,
        border: `2px solid ${alerta ? 'var(--semaforo-rojo)' : 'var(--carbon)'}`,
        background: alerta ? 'var(--semaforo-rojo)' : 'var(--hundido)',
        color: alerta ? 'var(--sobre-verde)' : 'var(--carbon)',
        lineHeight: 1.05,
        textAlign: 'center',
        maxWidth: '100%',
        boxSizing: 'border-box',
      }}
    >
      <span style={{ fontSize: 'var(--fs-2xl)', fontWeight: 'var(--fw-titulo)', fontVariantNumeric: 'tabular-nums' }}>{cifra}</span>
      <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' }}>{unidad}</span>
    </div>
  )
}
