import { useEffect, useState, type ReactNode } from 'react'
import { BarraSuperior, Titulo } from './Screen'
import { verParcela } from '../lib/api'
import { numero } from '../lib/formato'
import { usePredio } from '../state/PredioContext'
import { useI18n } from '../i18n'

// Piezas comunes de las pantallas de "Planificar infraestructura" (docs/diseno/DISENO.md, sección 6).

// Barra con volver al índice y la superficie del predio a la derecha, y el título de la pantalla.
export function EncabezadoInfra({ titulo, volverA = '/terreno/infra' }: { titulo: string; volverA?: string }) {
  const { idParcela } = usePredio()
  const [ha, setHa] = useState<number | null>(null)
  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    verParcela(idParcela).then((p) => vigente && setHa(p.hectareas)).catch(() => {})
    return () => {
      vigente = false
    }
  }, [idParcela])
  return (
    <>
      <BarraSuperior volverA={volverA} derecha={ha !== null ? <span className="ps-contexto">{numero(ha, 2)} ha</span> : undefined} />
      <Titulo>{titulo}</Titulo>
    </>
  )
}

// Cifra principal: rótulo, cifra grande con su unidad más chica al lado y una frase de lectura. `agua` la pinta azul.
export function CifraInfra({ rotulo, cifra, unidad, lectura, agua }: { rotulo: string; cifra: string; unidad: string; lectura?: ReactNode; agua?: boolean }) {
  return (
    <div
      className={agua ? undefined : 'ps-card'}
      style={{
        ...(agua ? { background: 'var(--agua)', color: 'var(--blanco)', borderRadius: 'var(--radius-pildora)' } : {}),
        padding: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)',
      }}
    >
      <span style={{ fontSize: 'var(--fs-md)', fontWeight: 'var(--fw-fuerte)' }}>{rotulo}</span>
      <span>
        <span className="ps-cifra">{cifra}</span>
        <span style={{ fontSize: 'var(--fs-xl)', fontWeight: 'var(--fw-fuerte)', marginLeft: 'var(--space-2)' }}>{unidad}</span>
      </span>
      {lectura ? <span style={{ fontSize: 'var(--fs-md)', lineHeight: 1.45 }}>{lectura}</span> : null}
    </div>
  )
}

// Lista de lo que se revisa en terreno. Una clave sin texto se muestra legible en vez de quedar oculta.
export function ListaVerificar({ claves }: { claves: string[] }) {
  const { t } = useI18n()
  const unicas = [...new Set(claves)]
  return (
    <ul className="ps-cuerpo" style={{ margin: 0, paddingLeft: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
      {unicas.map((k) => {
        const texto = t(`infra_verificar_${k}`)
        return <li key={k}>{texto === `infra_verificar_${k}` ? k.replace(/_/g, ' ') : texto}</li>
      })}
    </ul>
  )
}

export function CampoNumero({ etiqueta, nota, valor, onCambio, entero }: { etiqueta: string; nota?: string; valor: string; onCambio: (v: string) => void; entero?: boolean }) {
  return (
    <label className="ps-etiqueta">
      {etiqueta}
      <input className="ps-campo" inputMode={entero ? 'numeric' : 'decimal'} value={valor} onChange={(e) => onCambio(e.target.value)} />
      {nota ? <span className="ps-nota" style={{ fontWeight: 'var(--fw-medio)' }}>{nota}</span> : null}
    </label>
  )
}

// Opciones excluyentes como pestañas (sí/no, cultivo/ganado, opción 1/2/3).
export function Opciones<V extends string | number | boolean | null>({ etiqueta, opciones, valor, onCambio }: { etiqueta: string; opciones: { valor: V; texto: string }[]; valor: V; onCambio: (v: V) => void }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
      <span style={{ fontSize: 'var(--fs-md)', fontWeight: 'var(--fw-fuerte)' }}>{etiqueta}</span>
      <div role="group" aria-label={etiqueta} className="ps-grupo-pestanas" style={{ ['--columnas' as string]: Math.min(4, opciones.length) }}>
        {opciones.map((o) => (
          <button key={String(o.valor)} type="button" aria-pressed={valor === o.valor} onClick={() => onCambio(o.valor)} className={`ps-pill ${valor === o.valor ? 'activo' : ''}`}>
            {o.texto}
          </button>
        ))}
      </div>
    </div>
  )
}

// Leyenda del mapa en una fila (texto 16, peso 800), con la misma muestra que se dibuja: línea 22×5, punto 14 con
// borde blanco, área 22×12. Una línea punteada se muestra con rayas.
export interface MuestraLeyenda { forma: 'linea' | 'punto' | 'area'; color: string; punteada?: boolean; texto: string }
export function LeyendaMapa({ items }: { items: MuestraLeyenda[] }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2) var(--space-5)', fontSize: 'var(--fs-md)', fontWeight: 'var(--fw-titulo)' }}>
      {items.map((m) => (
        <span key={m.texto} style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <span
            aria-hidden="true"
            style={m.forma === 'punto'
              ? { width: 14, height: 14, borderRadius: 7, background: m.color, border: '2px solid var(--blanco)', boxShadow: '0 0 0 1px var(--borde-control)' }
              : m.forma === 'area'
                ? { width: 22, height: 12, borderRadius: 3, background: m.color, boxShadow: '0 0 0 1px var(--borde-control)' }
                : { width: 22, height: 5, borderRadius: 3, background: m.punteada ? `repeating-linear-gradient(to right, ${m.color} 0 5px, transparent 5px 9px)` : m.color, boxShadow: '0 0 0 1px var(--borde-control)' }}
          />
          {m.texto}
        </span>
      ))}
    </div>
  )
}
