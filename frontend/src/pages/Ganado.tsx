import { useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { Screen, CabeceraPestana } from '../components/Screen'
import { Fila, Principal } from '../components/Accion'
import { AlertaGanado } from '../components/AlertaGanado'
import { Aviso } from '../components/Aviso'
import { DatosLeidosGanado } from '../components/DatosLeidosGanado'
import { Fichas } from '../components/Fichas'
import { FormularioLote } from '../components/FormularioLote'
import { SelectorParcelas } from '../components/SelectorParcelas'
import { Desplegable } from '../components/TablaDatos'
import { TarjetaPastoreo } from '../components/TarjetaPastoreo'
import { AnilloValor } from '../components/grafico/AnilloValor'
import { BarrasEnergia } from '../components/grafico/BarrasEnergia'
import { ConsumoLote } from '../components/grafico/ConsumoLote'
import { usePredio } from '../state/PredioContext'
import { useAvisos } from '../state/useAvisos'
import { useGanado } from '../state/useGanado'
import { useHechas } from '../state/useHechas'
import type { GanadoHoy, LoteEvaluado } from '../lib/api'
import { edadDelClima, ORDEN_SEVERIDAD } from '../lib/ganado'
import { numero } from '../lib/formato'
import { armarTareas, estaHecha } from '../lib/tareas'
import { cuandoEs, textoTarea } from '../lib/textoTarea'
import { useI18n } from '../i18n'

const DIAS_BARRAS = 7

// Animales: qué necesita hoy el lote elegido, con su botón, y cómo viene la semana. Agregar o editar un lote ocupa la
// pantalla mientras se hace.
export default function Ganado() {
  const { t } = useI18n()
  const avisar = useAvisos()
  const { idParcela } = usePredio()
  const { datos, error, recargar } = useGanado(idParcela)
  const [parametros] = useSearchParams()
  const [idLote, setIdLote] = useState<number | null>(() => Number(parametros.get('lote')) || null)
  const [formulario, setFormulario] = useState<'nuevo' | 'editar' | null>(null)

  const lotes = datos?.lotes ?? []
  const lote = lotes.find((l) => l.id === idLote) ?? lotes[0] ?? null
  const nombre = (l: LoteEvaluado) => l.nombre ?? t('ganado_lote_sin_nombre', { especie: t(`ganado_especie_${l.especie}`).toLowerCase() })

  function cerrar(mensaje: string, seguir = false) {
    if (!seguir) setFormulario(null)
    avisar(t(mensaje))
    recargar()
  }

  return (
    <Screen>
      <CabeceraPestana>{t('nav_animales')}</CabeceraPestana>
      {!idParcela ? (
        <Principal titulo={t('inicio_sin_parcela_titulo')} detalle={t('ganado_sin_predio')}>
          <Link to="/terreno/perimetro" className="ps-btn">{t('inicio_sin_parcela_link')}</Link>
        </Principal>
      ) : formulario ? (
        <FormularioLote
          key={formulario}
          idParcela={idParcela}
          lote={formulario === 'editar' ? lote : null}
          onCancelar={() => setFormulario(null)}
          onGuardado={(seguir) => cerrar(formulario === 'editar' ? 'ganado_lote_guardado' : 'ganado_lote_agregado', seguir)}
          onQuitado={() => cerrar('ganado_lote_quitado')}
        />
      ) : (
        <>
          <SelectorParcelas />
          {error && !datos ? (
            <div className="ps-pad-16" style={{ marginTop: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
              <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso>
              <button type="button" className="ps-btn-secundario" onClick={recargar}>{t('ganado_reintentar')}</button>
            </div>
          ) : !datos ? (
            <p className="ps-pad ps-detalle" role="status" style={{ margin: 'var(--space-4) 0 0' }}>{t('ganado_cargando')}</p>
          ) : !lote ? (
            <Principal titulo={t('ganado_sin_lotes')} detalle={t('ganado_sin_lotes_det')}>
              <button type="button" className="ps-btn" onClick={() => setFormulario('nuevo')}>{t('ganado_agregar')}</button>
            </Principal>
          ) : (
            <>
              <Fichas
                etiqueta={t('ganado_lotes')}
                opciones={lotes.map((l) => ({ id: l.id, texto: nombre(l) }))}
                elegida={lote.id}
                onElegir={setIdLote}
                onAgregar={() => setFormulario('nuevo')}
              />
              <LoteElegido key={lote.id} lote={lote} datos={datos} idParcela={idParcela} onEditar={() => setFormulario('editar')} />
            </>
          )}
        </>
      )}
    </Screen>
  )
}

function LoteElegido({ lote, datos, idParcela, onEditar }: { lote: LoteEvaluado; datos: GanadoHoy; idParcela: number; onEditar: () => void }) {
  const { t } = useI18n()
  const { hash } = useLocation()
  const [verComo, setVerComo] = useState(hash === '#como')
  const [rotando, setRotando] = useState(false)
  const { hoy } = datos
  const evaluado = datos.hay_datos && !datos.sin_evaluar
  const alertas = evaluado ? (lote.alertas ?? []) : []
  // Una por tipo, la más fuerte: el resto de los días ya está en las barras.
  const explicadas = [...alertas]
    .sort((a, b) => ORDEN_SEVERIDAD[b.severidad] - ORDEN_SEVERIDAD[a.severidad] || a.primer_dia.localeCompare(b.primer_dia))
    .filter((a, i, todas) => todas.findIndex((x) => x.tipo === a.tipo) === i)
  const dias = (datos.clima ?? []).map((d) => d.fecha).filter((f) => f >= hoy).slice(0, DIAS_BARRAS)
  const edad = edadDelClima(datos.datos_antiguedad_h)

  return (
    <>
      {datos.sin_evaluar ? <Aviso tono="advertencia" rol="alert" style={{ margin: 'var(--space-3) var(--space-4) 0' }}>{t('ganado_sin_evaluar')}</Aviso>
        : datos.datos_vencidos ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 'var(--space-3) var(--space-4) 0' }}>{t('ganado_clima_vencido')}</Aviso> : null}
      {!datos.hay_datos ? <Principal titulo={t('ganado_sin_clima')} /> : null}
      {evaluado ? <TareaDelLote lote={lote} hoy={hoy} verComo={verComo} onVerComo={() => setVerComo(!verComo)} /> : null}

      {verComo && evaluado ? (
        <ul className="ps-pad-16" style={{ margin: 'var(--space-3) 0 0' }}>
          {explicadas.map((a) => <AlertaGanado key={a.tipo} alerta={a} alimentacion={lote.alimentacion} />)}
        </ul>
      ) : null}

      <BarrasEnergia alertas={alertas} dias={dias} />

      <ul className="ps-filas ps-pad-16" style={{ marginTop: 'var(--space-5)' }}>
        <Fila titulo={t('ganado_rotar')} detalle={t('ganado_rotar_det')}>
          <button type="button" className="ps-btn-secundario" aria-expanded={rotando} onClick={() => setRotando(!rotando)}>{t('pastoreo_calcular')}</button>
        </Fila>
        <Fila
          titulo={lote.n_animales === 1 ? t('ganado_animales_uno') : t('ganado_animales', { n: numero(lote.n_animales) })}
          detalle={t('ganado_peso_promedio', { peso: numero(lote.peso_prom_kg) })}
        >
          <button type="button" className="ps-btn-secundario" onClick={onEditar}>{t('ganado_editar')}</button>
        </Fila>
      </ul>
      {rotando ? <TarjetaPastoreo idParcela={idParcela} /> : null}

      <div className="ps-pad-16" style={{ marginTop: 'var(--space-5)' }}>
        <Desplegable boton titulo={t('ganado_mas')}>
          <span className="ps-detalle">
            {t(`ganado_cat_${lote.categoria}`)}{lote.alimentacion ? ` · ${t(`ganado_alim_${lote.alimentacion}`)}` : ''}
          </span>
          <ConsumoLote consumo={lote.consumo_ms_kg_dia} agua={lote.agua_l_dia} soloPradera={lote.alimentacion === 'pradera'} />
          {lote.sin_parametro?.length ? (
            <div>
              <h3 className="ps-h2">{t('ganado_sp_titulo')}</h3>
              <ul style={{ margin: 'var(--space-1) 0 0', paddingLeft: 20 }}>
                {lote.sin_parametro.map((c) => <li key={c} className="ps-detalle">{t(`ganado_sp_${c}`)}</li>)}
              </ul>
              <p className="ps-nota" style={{ margin: 'var(--space-1) 0 0' }}>{t('ganado_sp_consulta')}</p>
            </div>
          ) : null}
          {datos.hay_datos ? <p className="ps-detalle" style={{ margin: 0 }}>{t(edad.clave, { n: edad.n ?? 0 })}</p> : null}
          {datos.hay_datos ? <DatosLeidosGanado datos={datos} nombrePredio={datos.predio.nombre ?? t('ganado_predio_sin_nombre')} /> : null}
        </Desplegable>
        <p className="ps-lectura" style={{ margin: 'var(--space-3) 0 0' }}>{t('ganado_aviso')}</p>
      </div>
    </>
  )
}

// La misma tarea que sale en Hoy, para este lote: marcarla aquí la marca allá.
function TareaDelLote({ lote, hoy, verComo, onVerComo }: { lote: LoteEvaluado; hoy: string; verComo: boolean; onVerComo: () => void }) {
  const { t } = useI18n()
  const { hechas, cambiar } = useHechas(hoy, () => undefined)
  const tareas = armarTareas({ hoy, idParcela: null, cultivos: [], excesos: [], lotes: [lote] })
  const tarea = tareas.find((x) => !estaHecha(x, hechas)) ?? tareas[0]
  const como = lote.alertas?.length ? (
    <button type="button" className="ps-btn-secundario" aria-expanded={verComo} onClick={onVerComo}>{t('tareas_ver_como')}</button>
  ) : null

  if (!tarea || tarea.tipo !== 'ganado') return <Principal titulo={t('ganado_tranquilo')} detalle={t('ganado_tranquilo_det')}>{como}</Principal>
  const { cifra } = textoTarea(tarea, hoy)
  const hecha = estaHecha(tarea, hechas)
  const cuando = cuandoEs(tarea.desde, tarea.hasta, hoy)
  return (
    <Principal
      cifra={cifra ? <AnilloValor {...cifra} /> : undefined}
      titulo={hecha ? t('ganado_atendidos') : t(`ganado_hacer_${tarea.alerta}`, { cuando })}
      detalle={t(`ganado_porque_${tarea.alerta}`)}
    >
      <button type="button" className={hecha ? 'ps-btn-secundario' : 'ps-btn'} onClick={() => cambiar(tarea, !hecha)}>{t(hecha ? 'deshacer' : 'tareas_boton_ganado')}</button>
      {como}
    </Principal>
  )
}
