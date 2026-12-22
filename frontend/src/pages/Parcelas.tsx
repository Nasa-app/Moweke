import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Screen, BarraSuperior, Titulo } from '../components/Screen'
import { Chip } from '../components/Chip'
import { MiniPerimetro } from '../components/MiniPerimetro'
import { IconoUbicacion } from '../components/icons'
import { guardarNombre, listarParcelas, mensajeDeError, type ParcelaResumen } from '../lib/api'
import { numero } from '../lib/formato'
import { usePredio } from '../state/PredioContext'
import { useI18n } from '../i18n'
import { tr } from '../i18n/dictionary'
import { Aviso } from '../components/Aviso'

// Los predios que la persona ya marcó. Uno solo está activo: es el que miran Hoy, Mi campo, Cultivos y Qué sembrar.
export default function Parcelas() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const { idParcela, setParcelaActiva, setCultivoActivo } = usePredio()
  const [parcelas, setParcelas] = useState<ParcelaResumen[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editando, setEditando] = useState<{ id: number; nombre: string } | null>(null)
  const [errorNombre, setErrorNombre] = useState<string | null>(null)

  useEffect(() => {
    let vigente = true
    listarParcelas()
      .then((r) => vigente && setParcelas(r.parcelas))
      .catch((err) => vigente && setError(mensajeDeError(err, tr('parcelas_error_cargar'))))
    return () => {
      vigente = false
    }
  }, [])

  function renombrar(e: FormEvent) {
    e.preventDefault()
    if (!editando) return
    const { id, nombre } = editando
    setErrorNombre(null)
    guardarNombre(id, nombre)
      .then((r) => {
        setParcelas((previas) => previas?.map((p) => (p.id === id ? { ...p, nombre: r.nombre } : p)) ?? null)
        setEditando(null)
      })
      .catch((err) => setErrorNombre(mensajeDeError(err, tr('terreno_error_guardar'))))
  }

  function usar(id: number) {
    setParcelaActiva(id)
    setCultivoActivo(null)
    navigate('/campo')
  }

  return (
    <Screen>
      <BarraSuperior volverA="/campo" />
      <Titulo sub={t('parcelas_sub')}>{t('parcelas_titulo')}</Titulo>

      {parcelas === null && !error ? <p className="ps-pad ps-nota" style={{ margin: 'var(--space-4) 0 0' }}>{t('cargando')}</p> : null}
      {error ? (
        <div className="ps-pad" style={{ margin: 'var(--space-4) 0 0' }}>
<Aviso tono="error">{error}</Aviso>
</div>
      ) : null}
      {parcelas && parcelas.length === 0 ? (
        <p className="ps-pad ps-cuerpo" style={{ margin: 'var(--space-4) 0 0' }}>{t('parcelas_ninguna')}</p>
      ) : null}

      {parcelas && parcelas.length ? (
        <ul aria-label={t('parcelas_lista_aria')} style={{ margin: 'var(--space-4) var(--space-4) 0', padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {parcelas.map((p, i) => {
            const activa = p.id === idParcela
            return (
              <li
                key={p.id}
                className="ps-card"
                aria-current={activa ? 'true' : undefined}
                style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--space-3)', boxShadow: activa ? '0 0 0 3px var(--verde)' : undefined }}
              >
                <span aria-hidden="true" style={{ width: 64, height: 64, borderRadius: 16, background: 'var(--menta)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <MiniPerimetro perimetro={p.perimetro} tamano={64} />
                </span>
                <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                  <span style={{ fontSize: 'var(--fs-xl)', fontWeight: 'var(--fw-titulo)', lineHeight: 1.1 }}>{p.nombre ?? t('parcelas_parcela_n', { n: i + 1 })}</span>
                  <span className="ps-detalle">
                    {numero(p.hectareas, 2)} ha{p.altitud_msnm !== null ? ` · ${numero(p.altitud_msnm)} ${t('parcelas_msnm')}` : ''}
                  </span>
                  {activa ? (
                    <span style={{ alignSelf: 'flex-start' }}>
                      <Chip tono="favorable">{t('parcelas_activa')}</Chip>
                    </span>
                  ) : (
                    <button type="button" onClick={() => usar(p.id)} className="ps-btn-secundario" style={{ minHeight: 44, padding: '0 16px', alignSelf: 'flex-start', marginTop: 'var(--space-1)' }}>
                      {t('parcelas_usar_esta')}
                    </button>
                  )}
                </span>
                {editando?.id === p.id ? (
                  <form onSubmit={renombrar} style={{ flex: '1 0 100%', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                    <label className="ps-etiqueta">
                      {t('terreno_nombre')}
                      <input className="ps-campo" type="text" autoFocus maxLength={60} value={editando.nombre} placeholder={t('terreno_nombre_ejemplo')} onChange={(e) => setEditando({ id: p.id, nombre: e.target.value })} />
                    </label>
                    {errorNombre ? <Aviso tono="error" style={{ margin: 0 }}>{errorNombre}</Aviso> : null}
                    <button type="submit" className="ps-btn-secundario" style={{ minHeight: 48 }}>{t('terreno_nombre_guardar')}</button>
                  </form>
                ) : (
                  <button
                    type="button"
                    className="ps-btn-texto"
                    aria-label={t('parcelas_renombrar_aria', { nombre: p.nombre ?? t('parcelas_parcela_n', { n: i + 1 }) })}
                    onClick={() => { setErrorNombre(null); setEditando({ id: p.id, nombre: p.nombre ?? '' }) }}
                    style={{ fontSize: 'var(--fs-md)', color: 'var(--verde)' }}
                  >
                    {t('parcelas_renombrar')}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      ) : null}

      <div style={{ marginTop: 'auto', padding: '16px 16px 32px 16px' }}>
        <Link to="/terreno/perimetro" className="ps-btn" style={{ gap: 8 }}>
          <IconoUbicacion stroke="#fff" />
          {t('parcelas_marcar_otra')}
        </Link>
      </div>
    </Screen>
  )
}
