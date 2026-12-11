import type { AlertaGanado } from '../../lib/api'
import { DibujoOveja } from './DibujoOveja'

// El dibujo grande de cada tipo de alerta: reemplaza al ícono chico. Frío, calor y esquila reciente.
const FONDO: Record<AlertaGanado['severidad'], string> = { info: 'var(--hundido)', atencion: 'var(--precaucion-fondo)', alta: 'var(--riesgo-fondo)', critica: 'var(--riesgo-fondo)' }

export function IlustracionAlerta({ tipo, severidad }: { tipo: AlertaGanado['tipo']; severidad: AlertaGanado['severidad'] }) {
  return (
    <svg width={72} height={72} viewBox="0 0 72 72" aria-hidden="true" focusable="false" style={{ flex: 'none' }}>
      <circle cx={36} cy={36} r={35} fill={FONDO[severidad]} />
      {tipo === 'frio' ? (
        <g stroke="var(--agua)" strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" fill="none">
          {[0, 60, 120].map((a) => (
            <g key={a} transform={`rotate(${a} 36 36)`}>
              <line x1={36} y1={12} x2={36} y2={60} />
              <path d="M30 19l6 6 6-6M30 53l6-6 6 6" strokeWidth={2.5} />
            </g>
          ))}
        </g>
      ) : null}
      {tipo === 'calor' ? (
        <g stroke="var(--ilus-sol)" strokeWidth={4} strokeLinecap="round">
          <circle cx={36} cy={36} r={12} fill="var(--ilus-sol)" stroke="none" />
          {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
            <line key={a} x1={36 + 18 * Math.cos((a * Math.PI) / 180)} y1={36 + 18 * Math.sin((a * Math.PI) / 180)} x2={36 + 26 * Math.cos((a * Math.PI) / 180)} y2={36 + 26 * Math.sin((a * Math.PI) / 180)} />
          ))}
        </g>
      ) : null}
      {tipo === 'post_esquila' ? (
        <>
          <DibujoOveja x={9} y={27} escala={0.9} />
          <g transform="translate(34 4) scale(0.8)" stroke="var(--semaforo-rojo)" strokeWidth={2.5} strokeLinecap="round" fill="none">
            <path d="M6 12l20 18M6 30l20-18" />
            <circle cx={29} cy={9} r={3.5} />
            <circle cx={29} cy={33} r={3.5} />
          </g>
        </>
      ) : null}
    </svg>
  )
}
