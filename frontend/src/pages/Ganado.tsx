import { useState } from 'react'
import { Screen, BarraSuperior, Titulo } from '../components/Screen'
import { AlertaGanado } from '../components/AlertaGanado'
import { DatosLeidosGanado } from '../components/DatosLeidosGanado'
import { ConsumoLote } from '../components/grafico/ConsumoLote'
import { EscenaGanado } from '../components/grafico/EscenaGanado'
import { EtiquetaCifra } from '../components/grafico/EtiquetaCifra'
import { SelectorParcelas } from '../components/SelectorParcelas'
import { FormularioLote } from '../components/FormularioLote'
import { TarjetaPastoreo } from '../components/TarjetaPastoreo'
import { usePredio } from '../state/PredioContext'
import { useGanado } from '../state/useGanado'
import { mensajeDeError, quitarLote, type GanadoHoy, type LoteEvaluado } from '../lib/api'
import { animoDelDia, diaDeHoy, edadDelClima, ORDEN_SEVERIDAD, TONO_SEVERIDAD } from '../lib/ganado'
import { numero } from '../lib/formato'
import { useI18n } from '../i18n'
import { Aviso } from '../components/Aviso'
import { Chip } from '../components/Chip'
import { IconoSiguiente } from '../components/icons'
import { useAvisos } from '../state/useAvisos'

// De cuándo es el clima con el que se evaluó, y qué pasa si ya es viejo: avisa, o directamente no evalúa.
function EstadoDelClima({ datos }: { datos: GanadoHoy }) {
  const { t } = useI18n()
  const edad = edadDelClima(datos.datos_antiguedad_h)
  const viejo = datos.datos_vencidos === true
  return (
    <div role="status" style={{ margin: 'var(--space-4) var(--space-4) 0' }}>
      {datos.sin_evaluar ? <Aviso tono="advertencia" rol="alert" style={{ margin: '0 0 var(--space-2)' }}>{t('ganado_sin_evaluar')}</Aviso> : null}
      {viejo && !datos.sin_evaluar ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: '0 0 var(--space-2)' }}>{t('ganado_clima_vencido')}</Aviso> : null}
      <p className="ps-detalle" style={{ margin: 0 }}>{t(edad.clave, { n: edad.n ?? 0 })}</p>
    </div>
  )
}

// El campo de hoy dibujado según el clima, con los animales del predio, y debajo la mínima, la máxima y la lluvia en grande.
function EscenaDeHoy({ datos }: { datos: GanadoHoy }) {
  const { t } = useI18n()
  const dia = diaDeHoy(datos.clima, datos.hoy)
  const especies = datos.lotes.map((l) => l.especie)
  const rango = dia && dia.tmin !== null && dia.tmax !== null ? `${numero(dia.tmin)}–${numero(dia.tmax)}` : '—'
  const lluvia = dia?.lluvia == null ? '—' : numero(dia.lluvia, dia.lluvia < 10 ? 1 : 0)
  return (
    <figure style={{ margin: 'var(--space-3) var(--space-4) 0' }} role="img" aria-label={t('ganado_escena_aria', { tmin: numero(dia?.tmin, 0), tmax: numero(dia?.tmax, 0), lluvia })}>
      <EscenaGanado animo={animoDelDia(dia)} especies={especies} />
      <div style={{ display: 'flex', gap: 'var(--space-3)', justifyContent: 'center', flexWrap: 'wrap', marginTop: -10, position: 'relative' }}>
        <EtiquetaCifra cifra={rango} unidad={t('ganado_hoy_temp')} />
        <EtiquetaCifra cifra={lluvia} unidad={t('ganado_hoy_lluvia')} />
      </div>
    </figure>
  )
}

// Con pocos lotes se ven abiertos; con muchos, plegados: la cabecera ya dice cuántos avisos tiene y de qué severidad.
const LOTES_ABIERTOS_DE_ENTRADA = 3
// Dentro de un lote se muestran los avisos más fuertes; el resto queda a un toque.
const AVISOS_VISIBLES = 2

function TarjetaLote({ lote, onQuitado, abiertoInicial }: { lote: LoteEvaluado; onQuitado: () => void; abiertoInicial: boolean }) {
  const { t } = useI18n()
  const avisar = useAvisos()
  const [seguro, setSeguro] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [abierto, setAbierto] = useState(abiertoInicial)
  const [verTodas, setVerTodas] = useState(false)
  const alertas = lote.alertas ?? []
  const masFuerte = alertas.filter((a) => a.tipo !== 'calor' && (a.valor ?? 0) > 0).sort((a, b) => (b.valor ?? 0) - (a.valor ?? 0))[0]
  const ordenadas = [...alertas].sort(
    (a, b) => Number(b === masFuerte) - Number(a === masFuerte) || ORDEN_SEVERIDAD[b.severidad] - ORDEN_SEVERIDAD[a.severidad] || a.primer_dia.localeCompare(b.primer_dia),
  )
  const peor = alertas.reduce<(typeof alertas)[number] | null>((m, a) => (m === null || ORDEN_SEVERIDAD[a.severidad] > ORDEN_SEVERIDAD[m.severidad] ? a : m), null)
  const visibles = verTodas ? ordenadas : ordenadas.slice(0, AVISOS_VISIBLES)
  const nombre = lote.nombre ?? t('ganado_lote_sin_nombre', { especie: t(`ganado_especie_${lote.especie}`) })
  const idCuerpo = `lote-${lote.id}`

  async function quitar() {
    if (!seguro) {
      setSeguro(true)
      return
    }
    setError(null)
    try {
      await quitarLote(lote.id)
      avisar(t('ganado_lote_quitado'))
      onQuitado()
    } catch (err) {
      setError(mensajeDeError(err, t('ganado_error_quitar')))
      setSeguro(false)
    }
  }

  return (
    <section className="ps-card" aria-label={nombre} style={{ margin: 'var(--sep-seccion) var(--space-4) 0' }}>
      <h2 style={{ margin: 0, fontSize: 'var(--fs-xl)' }}>
        <button
          type="button"
          aria-expanded={abierto}
          aria-controls={abierto ? idCuerpo : undefined}
          onClick={() => setAbierto(!abierto)}
          style={{ width: '100%', minHeight: 44, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, background: 'none', border: 'none', font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer' }}
        >
          <span>{nombre}</span>
          <span aria-hidden="true" style={{ display: 'flex', flex: 'none', transform: abierto ? 'rotate(90deg)' : undefined }}><IconoSiguiente tamano={22} /></span>
        </button>
      </h2>
      <p className="ps-detalle" style={{ margin: 'var(--space-1) 0 0' }}>
        {t(`ganado_cat_${lote.categoria}`)}{lote.alimentacion ? ` · ${t(`ganado_alim_${lote.alimentacion}`)}` : ''} · {lote.n_animales === 1 ? t('ganado_lote_resumen_uno', { peso: numero(lote.peso_prom_kg) }) : t('ganado_lote_resumen', { n: lote.n_animales, peso: numero(lote.peso_prom_kg) })}
      </p>
      {!abierto && peor ? (
        <p style={{ margin: 'var(--space-2) 0 0', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Chip tono={TONO_SEVERIDAD[peor.severidad]}>{t(`ganado_sev_${peor.severidad}`)}</Chip>
          <span className="ps-detalle">{alertas.length === 1 ? t('ganado_avisos_uno') : t('ganado_avisos_otros', { n: alertas.length })}</span>
        </p>
      ) : null}

      {abierto ? (
        <div id={idCuerpo}>
          <ConsumoLote consumo={lote.consumo_ms_kg_dia} agua={lote.agua_l_dia} soloPradera={lote.alimentacion === 'pradera'} />

          {lote.alertas ? (
            ordenadas.length ? (
              <>
                <ul style={{ margin: 'var(--space-3) 0 0', padding: 0 }}>
                  {visibles.map((a) => <AlertaGanado key={`${a.tipo}-${a.primer_dia}-${a.severidad}`} alerta={a} comparar={a === masFuerte} alimentacion={lote.alimentacion} />)}
                </ul>
                {ordenadas.length > AVISOS_VISIBLES ? (
                  <button type="button" className="ps-btn-texto" aria-expanded={verTodas} onClick={() => setVerTodas(!verTodas)} style={{ marginTop: 'var(--space-1)' }}>
                    {verTodas ? t('ganado_ver_menos_avisos') : t('ganado_ver_mas_avisos', { n: ordenadas.length - AVISOS_VISIBLES })}
                  </button>
                ) : null}
              </>
            ) : (
              <p className="ps-nota" style={{ margin: 'var(--space-3) 0 0' }}>{t('ganado_sin_alertas')}</p>
            )
          ) : null}

          {lote.sin_parametro?.length ? (
            <div style={{ marginTop: 'var(--space-3)', borderTop: '1px solid var(--linea)', paddingTop: 10 }}>
              <p style={{ margin: 0, fontWeight: 'var(--fw-fuerte)' }}>{t('ganado_sp_titulo')}</p>
              <ul style={{ margin: 'var(--space-1) 0 0', paddingLeft: 20 }}>
                {lote.sin_parametro.map((c) => <li key={c} className="ps-detalle">{t(`ganado_sp_${c}`)}</li>)}
              </ul>
              <p className="ps-nota" style={{ margin: 'var(--space-1) 0 0' }}>{t('ganado_sp_consulta')}</p>
            </div>
          ) : null}

          {error ? <Aviso tono="error" style={{ margin: 'var(--space-2) 0 0' }}>{error}</Aviso> : null}
          <button type="button" className="ps-btn-texto" onClick={quitar} style={{ marginTop: 'var(--space-2)' }}>
            {seguro ? t('ganado_quitar_seguro') : t('ganado_quitar')}
          </button>
        </div>
      ) : null}
    </section>
  )
}

export default function Ganado() {
  const { t } = useI18n()
  const avisar = useAvisos()
  const { idParcela } = usePredio()
  const { datos, error, recargar } = useGanado(idParcela)
  const [formAbierto, setFormAbierto] = useState(false)

  return (
    <Screen>
      <BarraSuperior volverA="/campo" />
      <Titulo sub={t('ganado_sub')}>{t('ganado_titulo')}</Titulo>
      <p className="ps-lectura" style={{ margin: 'var(--space-3) var(--space-4) 0' }}>{t('ganado_aviso')}</p>
      <SelectorParcelas />

      {!idParcela ? (
        <p className="ps-detalle" style={{ margin: 'var(--space-4) var(--space-4) 0' }}>{t('ganado_sin_predio')}</p>
      ) : error && !datos ? (
        <div style={{ margin: 'var(--space-4) var(--space-4) 0' }}>
          <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso>
          <button type="button" className="ps-btn ps-btn-secundario" onClick={recargar} style={{ marginTop: 'var(--space-3)' }}>{t('ganado_reintentar')}</button>
        </div>
      ) : !datos ? (
        <p className="ps-detalle" style={{ margin: 'var(--space-4) var(--space-4) 0' }}>{t('ganado_cargando')}</p>
      ) : (
        <>
          {!datos.hay_lotes ? <p className="ps-detalle" style={{ margin: 'var(--space-4) var(--space-4) 0' }}>{t('ganado_sin_lotes')}</p> : null}
          {datos.hay_lotes && !datos.hay_datos ? <p className="ps-detalle" style={{ margin: 'var(--space-4) var(--space-4) 0' }}>{t('ganado_sin_clima')}</p> : null}
          {datos.hay_lotes && datos.hay_datos ? <EscenaDeHoy datos={datos} /> : null}
          {datos.hay_lotes && datos.hay_datos ? <EstadoDelClima datos={datos} /> : null}
          {datos.hay_lotes && datos.hay_datos ? <DatosLeidosGanado datos={datos} nombrePredio={datos.predio.nombre ?? t('ganado_predio_sin_nombre')} /> : null}
          {datos.lotes.map((l) => <TarjetaLote key={l.id} lote={l} onQuitado={recargar} abiertoInicial={datos.lotes.length <= LOTES_ABIERTOS_DE_ENTRADA} />)}

          {formAbierto ? (
            <FormularioLote
              idParcela={idParcela}
              onCancelar={() => setFormAbierto(false)}
              onAgregado={(seguir) => { if (!seguir) setFormAbierto(false); avisar(t('ganado_lote_agregado')); recargar() }}
            />
          ) : (
            <div style={{ padding: '14px 16px 0 16px' }}>
              <button type="button" className={datos.hay_lotes ? 'ps-btn ps-btn-secundario' : 'ps-btn'} onClick={() => setFormAbierto(true)}>{t('ganado_agregar')}</button>
            </div>
          )}

          <TarjetaPastoreo idParcela={idParcela} />
          <div style={{ height: 32 }} />
        </>
      )}
    </Screen>
  )
}
