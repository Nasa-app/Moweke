import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Screen, BarraSuperior, Titulo } from '../components/Screen'
import { IconoCheck } from '../components/icons'
import { usePredio } from '../state/PredioContext'
import { indicadoresParcela, mensajeDeError, reportarIndicador, type IndicadorLocal } from '../lib/api'
import { aIso, mesEnVentana, nombreCategoria, nombreSignificado, ventanaEnMeses } from '../lib/formato'
import { useI18n } from '../i18n'
import { Aviso } from '../components/Aviso'

export default function Observacion() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const { idParcela } = usePredio()
  const [hoy] = useState(() => aIso(new Date()))
  const [fecha, setFecha] = useState(hoy)
  const [indicadores, setIndicadores] = useState<IndicadorLocal[] | null>(null)
  const [marcados, setMarcados] = useState<Set<number>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  // Los que el servidor ya recibió: si otro reintento sigue, solo se reenvían los que faltan.
  const [enviados, setEnviados] = useState<number[]>([])

  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    indicadoresParcela(idParcela, true)
      .then((d) => vigente && setIndicadores(d.indicadores))
      .catch((err) => vigente && setError(mensajeDeError(err, t('observacion_error_envio'))))
    return () => {
      vigente = false
    }
  }, [idParcela, t])

  // Solo se pueden reportar los que cuentan en el mes de la fecha elegida (el servidor lo exige).
  const elegibles = (indicadores ?? []).filter((i) => mesEnVentana(fecha, i.mes_desde, i.mes_hasta))
  const aEnviar = elegibles.filter((i) => marcados.has(i.id) && !enviados.includes(i.id))

  function alternar(id: number) {
    const copia = new Set(marcados)
    if (copia.has(id)) copia.delete(id)
    else copia.add(id)
    setMarcados(copia)
  }

  async function enviar() {
    setEnviando(true)
    setError(null)
    const resultados = await Promise.allSettled(aEnviar.map((i) => reportarIndicador(i.id, fecha)))
    setEnviados([...enviados, ...aEnviar.filter((_, n) => resultados[n].status === 'fulfilled').map((i) => i.id)])
    const fallo = resultados.find((r): r is PromiseRejectedResult => r.status === 'rejected')
    if (fallo) {
      setError(mensajeDeError(fallo.reason, t('observacion_error_envio')))
      setEnviando(false)
      return
    }
    navigate('/reportar/confirmacion', { state: { enviado: true, tipo: 'senal' } })
  }

  return (
    <Screen>
      <BarraSuperior volverA="/reportar" />
      <Titulo sub={t('observacion_sub')}>{t('observacion_titulo')}</Titulo>

      <label className="ps-pad-16" style={{ marginTop: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
        <span style={{ fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-fuerte)' }}>{t('observacion_fecha')}</span>
        <input
          type="date"
          value={fecha}
          max={hoy}
          required
          onChange={(e) => setFecha(e.target.value)}
          style={{ minHeight: 52, padding: '0 14px', borderRadius: 16, border: '2px solid var(--borde-control)', background: 'var(--blanco)', color: 'var(--carbon)', font: "var(--fw-fuerte) var(--fs-lg) var(--font-texto)" }}
        />
        <span className="ps-nota">{t('observacion_hoy_por_defecto')}</span>
      </label>

      <fieldset className="ps-pad-16" style={{ marginTop: 'var(--space-4)', border: 'none', paddingBlock: 0 }}>
        <legend style={{ padding: '0 4px', marginBottom: 2, fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-fuerte)' }}>{t('observacion_indicadores')}</legend>
        {indicadores && indicadores.length ? (
          <>
            <p className="ps-lectura" style={{ margin: '0 0 var(--space-2)' }}>{t('observacion_indicadores_sub')}</p>
            <div className="ps-grid-2">
              {indicadores.map((i) => {
                const cuenta = mesEnVentana(fecha, i.mes_desde, i.mes_hasta)
                const activo = cuenta && marcados.has(i.id)
                return (
                  <label
                    key={i.id}
                    style={{ position: 'relative', borderRadius: 20, background: 'var(--blanco)', boxShadow: activo ? '0 0 0 3px var(--verde)' : 'var(--sombra-1)', cursor: cuenta ? 'pointer' : 'not-allowed', opacity: cuenta ? 1 : 0.6, display: 'flex', flexDirection: 'column', padding: '14px 10px', minHeight: 90 }}
                  >
                    <input type="checkbox" checked={activo} disabled={!cuenta} onChange={() => alternar(i.id)} className="visually-hidden" />
                    <span style={{ fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-fuerte)', lineHeight: 1.1, color: activo ? 'var(--verde)' : undefined }}>{i.nombre}</span>
                    <span className="ps-detalle">{nombreCategoria(i.categoria)} · {i.evento}</span>
                    <span className="ps-detalle">{nombreSignificado(i.significado)}</span>
                    <span className="ps-nota">{cuenta ? ventanaEnMeses(i.mes_desde, i.mes_hasta) : t('observacion_fuera_de_mes')}</span>
                    {activo ? (
                      <span aria-hidden="true" style={{ position: 'absolute', right: 8, top: 8, width: 30, height: 30, borderRadius: 15, background: 'var(--verde)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <IconoCheck tamano={18} stroke="#fff" />
                      </span>
                    ) : null}
                  </label>
                )
              })}
            </div>
          </>
        ) : indicadores || !idParcela ? (
          <p className="ps-nota" style={{ margin: 0 }}>{t('observacion_sin_indicadores')}</p>
        ) : null}
        {error ? <Aviso tono="error" style={{ margin: 'var(--space-2) 0 0' }}>{error}</Aviso> : null}
      </fieldset>

      <div style={{ marginTop: 'auto', padding: '16px 16px 32px 16px' }}>
        <button type="button" onClick={enviar} disabled={enviando || (aEnviar.length === 0 && enviados.length === 0)} className="ps-btn">
          {t('enviar')}{aEnviar.length ? ` · ${t(aEnviar.length === 1 ? 'observacion_senal_una' : 'observacion_senales', { n: aEnviar.length })}` : ''}
        </button>
      </div>
    </Screen>
  )
}
