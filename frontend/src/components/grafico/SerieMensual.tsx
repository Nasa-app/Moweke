import { nombreMes } from '../../lib/formato'

export interface MarcaMes {
  mes: number
  color: string
}

const ANCHO = 288
const ALTO = 76
const MARGEN = 8

// Doce valores (enero a diciembre) dibujados como curva o como barras, con los meses que importan marcados. Las cifras
// van en el texto de la tarjeta: aquí solo se ve la forma del año. Las iniciales de los meses son HTML para que se lean
// nítidas y sigan el idioma.
//
// `comparar` dibuja una segunda serie de barras al lado (lluvia contra lo que pide el cultivo, sol contra consumo), y
// `rotulos` pone una cifra bajo los meses que la necesitan ("-60" donde falta agua): el número va donde se actúa.
export function SerieMensual({
  valores,
  tipo,
  color,
  marcas,
  ariaLabel,
  comparar,
  rotulos,
}: {
  valores: number[]
  tipo: 'curva' | 'barras'
  color: string
  marcas: MarcaMes[]
  ariaLabel: string
  comparar?: { valores: number[]; color: string }
  rotulos?: (string | null)[]
}) {
  if (valores.length !== 12) return null
  const otra = tipo === 'barras' && comparar && comparar.valores.length === 12 ? comparar : null
  const base = tipo === 'barras' ? 0 : Math.min(...valores)
  const tope = Math.max(...valores, ...(otra ? otra.valores : []))
  const rango = tope - base || 1
  const alto = ALTO - MARGEN * 2
  const paso = ANCHO / 12
  const x = (i: number) => paso * i + paso / 2
  const y = (v: number) => MARGEN + alto - ((v - base) / rango) * alto
  const marcaDe = (i: number) => marcas.find((m) => m.mes === i)
  const cruzaCero = tipo === 'curva' && Math.min(...valores) < 0 && tope > 0

  return (
    <div>
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} role="img" aria-label={ariaLabel} style={{ display: 'block', width: '100%', height: 'auto' }}>
        {cruzaCero ? <line x1={0} x2={ANCHO} y1={y(0)} y2={y(0)} stroke="var(--carbon)" strokeWidth={0.8} strokeDasharray="3 3" /> : null}
        {tipo === 'barras' && otra
          ? valores.map((v, i) => {
              const h = Math.max(2, MARGEN + alto - y(v))
              const h2 = Math.max(2, MARGEN + alto - y(otra.valores[i]))
              return (
                <g key={i}>
                  <rect x={x(i) - 9} y={MARGEN + alto - h} width={8} height={h} rx={2} fill={color} />
                  <rect x={x(i) + 1} y={MARGEN + alto - h2} width={8} height={h2} rx={2} fill={otra.color} />
                </g>
              )
            })
          : tipo === 'barras'
          ? valores.map((v, i) => {
              const m = marcaDe(i)
              const h = Math.max(2, MARGEN + alto - y(v))
              return <rect key={i} x={x(i) - 8} y={MARGEN + alto - h} width={16} height={h} rx={3} fill={m ? m.color : color} opacity={m ? 1 : 0.55} />
            })
          : (
            <>
              <path d={`M ${x(0)} ${ALTO - MARGEN} ${valores.map((v, i) => `L ${x(i)} ${y(v)}`).join(' ')} L ${x(11)} ${ALTO - MARGEN} Z`} fill={color} opacity={0.18} />
              <polyline points={valores.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
              {marcas.map((m) => (
                <circle key={m.mes} cx={x(m.mes)} cy={y(valores[m.mes])} r={5.5} fill={m.color} stroke="var(--blanco)" strokeWidth={2} />
              ))}
            </>
          )}
      </svg>
      <div aria-hidden="true" style={{ display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', textAlign: 'center', fontSize: 'var(--fs-xs)', color: 'var(--texto-tenue)' }}>
        {valores.map((_, i) => (
          <span key={i} style={{ fontWeight: marcaDe(i) ? 'var(--fw-fuerte)' : 'var(--fw-normal)', color: marcaDe(i) ? 'var(--carbon)' : undefined }}>
            {nombreMes(i).charAt(0).toUpperCase()}
          </span>
        ))}
      </div>
      {rotulos && rotulos.some(Boolean) ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', textAlign: 'center', fontSize: 'var(--fs-xs)', fontWeight: 'var(--fw-fuerte)', color: 'var(--riesgo-texto)' }}>
          {valores.map((_, i) => (
            <span key={i}>{rotulos[i] ?? ''}</span>
          ))}
        </div>
      ) : null}
    </div>
  )
}
