import { useEffect, useState, type ComponentType } from 'react'
import { Link } from 'react-router-dom'
import {
  anularLabor, anularRiego, canalDesague, declararLabor, declararRiego, leerConfigAgua, mensajeDeError,
  type EventoDano, type LoteEvaluado, type OpcionesDesague, type Riego,
} from '../lib/api'
import { armarTareas, estaHecha, podarHechas, type Hechas, type Tarea } from '../lib/tareas'
import { diaSemana, fechaCorta, nombreClave, nombreEfecto, nombreEspecie, numero } from '../lib/formato'
import { ORDEN_SEVERIDAD } from '../lib/ganado'
import { guardar, leer } from '../state/storage'
import { useI18n } from '../i18n'
import { Aviso } from './Aviso'
import { Chip } from './Chip'
import { Cuadro } from './Cuadro'
import {
  IconoAlerta, IconoCalor, IconoCheck, IconoGota, IconoHelada, IconoInundacion, IconoOlas, IconoSequia, IconoVaca,
} from './icons'

const CLAVE_HECHAS = 'tareas_hechas'
// Peligros con una acción escrita (tareas_accion_<peligro>); los demás dicen "Revisa el cultivo".
const CON_ACCION = new Set(['helada', 'calor', 'sequia', 'anegamiento', 'tizon'])

// Lluvia que sobra en los próximos días, con las medidas del canal que el productor guardó (las mismas de Agua del
// predio). Si no se puede leer, no hay tarea de desagüe: la tarjeta completa sigue en Agua del predio.
function useExcesos(idParcela: number | null) {
  const [excesos, setExcesos] = useState<{ idParcela: number; lista: { fecha: string; exceso_mm: number; horas: number | null }[] } | null>(null)
  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    leerConfigAgua(idParcela)
      .then((c) => c.desague ?? {})
      .catch(() => leer<OpcionesDesague>(`desague_${idParcela}`, {}))
      .then((op) => canalDesague(idParcela, op))
      .then((d) => vigente && setExcesos({ idParcela, lista: d.proximos_excesos }))
      .catch(() => vigente && setExcesos({ idParcela, lista: [] }))
    return () => {
      vigente = false
    }
  }, [idParcela])
  return excesos && excesos.idParcela === idParcela ? excesos.lista : []
}

// El dibujo de cada tarea: se reconoce sin leer.
const ICONO_DANO: Record<string, ComponentType<{ tamano?: number }>> = {
  helada: IconoHelada, calor: IconoCalor, sequia: IconoSequia, anegamiento: IconoInundacion,
}
function iconoDe(x: Tarea): ComponentType<{ tamano?: number }> {
  if (x.tipo === 'riego') return IconoGota
  if (x.tipo === 'desague') return IconoOlas
  if (x.tipo === 'ganado') return IconoVaca
  return ICONO_DANO[x.peligro] ?? IconoAlerta
}

function tono(t: Tarea): 'riesgo' | 'precaucion' | 'neutro' {
  if (t.tipo === 'ganado') return ORDEN_SEVERIDAD[t.severidad] >= ORDEN_SEVERIDAD.alta ? 'riesgo' : 'precaucion'
  if (t.tipo === 'dano') return t.efecto === 'total' ? 'riesgo' : 'precaucion'
  return t.urgente ? 'precaucion' : 'neutro'
}

// En Hoy: lo que conviene hacer hoy y en los próximos días, cada cosa con "Hecho". Riego y fungicida se anotan en el
// registro del cultivo (cambian el cálculo); lo demás queda marcado en este teléfono.
export function TareasDelDia({ hoy, idParcela, idCultivo, especie, riego, eventos, lotes, onCambio }: {
  hoy: string
  idParcela: number | null
  idCultivo: number | null
  especie: string | null
  riego: Riego | null
  eventos: EventoDano[]
  lotes: LoteEvaluado[]
  onCambio: () => void
}) {
  const { t } = useI18n()
  const excesos = useExcesos(idParcela)
  const [hechas, setHechas] = useState<Hechas>(() => leer<Hechas>(CLAVE_HECHAS, {}))
  const [enviando, setEnviando] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [elegida, setElegida] = useState<string | null>(null)

  const tareas = armarTareas({ hoy, idParcela, idCultivo, riego, eventos, excesos, lotes })
  if (!idParcela) return null

  function marcar(clave: string, hecha: boolean) {
    const nuevas = podarHechas({ ...hechas }, hoy)
    if (hecha) nuevas[clave] = hoy
    else delete nuevas[clave]
    setHechas(nuevas)
    guardar(CLAVE_HECHAS, nuevas)
  }

  async function cambiar(tarea: Tarea, hecha: boolean) {
    setError(null)
    const a = tarea.anotacion
    if (a && idCultivo !== null) {
      setEnviando(tarea.clave)
      try {
        if (a.labor === 'riego') await (hecha ? declararRiego(idCultivo, hoy) : anularRiego(idCultivo, hoy))
        else await (hecha ? declararLabor(idCultivo, a.labor, hoy) : anularLabor(idCultivo, a.labor, hoy))
      } catch (err) {
        setError(mensajeDeError(err, t('tareas_error_anotar')))
        setEnviando(null)
        return
      }
      setEnviando(null)
      marcar(tarea.clave, hecha)
      onCambio()
      return
    }
    marcar(tarea.clave, hecha)
  }

  const cuando = (x: Tarea) =>
    x.urgente ? t('tareas_hoy') : x.tipo === 'riego' ? t('tareas_antes_del', { fecha: fechaCorta(x.hasta) }) : `${diaSemana(x.desde)} ${fechaCorta(x.desde)}`

  function textos(x: Tarea): { titulo: string; detalle: string; boton: string; a: string } {
    const cultivo = especie ? nombreEspecie(especie).toLowerCase() : ''
    switch (x.tipo) {
      case 'riego':
        return {
          titulo: t('tareas_riego_titulo', { especie: cultivo }),
          detalle: x.mm !== null ? t('tareas_riego_detalle', { mm: numero(x.mm) }) : '',
          boton: t('riego_ya_regue'),
          a: '/cultivo',
        }
      case 'dano':
        return {
          titulo: t('tareas_dano_titulo', { peligro: nombreClave(x.peligro), especie: cultivo }),
          detalle: `${t(CON_ACCION.has(x.peligro) ? `tareas_accion_${x.peligro}` : 'tareas_accion_otro')} ${t('tareas_si_no', { efecto: nombreEfecto(x.efecto).toLowerCase() })}`,
          boton: x.anotacion?.labor === 'fungicida' ? t('tareas_aplique_fungicida') : x.anotacion?.labor === 'riego' ? t('riego_ya_regue')
            : x.peligro === 'helada' ? t('tareas_boton_helada') : x.peligro === 'anegamiento' ? t('tareas_boton_desague') : t('tareas_hecho'),
          a: '/alertas',
        }
      case 'desague':
        return {
          titulo: t('tareas_desague_titulo'),
          detalle: t('tareas_desague_detalle', { mm: numero(x.mm) }),
          boton: t('tareas_boton_desague'),
          a: '/terreno/agua',
        }
      case 'ganado':
        return {
          titulo: `${x.nombre ?? t('ganado_lote_sin_nombre', { especie: t(`ganado_especie_${x.especie}`) })}: ${t(`ganado_alerta_${x.alerta}`)}`,
          detalle: t(`tareas_ganado_${x.alerta}`),
          boton: t('tareas_boton_ganado'),
          a: '/ganado',
        }
    }
  }

  // La cifra que hay que medir para hacer la tarea, en grande. Sin cifra, solo el dibujo.
  const cifra = (x: Tarea) => (x.tipo === 'riego' && x.mm !== null) || x.tipo === 'desague' ? `${numero(x.mm!)} mm` : null

  const pendientes = tareas.filter((x) => !estaHecha(x, hechas)).length
  // La principal es la que se tocó o, si no, la primera sin hacer (la lista ya viene ordenada por urgencia).
  const principal = tareas.find((x) => x.clave === elegida) ?? tareas.find((x) => !estaHecha(x, hechas)) ?? null
  const resto = tareas.filter((x) => x !== principal)

  return (
    <section aria-labelledby="tareas-titulo" className="ps-card" style={{ margin: '14px 16px 0 16px', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
        <h2 id="tareas-titulo" className="ps-h2" style={{ margin: 0 }}>{t('tareas_titulo')}</h2>
        {tareas.length ? <span className="ps-contexto">{t(pendientes === 1 ? 'tareas_pendiente_uno' : 'tareas_pendientes', { n: pendientes })}</span> : null}
      </div>
      {tareas.length === 0 ? <p className="ps-cuerpo" style={{ margin: 0 }}>{t('tareas_vacio')}</p> : null}
      {tareas.length && !principal ? <p className="ps-cuerpo" style={{ margin: 0 }}>{t('tareas_todo_listo')}</p> : null}
      {principal ? (() => {
        const x = principal
        const hecha = estaHecha(x, hechas)
        const { titulo, detalle, boton, a } = textos(x)
        const Icono = iconoDe(x)
        const valor = cifra(x)
        return (
          <div className={`ps-tarea-principal ps-cuadro-${hecha ? 'favorable' : tono(x)}`}>
            <div className="ps-cuadro-fila">
              <span className="ps-cuadro-icono ps-tarea-icono"><Icono tamano={34} /></span>
              {valor && !hecha ? <span className="ps-cifra-media">{valor}</span> : <Chip tono={hecha ? 'favorable' : tono(x)}>{hecha ? t('tareas_listo') : cuando(x)}</Chip>}
            </div>
            {valor && !hecha ? <span><Chip tono={tono(x)}>{cuando(x)}</Chip></span> : null}
            <h3 className="ps-h2" style={{ margin: 0 }}>{titulo}</h3>
            {!hecha && detalle ? <span className="ps-lectura">{detalle}</span> : null}
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              {hecha ? (
                <>
                  <IconoCheck tamano={24} stroke="var(--verde)" />
                  <button type="button" className="ps-btn-texto" disabled={enviando === x.clave} onClick={() => cambiar(x, false)}>
                    {t('deshacer')}
                  </button>
                </>
              ) : (
                <button type="button" className="ps-btn" style={{ flex: 1 }} disabled={enviando === x.clave} onClick={() => cambiar(x, true)}>
                  {enviando === x.clave ? t('cargando') : boton}
                </button>
              )}
              <Link to={a} className="ps-enlace">{t('tareas_ver')}</Link>
            </div>
          </div>
        )
      })() : null}
      {resto.length ? (
        <div className="ps-grid-2" role="list" aria-label={t('tareas_otras')}>
          {resto.map((x) => {
            const hecha = estaHecha(x, hechas)
            const Icono = iconoDe(x)
            return (
              <div role="listitem" key={x.clave} style={{ display: 'flex' }}>
                <Cuadro
                  variante="boton"
                  tono={hecha ? 'favorable' : tono(x)}
                  icono={<Icono tamano={26} />}
                  esquina={hecha ? t('tareas_listo') : cifra(x) ?? cuando(x)}
                  titulo={textos(x).titulo}
                  onTocar={() => setElegida(x.clave)}
                  marca={hecha ? <IconoCheck tamano={22} stroke="var(--verde)" /> : undefined}
                />
              </div>
            )
          })}
        </div>
      ) : null}
      {error ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : null}
      <span className="ps-lectura">{t('tareas_nota')}</span>
    </section>
  )
}
