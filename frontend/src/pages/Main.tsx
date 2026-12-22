import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Screen, CabeceraPestana } from '../components/Screen'
import { Fila, Principal } from '../components/Accion'
import { Aviso } from '../components/Aviso'
import { BuscadorEspecies } from '../components/BuscadorEspecies'
import { Chip } from '../components/Chip'
import { Dato } from '../components/Cuadro'
import { DetalleRiego } from '../components/DetalleRiego'
import { EtapasCultivo } from '../components/EtapasCultivo'
import { Fichas } from '../components/Fichas'
import { RegistroCultivo } from '../components/RegistroCultivo'
import { ReportesCultivo } from '../components/ReportesCultivo'
import { SueloPredio } from '../components/SueloPredio'
import { Desplegable } from '../components/TablaDatos'
import { AnilloValor } from '../components/grafico/AnilloValor'
import { useHechas } from '../state/useHechas'
import { useSeguimiento } from '../state/useSeguimiento'
import { peligrosVigentes } from '../lib/alertas'
import type { Cultivo, Fenologia } from '../lib/api'
import { claveRiego } from '../lib/tareas'
import { aPorcentaje, diasEntre, fechaCorta, nombreClave, nombreEspecie, nombreFase, numero } from '../lib/formato'
import { useI18n } from '../i18n'

// Cultivos: cómo va lo que se sembró y qué necesita. Arriba el riego del cultivo elegido con su botón, después lo que hay
// que revisar o decidir y sus etapas. Agregar un cultivo ocupa la pantalla mientras se hace.
export default function Main() {
  const { t } = useI18n()
  const { hash } = useLocation()
  const { idParcela, cultivos, errorCultivos, activo, fenologia, aviso, cargando, setCultivoActivo, recargar } = useSeguimiento()
  const [agregando, setAgregando] = useState(hash === '#buscador-especies')
  const buscando = agregando || cultivos?.length === 0
  const repetida = (c: Cultivo) => (cultivos ?? []).filter((o) => o.especie === c.especie).length > 1

  if (!idParcela) {
    return (
      <Screen>
        <CabeceraPestana>{t('cultivo_titulo')}</CabeceraPestana>
        <Principal titulo={t('inicio_sin_parcela_titulo')} detalle={t('hoy_sin_predio')}>
          <Link to="/terreno/perimetro" className="ps-btn">{t('inicio_sin_parcela_link')}</Link>
        </Principal>
      </Screen>
    )
  }

  return (
    <Screen>
      <CabeceraPestana>{t('cultivo_titulo')}</CabeceraPestana>
      {errorCultivos && !cultivos ? (
        <div className="ps-pad-16" style={{ marginTop: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Aviso tono="error" style={{ margin: 0 }}>{t('cultivos_error')}</Aviso>
          <button type="button" className="ps-btn-secundario" onClick={recargar}>{t('reintentar')}</button>
        </div>
      ) : null}

      {cultivos?.length && !buscando ? (
        <Fichas
          etiqueta={t('inicio_cultivo_aria')}
          opciones={cultivos.map((c) => ({ id: c.id, texto: `${nombreEspecie(c.especie)}${repetida(c) ? ` · ${fechaCorta(c.fecha_siembra)}` : ''}` }))}
          elegida={activo?.id ?? null}
          onElegir={(id) => setCultivoActivo(id, cultivos.find((c) => c.id === id)?.especie)}
          onAgregar={() => setAgregando(true)}
        />
      ) : null}

      {buscando ? (
        <>
          <BuscadorEspecies idParcela={idParcela} onAgregada={(id, especie) => { setCultivoActivo(id, especie); setAgregando(false); recargar() }} />
          <ul className="ps-filas ps-pad-16" style={{ marginTop: 'var(--space-4)' }}>
            <Fila titulo={t('cultivo_no_se')} detalle={t('campo_especies_det')}>
              <Link to="/especies" className="ps-btn-secundario">{t('tareas_ver')}</Link>
            </Fila>
          </ul>
          {cultivos?.length ? (
            <div className="ps-pad-16" style={{ marginTop: 'var(--space-4)' }}>
              <button type="button" className="ps-btn-secundario" style={{ width: '100%' }} onClick={() => setAgregando(false)}>{t('buscador_cancelar')}</button>
            </div>
          ) : null}
        </>
      ) : activo ? (
        <CultivoElegido key={activo.id} cultivo={activo} fenologia={fenologia} aviso={aviso} cargando={cargando} recargar={recargar} />
      ) : cargando ? (
        <p className="ps-pad ps-detalle" role="status" style={{ margin: 'var(--space-4) 0 0' }}>{t('cargando')}</p>
      ) : null}

      <SueloPredio key={`suelo-${idParcela}`} idParcela={idParcela} />
    </Screen>
  )
}

function CultivoElegido({ cultivo, fenologia, aviso, cargando, recargar }: { cultivo: Cultivo; fenologia: Fenologia | null; aviso: string | null; cargando: boolean; recargar: () => void }) {
  const { t } = useI18n()
  const { hash } = useLocation()
  const [labor, setLabor] = useState(hash === '#labor')
  if (cargando && !fenologia) return <p className="ps-pad ps-detalle" role="status" style={{ margin: 'var(--space-4) 0 0' }}>{t('cargando')}</p>

  const alternarLabor = () => setLabor(!labor)
  const hoy = fenologia?.hoy
  const eventos = fenologia?.fases.flatMap((f) => f.eventos) ?? []
  const vigentes = hoy ? peligrosVigentes(eventos, [], hoy) : []
  const perdida = fenologia ? (fenologia.perdida_proyectada ?? fenologia.perdida_con_pronostico) : 0
  const fase = fenologia?.fases.find((f) => f.estado === 'en_curso')?.condiciones

  return (
    <>
      {fenologia?.estado === 'perdido' ? <p className="ps-pad" style={{ margin: 'var(--space-3) 0 0' }}><Chip tono="riesgo">{t('main_perdido')}</Chip></p> : null}
      <RiegoOEstado cultivo={cultivo} fenologia={fenologia} aviso={aviso} recargar={recargar} labor={labor} alternarLabor={alternarLabor} />
      {labor ? <RegistroCultivo idCultivo={cultivo.id} onCambio={recargar} /> : null}

      <ul className="ps-filas ps-pad-16" style={{ marginTop: 'var(--space-5)' }}>
        {vigentes.length || perdida > 0 ? (
          <Fila
            titulo={vigentes.length ? t(vigentes.length === 1 ? 'hoy_avisos_uno' : 'hoy_avisos', { n: vigentes.length }) : t('main_perdida_estimada')}
            detalle={perdida > 0 ? t(vigentes.length ? 'cultivo_podrias_perder' : 'cultivo_perdida', { pct: aPorcentaje(perdida) }) : vigentes.map(nombreClave).join(', ')}
          >
            <Link to="/alertas" className="ps-btn-secundario">{t('hoy_revisar')}</Link>
          </Fila>
        ) : null}
        <Fila titulo={t('cultivo_va_distinto')} detalle={t('cultivo_va_distinto_det')}>
          <Link to="/reportar" className="ps-btn-secundario">{t('cultivo_contar')}</Link>
        </Fila>
        <Fila titulo={t('cultivo_despues')} detalle={t('cultivo_despues_det')}>
          <Link to="/planificar/rotacion" className="ps-btn-secundario">{t('cultivo_elegir')}</Link>
        </Fila>
      </ul>

      {fenologia ? <EtapasCultivo fenologia={fenologia} /> : null}

      <div className="ps-pad-16" style={{ marginTop: 'var(--space-5)' }}>
        <Desplegable boton titulo={t('cultivo_mas')} abierto={hash === '#riego'}>
          {fenologia ? <DetalleRiego riego={fenologia.riego} hoy={fenologia.hoy} /> : null}
          {fase ? (
            <>
              <h3 className="ps-h2">{t('cultivo_clima_etapa')}</h3>
              <dl className="ps-grid-2" style={{ margin: 0 }}>
                <Dato rotulo={t('main_noche_fria')} valor={`${numero(fase.tmin_mas_baja, 1)}°`} />
                <Dato rotulo={t('main_dia_calido')} valor={`${numero(fase.tmax_mas_alta, 1)}°`} />
                <Dato rotulo={t('main_lluvia')} valor={`${numero(fase.lluvia_mm)} mm`} />
                <Dato rotulo={t('main_humedad_aire')} valor={fase.humedad_relativa_media !== null ? `${numero(fase.humedad_relativa_media)}%` : '—'} />
              </dl>
              <span className="ps-lectura">{t('main_incluye_dias')}</span>
            </>
          ) : null}
          <ReportesCultivo idCultivo={cultivo.id} calendarioAproximado={fenologia?.calendario_aproximado} />
          <Link to="/terreno/agua" className="ps-enlace" style={{ alignSelf: 'flex-start' }}>{t('agua_ver_detalle')}</Link>
          <Link to="/historial" className="ps-enlace" style={{ alignSelf: 'flex-start' }}>{t('historial_titulo')}</Link>
        </Desplegable>
      </div>
    </>
  )
}

// Lo que pide el cultivo hoy: regar, si el cálculo lo sabe; si no, en qué etapa va.
function RiegoOEstado({ cultivo, fenologia, aviso, recargar, labor, alternarLabor }: { cultivo: Cultivo; fenologia: Fenologia | null; aviso: string | null; recargar: () => void; labor: boolean; alternarLabor: () => void }) {
  const { t } = useI18n()
  const hoy = fenologia?.hoy ?? ''
  const { hechas, cambiar, enviando, error } = useHechas(hoy, recargar)
  const r = fenologia?.riego
  const botonLabor = (texto: string) => (
    <button type="button" className="ps-btn-secundario" aria-expanded={labor} onClick={alternarLabor}>{texto}</button>
  )

  if (!r || !r.disponible || !('agua_pct' in r)) {
    const dias = hoy ? diasEntre(hoy, cultivo.fecha_siembra) : 0
    return (
      <Principal
        titulo={dias > 0 ? t('cultivo_siembra_en', { n: dias }) : fenologia?.fase_actual ? nombreFase(fenologia.fase_actual) : fenologia ? t('main_ciclo_completo') : nombreEspecie(cultivo.especie)}
        detalle={aviso ?? t(dias > 0 ? 'inicio_siembra_planeada' : 'registro_sembrado', { fecha: fechaCorta(cultivo.fecha_siembra) })}
      >
        {botonLabor(t('registro_anotar'))}
      </Principal>
    )
  }

  const tarea = { clave: claveRiego(cultivo.id, hoy), anotacion: { tipo: 'labor', labor: 'riego' } as const, idCultivo: cultivo.id }
  const rego = r.ultimo_riego === hoy || tarea.clave in hechas
  const conviene = r.estado !== 'sin_necesidad'
  const titulo = rego ? t('cultivo_regaste') : r.estado === 'regar_ya' ? t('riego_conviene_hoy') : r.estado === 'proximos_dias' ? t('riego_antes_del', { fecha: fechaCorta(r.fecha_limite) }) : t('riego_no_hace_falta')
  const detalle = conviene && !rego && r.lamina_mm !== null
    ? `${t('riego_detalle_ya', { mm: numero(r.lamina_mm) })}${r.ks_hoy < 1 ? t('riego_detalle_ya_estres') : ''}`
    : r.dias_revisados > 0 && !conviene ? t('cultivo_aguanta', { n: r.dias_revisados }) : undefined

  return (
    <>
      <Principal cifra={<AnilloValor valor={`${numero(r.agua_pct)}%`} rotulo={t('tareas_cifra_agua')} fraccion={r.agua_pct / 100} tono="agua" />} titulo={titulo} detalle={detalle}>
        {rego ? (
          <button type="button" className="ps-btn-secundario" disabled={enviando !== null} onClick={() => cambiar(tarea, false)}>{t('deshacer')}</button>
        ) : conviene ? (
          <button type="button" className="ps-btn" disabled={enviando !== null} onClick={() => cambiar(tarea, true)}>{enviando ? t('cargando') : t('riego_ya_regue')}</button>
        ) : null}
        {botonLabor(t(conviene || rego ? 'cultivo_otra_labor' : 'registro_anotar'))}
      </Principal>
      {error ? <Aviso tono="error" style={{ margin: 'var(--space-3) var(--space-4) 0' }}>{error}</Aviso> : null}
    </>
  )
}
