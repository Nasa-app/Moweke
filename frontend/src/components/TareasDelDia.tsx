import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { canalDesague, leerConfigAgua, type LoteEvaluado, type OpcionesDesague } from '../lib/api'
import { armarTareas, estaHecha, type CultivoDelDia, type Tarea } from '../lib/tareas'
import { textoTarea } from '../lib/textoTarea'
import { leer } from '../state/storage'
import { useHechas } from '../state/useHechas'
import { useI18n } from '../i18n'
import { Fila, Principal } from './Accion'
import { Aviso } from './Aviso'
import { AnilloValor } from './grafico/AnilloValor'
import { IconoCheck } from './icons'

// Lluvia que sobra en los próximos días, con las medidas del canal que el productor guardó (las mismas de Agua del
// predio). Si no se puede leer, no hay tarea de desagüe: la tarjeta completa sigue en Agua del predio.
function useExcesos(idParcela: number) {
  const [excesos, setExcesos] = useState<{ fecha: string; exceso_mm: number; horas: number | null }[]>([])
  useEffect(() => {
    let vigente = true
    leerConfigAgua(idParcela)
      .then((c) => c.desague ?? {})
      .catch(() => leer<OpcionesDesague>(`desague_${idParcela}`, {}))
      .then((op) => canalDesague(idParcela, op))
      .then((d) => vigente && setExcesos(d.proximos_excesos))
      .catch(() => vigente && setExcesos([]))
    return () => {
      vigente = false
    }
  }, [idParcela])
  return excesos
}

// En Hoy: la tarea más urgente en grande con su botón y las que siguen en una lista, cada una con el suyo. `extra` son
// filas que no son tareas (los avisos). Se monta con `key` por predio.
export function TareasDelDia({ hoy, idParcela, cultivos, lotes, onCambio, onCultivo, extra }: {
  hoy: string
  idParcela: number
  cultivos: CultivoDelDia[]
  lotes: LoteEvaluado[]
  onCambio: () => void
  onCultivo: (id: number, especie: string) => void
  extra?: ReactNode
}) {
  const { t } = useI18n()
  const excesos = useExcesos(idParcela)
  const { hechas, cambiar, enviando, error } = useHechas(hoy, onCambio)

  const tareas = armarTareas({ hoy, idParcela, cultivos, excesos, lotes })
  const pendientes = tareas.filter((x) => !estaHecha(x, hechas))
  const listas = tareas.filter((x) => estaHecha(x, hechas))
  const [principal, ...despues] = pendientes
  const elegirCultivo = (x: Tarea) => ('idCultivo' in x ? () => onCultivo(x.idCultivo, x.especie) : undefined)
  const texto = principal ? textoTarea(principal, hoy) : null

  return (
    <>
      {principal && texto ? (
        <Principal cifra={texto.cifra ? <AnilloValor {...texto.cifra} /> : undefined} titulo={texto.titulo} detalle={texto.detalle}>
          <button type="button" className="ps-btn" disabled={enviando !== null} onClick={() => cambiar(principal, true)}>
            {enviando === principal.clave ? t('cargando') : texto.boton}
          </button>
          <Link to={texto.a} className="ps-btn-secundario" onClick={elegirCultivo(principal)}>{t('tareas_ver_como')}</Link>
        </Principal>
      ) : (
        <Principal titulo={t(listas.length ? 'tareas_todo_listo' : 'tareas_vacio')} detalle={t('tareas_vacio_detalle')} />
      )}
      {error ? <Aviso tono="error" style={{ margin: 'var(--space-3) var(--space-4) 0' }}>{error}</Aviso> : null}

      {despues.length || listas.length || extra ? (
        <section aria-labelledby="despues-titulo" className="ps-pad-16" style={{ marginTop: 'var(--sep-seccion)' }}>
          <h2 id="despues-titulo" className="ps-h2">{t('tareas_despues')}</h2>
          <ul className="ps-filas">
            {despues.map((x) => {
              const { titulo, detalle, corto, a } = textoTarea(x, hoy)
              return (
                <Fila key={x.clave} titulo={<Link to={a} onClick={elegirCultivo(x)}>{titulo}</Link>} detalle={detalle}>
                  <button type="button" className="ps-btn-secundario" aria-label={`${corto}: ${titulo}`} disabled={enviando !== null} onClick={() => cambiar(x, true)}>
                    {enviando === x.clave ? '…' : corto}
                  </button>
                </Fila>
              )
            })}
            {extra}
            {listas.map((x) => {
              const { titulo } = textoTarea(x, hoy)
              return (
                <Fila key={x.clave} titulo={titulo} detalle={<span className="ps-hecho"><IconoCheck tamano={18} />{t('tareas_listo')}</span>}>
                  <button type="button" className="ps-btn-texto" aria-label={`${t('deshacer')}: ${titulo}`} disabled={enviando !== null} onClick={() => cambiar(x, false)}>
                    {t('deshacer')}
                  </button>
                </Fila>
              )
            })}
          </ul>
        </section>
      ) : null}
    </>
  )
}
