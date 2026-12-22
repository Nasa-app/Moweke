import { useEffect, useState } from 'react'
import { listarParcelas, type ParcelaResumen } from '../lib/api'
import { numero } from '../lib/formato'
import { usePredio } from '../state/PredioContext'
import { useI18n } from '../i18n'

// Elige con qué predio se trabaja; con uno solo no hay nada que elegir. Marcar otro está en Mis predios (Mi campo). El
// predio activo es el que miran Hoy, Cultivos, Animales, Mi campo y Qué sembrar.
export function SelectorParcelas() {
  const { t } = useI18n()
  const { idParcela, setParcelaActiva, setCultivoActivo } = usePredio()
  const [parcelas, setParcelas] = useState<ParcelaResumen[]>([])

  useEffect(() => {
    let vigente = true
    listarParcelas()
      .then((r) => vigente && setParcelas(r.parcelas))
      .catch(() => vigente && setParcelas([]))
    return () => {
      vigente = false
    }
  }, [])

  if (parcelas.length < 2) return null

  function elegir(id: number) {
    if (id === idParcela) return
    setParcelaActiva(id)
    setCultivoActivo(null)
  }

  return (
    <div role="radiogroup" aria-label={t('selector_parcela_aria')} className="ps-pad-16" style={{ marginTop: 'var(--space-2)', display: 'flex', gap: 'var(--space-2)', overflowX: 'auto' }}>
      {parcelas.map((p, i) => {
        const activa = p.id === idParcela
        return (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={activa}
            onClick={() => elegir(p.id)}
            className={`ps-pill ${activa ? 'activo' : ''}`}
            style={{ padding: '0 16px', minHeight: 44, flexShrink: 0, whiteSpace: 'nowrap' }}
          >
            {p.nombre ? t('selector_parcela_nombre', { nombre: p.nombre, ha: numero(p.hectareas, 2) }) : t('selector_parcela_n', { n: i + 1, ha: numero(p.hectareas, 2) })}
          </button>
        )
      })}
    </div>
  )
}
