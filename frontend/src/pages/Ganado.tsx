import { useState } from 'react'
import { Screen, BarraSuperior, Titulo } from '../components/Screen'
import { AlertaGanado } from '../components/AlertaGanado'
import { DatosLeidosGanado } from '../components/DatosLeidosGanado'
import { ConsumoLote } from '../components/grafico/ConsumoLote'
import { EscenaGanado } from '../components/grafico/EscenaGanado'
import { EtiquetaCifra } from '../components/grafico/EtiquetaCifra'
import { SelectorParcelas } from '../components/SelectorParcelas'
import { FormularioLote } from '../components/FormularioLote'
import { usePredio } from '../state/PredioContext'
import { useGanado } from '../state/useGanado'
import { mensajeDeError, quitarLote, type GanadoHoy, type LoteEvaluado } from '../lib/api'
import { animoDelDia, diaDeHoy, edadDelClima } from '../lib/ganado'
import { numero } from '../lib/formato'
import { useI18n } from '../i18n'
import { Aviso } from '../components/Aviso'
import { useAvisos } from '../state/useAvisos'

// De cuándo es el clima con el que se evaluó, y qué pasa si ya es viejo: avisa, o directamente no evalúa.
function EstadoDelClima({ datos }: { datos: GanadoHoy }) {
  const { t } = useI18n()
  const edad = edadDelClima(datos.datos_antiguedad_h)
  const viejo = datos.datos_vencidos === true
  return (
    <div role="status" style={{ margin: '16px 20px 0 20px' }}>
      {datos.sin_evaluar ? <Aviso tono="advertencia" rol="alert" style={{ margin: '0 0 6px 0' }}>{t('ganado_sin_evaluar')}</Aviso> : null}
      {viejo && !datos.sin_evaluar ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: '0 0 6px 0' }}>{t('ganado_clima_vencido')}</Aviso> : null}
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
    <figure style={{ margin: '14px 16px 0 16px' }} role="img" aria-label={t('ganado_escena_aria', { tmin: numero(dia?.tmin, 0), tmax: numero(dia?.tmax, 0), lluvia })}>
      <EscenaGanado animo={animoDelDia(dia)} especies={especies} />
      <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginTop: -10, position: 'relative' }}>
        <EtiquetaCifra cifra={rango} unidad={t('ganado_hoy_temp')} />
        <EtiquetaCifra cifra={lluvia} unidad={t('ganado_hoy_lluvia')} />
      </div>
    </figure>
  )
}

function TarjetaLote({ lote, onQuitado }: { lote: LoteEvaluado; onQuitado: () => void }) {
  const { t } = useI18n()
  const avisar = useAvisos()
  const [seguro, setSeguro] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const alertas = lote.alertas ?? []
  const masFuerte = alertas.filter((a) => a.tipo !== 'calor' && (a.valor ?? 0) > 0).sort((a, b) => (b.valor ?? 0) - (a.valor ?? 0))[0]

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
    <section className="ps-card" aria-label={lote.nombre ?? t('ganado_lote_sin_nombre', { especie: t(`ganado_especie_${lote.especie}`) })} style={{ margin: '14px 16px 0 16px' }}>
      <h2 style={{ margin: 0, fontSize: 22 }}>{lote.nombre ?? t('ganado_lote_sin_nombre', { especie: t(`ganado_especie_${lote.especie}`) })}</h2>
      <p className="ps-detalle" style={{ margin: '4px 0 0 0' }}>
        {t(`ganado_cat_${lote.categoria}`)}{lote.alimentacion ? ` · ${t(`ganado_alim_${lote.alimentacion}`)}` : ''} · {lote.n_animales === 1 ? t('ganado_lote_resumen_uno', { peso: numero(lote.peso_prom_kg) }) : t('ganado_lote_resumen', { n: lote.n_animales, peso: numero(lote.peso_prom_kg) })}
      </p>

      <ConsumoLote consumo={lote.consumo_ms_kg_dia} agua={lote.agua_l_dia} soloPradera={lote.alimentacion === 'pradera'} />

      {lote.alertas ? (
        alertas.length ? (
          <ul style={{ margin: '10px 0 0 0', padding: 0 }}>
            {alertas.map((a) => <AlertaGanado key={`${a.tipo}-${a.primer_dia}-${a.severidad}`} alerta={a} comparar={a === masFuerte} alimentacion={lote.alimentacion} />)}
          </ul>
        ) : (
          <p className="ps-nota" style={{ margin: '10px 0 0 0' }}>{t('ganado_sin_alertas')}</p>
        )
      ) : null}

      {lote.sin_parametro?.length ? (
        <div style={{ marginTop: 10, borderTop: '1px solid var(--linea)', paddingTop: 10 }}>
          <p style={{ margin: 0, fontWeight: 800 }}>{t('ganado_sp_titulo')}</p>
          <ul style={{ margin: '4px 0 0 0', paddingLeft: 20 }}>
            {lote.sin_parametro.map((c) => <li key={c} className="ps-detalle">{t(`ganado_sp_${c}`)}</li>)}
          </ul>
          <p className="ps-nota" style={{ margin: '4px 0 0 0' }}>{t('ganado_sp_consulta')}</p>
        </div>
      ) : null}

      {error ? <Aviso tono="error" style={{ margin: '8px 0 0 0' }}>{error}</Aviso> : null}
      <button type="button" className="ps-btn-texto" onClick={quitar} style={{ marginTop: 6 }}>
        {seguro ? t('ganado_quitar_seguro') : t('ganado_quitar')}
      </button>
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
      <BarraSuperior volverA="/hoy" />
      <Titulo sub={t('ganado_sub')}>{t('ganado_titulo')}</Titulo>
      <p className="ps-nota" style={{ margin: '10px 20px 0 20px' }}>{t('ganado_aviso')}</p>
      <SelectorParcelas />

      {!idParcela ? (
        <p className="ps-detalle" style={{ margin: '16px 20px 0 20px' }}>{t('ganado_sin_predio')}</p>
      ) : error && !datos ? (
        <div style={{ margin: '16px 20px 0 20px' }}>
          <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso>
          <button type="button" className="ps-btn ps-btn-secundario" onClick={recargar} style={{ marginTop: 10 }}>{t('ganado_reintentar')}</button>
        </div>
      ) : !datos ? (
        <p className="ps-detalle" style={{ margin: '16px 20px 0 20px' }}>{t('ganado_cargando')}</p>
      ) : (
        <>
          {!datos.hay_lotes ? <p className="ps-detalle" style={{ margin: '16px 20px 0 20px' }}>{t('ganado_sin_lotes')}</p> : null}
          {datos.hay_lotes && !datos.hay_datos ? <p className="ps-detalle" style={{ margin: '16px 20px 0 20px' }}>{t('ganado_sin_clima')}</p> : null}
          {datos.hay_lotes && datos.hay_datos ? <EscenaDeHoy datos={datos} /> : null}
          {datos.hay_lotes && datos.hay_datos ? <EstadoDelClima datos={datos} /> : null}
          {datos.hay_lotes && datos.hay_datos ? <DatosLeidosGanado datos={datos} nombrePredio={datos.predio.nombre ?? t('ganado_predio_sin_nombre')} /> : null}
          {datos.lotes.map((l) => <TarjetaLote key={l.id} lote={l} onQuitado={recargar} />)}

          {formAbierto ? (
            <FormularioLote idParcela={idParcela} onCancelar={() => setFormAbierto(false)} onGuardado={() => { setFormAbierto(false); avisar(t('ganado_lote_agregado')); recargar() }} />
          ) : (
            <div style={{ padding: '16px 16px 32px 16px' }}>
              <button type="button" className="ps-btn" onClick={() => setFormAbierto(true)}>{t('ganado_agregar')}</button>
            </div>
          )}
        </>
      )}
    </Screen>
  )
}
