import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AnotarAlgo } from '../components/AnotarAlgo'
import { Aviso } from '../components/Aviso'
import { Screen, BarraSuperior, Titulo } from '../components/Screen'
import { historialParcela, type Suceso } from '../lib/api'
import { aIso, nombreEspecie } from '../lib/formato'
import { armarHistorial, especieRepetida, grupoDeEspecie, grupoDePotrero, grupoDeTarea, type Contada, type Entrada } from '../lib/historial'
import { nombrePotrero } from '../lib/potreros'
import { armarTareas, estaHecha } from '../lib/tareas'
import { textoTarea } from '../lib/textoTarea'
import { usePredio } from '../state/PredioContext'
import { leer } from '../state/storage'
import { useCultivosDelDia } from '../state/useCultivosDelDia'
import { useExcesos } from '../state/useExcesos'
import { useGanado } from '../state/useGanado'
import { useHechas } from '../state/useHechas'
import { usePotreros } from '../state/usePotreros'
import { useI18n } from '../i18n'

const A_LA_VISTA = 8

// Quien llega desde la ficha de un potrero ve cuál está elegido aunque quede fuera de la fila.
const aLaVista = (boton: HTMLButtonElement | null) => boton?.scrollIntoView({ block: 'nearest', inline: 'center' })

// Lo que se contó en "Qué sembraste antes" (solo en este teléfono): el año se calcula desde hoy.
const ANTES: Record<string, number> = { esta: 0, pasado: 1, hace2: 2 }
const SIN_CULTIVO = new Set(['Nada', 'Otro'])

function leerContadas(hoy: string): Contada[] {
  const guardadas = leer<Record<string, string>>('onboarding_antes', {})
  return Object.entries(ANTES).flatMap(([clave, atras]) => {
    const especie = guardadas[clave]
    return especie && !SIN_CULTIVO.has(especie) ? [{ anio: Number(hoy.slice(0, 4)) - atras, especie }] : []
  })
}

// Qué falta y qué pasó en el predio, en una sola lista: tareas, labores, etapas, verdor y avisos.
export default function Historial() {
  const { t } = useI18n()
  const { idParcela } = usePredio()
  return (
    <Screen>
      <BarraSuperior volverA="/campo" />
      <Titulo>{t('historial_titulo')}</Titulo>
      {idParcela ? <DelPredio key={idParcela} idParcela={idParcela} /> : (
        <div className="ps-pad-16" style={{ marginTop: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <p className="ps-cuerpo" style={{ margin: 0 }}>{t('hoy_sin_predio')}</p>
          <Link to="/terreno/perimetro" className="ps-btn">{t('inicio_sin_parcela_link')}</Link>
        </div>
      )}
    </Screen>
  )
}

function DelPredio({ idParcela }: { idParcela: number }) {
  const { t } = useI18n()
  const { setCultivoActivo } = usePredio()
  const [hoy] = useState(() => aIso(new Date()))
  const [contadas] = useState(() => leerContadas(hoy))
  const [parametros, setParametros] = useSearchParams()
  const [todas, setTodas] = useState(false)
  const [sucesos, setSucesos] = useState<Suceso[] | null>(null)
  const [fallo, setFallo] = useState(false)
  const [version, setVersion] = useState(0)

  const { cultivos, recargar: recargarCultivos } = useCultivosDelDia(idParcela)
  const { datos: ganado } = useGanado(idParcela)
  const { potreros: listaPotreros } = usePotreros(idParcela)
  const excesos = useExcesos(idParcela)
  const recargar = useCallback(() => {
    setVersion((v) => v + 1)
    recargarCultivos()
  }, [recargarCultivos])
  const { hechas, cambiar, enviando, error } = useHechas(hoy, recargar)

  useEffect(() => {
    let vigente = true
    historialParcela(idParcela)
      .then((r) => {
        if (!vigente) return
        setSucesos(r.sucesos)
        setFallo(false)
      })
      .catch(() => vigente && setFallo(true))
    return () => {
      vigente = false
    }
  }, [idParcela, version])

  const potreros = listaPotreros ?? []
  const lotes = ganado?.lotes ?? []
  const tareas = armarTareas({ hoy, idParcela, cultivos: cultivos ?? [], excesos, lotes: ganado?.sin_evaluar ? [] : lotes })
  const fuentes = { hoy, sucesos: sucesos ?? [], potreros, hechas, lotes, contadas }
  const entradas = armarHistorial(fuentes)
  const repetida = especieRepetida(fuentes)

  // Un grupo por especie y uno por cada potrero sin cultivo. Se ofrecen si hay más de uno entre los que elegir.
  const grupos = new Map<string, string>()
  for (const s of fuentes.sucesos) if (s.especie && s.id_cultivo) grupos.set(grupoDeEspecie(s.especie), nombreEspecie(s.especie))
  for (const p of potreros) if (!grupos.has(grupoDePotrero(p))) grupos.set(grupoDePotrero(p), nombrePotrero(p, potreros))
  for (const c of contadas) if (!grupos.has(grupoDeEspecie(c.especie))) grupos.set(grupoDeEspecie(c.especie), t(`onb_antes_${c.especie.toLowerCase()}`))
  const pedido = parametros.get('ver')
  const ver = pedido && grupos.has(pedido) ? pedido : null

  const pendientes = tareas.filter((x) => !estaHecha(x, hechas) && (!ver || grupoDeTarea(x, potreros) === ver))
  const pasadas = entradas.filter((e) => !ver || e.grupo === ver || e.origen === ver)
  const visibles = todas ? pasadas : pasadas.slice(0, A_LA_VISTA)

  function elegir(grupo: string | null) {
    setTodas(false)
    setParametros(grupo ? { ver: grupo } : {}, { replace: true })
  }

  // Solo se deshace lo de hoy: lo demás se corrige en el registro del cultivo.
  function deshacer(e: Entrada): (() => void) | null {
    if (e.fecha !== hoy) return null
    if (e.marca) return () => cambiar({ clave: e.marca!, anotacion: null }, false)
    if (!e.labor) return null
    const { idCultivo, tipo } = e.labor
    const suya = tareas.find((x) => 'idCultivo' in x && x.idCultivo === idCultivo && x.anotacion?.labor === tipo && x.clave in hechas)
    if (suya) return () => cambiar(suya, false)
    return tipo === 'riego' ? () => cambiar({ clave: `riego-${idCultivo}-${hoy}`, anotacion: { tipo: 'labor', labor: 'riego' }, idCultivo }, false) : null
  }

  return (
    <>
      {grupos.size > 1 ? (
        <div className="ps-fichas">
          <div role="group" aria-label={t('historial_ver_aria')}>
            {[[null, t('historial_todo')] as const, ...grupos].map(([grupo, nombre]) => (
              <button key={grupo ?? 'todo'} ref={grupo && grupo === ver ? aLaVista : undefined} type="button" aria-pressed={grupo === ver} className={`ps-pill ${grupo === ver ? 'activo' : ''}`} onClick={() => elegir(grupo)}>{nombre}</button>
            ))}
          </div>
        </div>
      ) : null}
      {error ? <Aviso tono="error" style={{ margin: 'var(--space-3) var(--space-4) 0' }}>{error}</Aviso> : null}

      {pendientes.length ? (
        <section aria-labelledby="por-hacer" className="ps-pad-16" style={{ marginTop: 'var(--space-5)' }}>
          <h2 id="por-hacer" className="ps-h2" style={{ marginBottom: 'var(--space-3)' }}>{t('historial_por_hacer')}</h2>
          <ul className="ps-tiempo">
            {pendientes.map((x) => {
              const { titulo, detalle, corto, a } = textoTarea(x, hoy)
              return (
                <li key={x.clave} className="pendiente">
                  <div>
                    <b><Link to={a} onClick={'idCultivo' in x ? () => setCultivoActivo(x.idCultivo, x.especie) : undefined}>{titulo}</Link></b>
                    <span className="ps-detalle">{detalle}</span>
                  </div>
                  <button type="button" className="ps-btn-secundario" aria-label={`${corto}: ${titulo}`} disabled={enviando !== null} onClick={() => cambiar(x, true)}>{enviando === x.clave ? '…' : corto}</button>
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="hecho" className="ps-pad-16" style={{ marginTop: pendientes.length ? 'var(--sep-seccion)' : 'var(--space-5)' }}>
        <h2 id="hecho" className="ps-h2" style={{ marginBottom: 'var(--space-3)' }}>{t('historial_hecho')}</h2>
        {repetida && (!ver || grupoDeEspecie(repetida.especie) === ver) ? (
          <Aviso tono="advertencia" rol="ninguno" style={{ margin: '0 0 var(--space-4)' }}><b>{t('historial_repetida', { nombre: repetida.especie, n: repetida.anios })}.</b> {t('historial_alternar')}.</Aviso>
        ) : null}
        {fallo ? (
          <div style={{ marginBottom: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            <Aviso tono="error" style={{ margin: 0 }}>{t('historial_error')}</Aviso>
            <button type="button" className="ps-btn-secundario" onClick={recargar}>{t('reintentar')}</button>
          </div>
        ) : null}
        {!sucesos && !fallo ? <p className="ps-detalle" role="status" style={{ margin: 0 }}>{t('cargando')}</p> : null}
        {sucesos && !pasadas.length ? <p className="ps-cuerpo" style={{ margin: 0 }}>{t('historial_vacio')}</p> : null}
        {sucesos || fallo ? (
          <ol className="ps-tiempo">
            {visibles.map((e) => {
              const quitar = deshacer(e)
              return (
                <li key={e.clave} className={e.tono === 'aviso' ? 'aviso' : undefined}>
                  <div>
                    <b>{e.titulo}</b>
                    <span className="ps-detalle">{e.detalle}</span>
                  </div>
                  {quitar ? <button type="button" className="ps-btn-texto" aria-label={`${t('deshacer')}: ${e.titulo}`} disabled={enviando !== null} onClick={quitar}>{t('deshacer')}</button> : null}
                  {e.tono === 'aviso' ? <Link to="/terreno/infra/vigilancia" className="ps-btn-secundario" aria-label={`${t('tareas_ver')}: ${e.titulo}`}>{t('tareas_ver')}</Link> : null}
                </li>
              )
            })}
          </ol>
        ) : null}
        {pasadas.length > visibles.length ? <button type="button" className="ps-btn-secundario" style={{ width: '100%', marginTop: 'var(--space-5)' }} onClick={() => setTodas(true)}>{t('historial_ver_antes')}</button> : null}
        <Link to="/onboarding/antes" className="ps-btn-texto" style={{ marginTop: 'var(--space-4)' }}>{t('onb_antes_opcional')}</Link>
      </section>

      <AnotarAlgo cultivos={cultivos?.length ?? 0} principal />
    </>
  )
}
