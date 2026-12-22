import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Aviso } from './Aviso'
import { DeDondeSale } from './DeDondeSale'
import { MapaPotreros } from './Mapa'
import { BotonConfigurar, Screen } from './Screen'
import { SelectorVista } from './SelectorVista'
import { IconoSiguiente } from './icons'
import { aIso, fechaCorta } from '../lib/formato'
import { nombrePotrero, ocupacion, pasadasDeTodos, tendencia, verdorEn } from '../lib/potreros'
import { pasadasDeLaSerie } from '../lib/verdor'
import { usePotreros } from '../state/usePotreros'
import { useI18n } from '../i18n'

const MARGENES = { arriba: 132, abajo: 60 }

// Mi campo por partes: cada potrero con el color de su verdor en la fecha elegida y, en la lista, el de menos verdor
// primero, que es el que conviene mirar. Tocar uno abre su ficha.
export function PotrerosCampo({ idParcela }: { idParcela: number }) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const { potreros, fuente, nombre: nombrePredio, perimetro, error, recargar } = usePotreros(idParcela)
  const [hoy] = useState(() => aIso(new Date()))
  const [elegida, setElegida] = useState<string | undefined>()

  const fechas = useMemo(() => pasadasDeLaSerie(pasadasDeTodos(potreros ?? [])).map((p) => p.fecha), [potreros])
  const fecha = elegida ?? fechas[fechas.length - 1]
  const anterior = fechas[fechas.indexOf(fecha) - 1]
  const filas = useMemo(
    () => (potreros ?? []).map((p) => ({ p, nombre: nombrePotrero(p, potreros ?? []), verdor: verdorEn(p.pasadas, fecha, anterior), tiempo: ocupacion(p, hoy) }))
      .sort((a, b) => (a.verdor?.valor ?? 101) - (b.verdor?.valor ?? 101)),
    [potreros, fecha, anterior, hoy],
  )
  const figuras = useMemo(
    () => filas.map(({ p, nombre, verdor }) => ({ id: p.id, perimetro: p.perimetro, punto: p.punto, color: verdor?.color ?? null, nombre, cifra: verdor ? String(verdor.valor) : null })),
    [filas],
  )
  const cambio = (n: number | null) => {
    const hacia = tendencia(n)
    return hacia ? t(hacia === 'sube' ? 'potrero_subio' : hacia === 'baja' ? 'potrero_bajo' : 'potrero_igual', { n: Math.abs(n!) }) : ''
  }

  return (
    <Screen>
      <section aria-label={t('mapa_aria_potreros')} className="ps-mapa-base">
        {perimetro ? <MapaPotreros perimetro={perimetro} figuras={figuras} onElegir={(id) => navigate(`/campo/potrero/${id}`)} margenes={MARGENES} /> : <div className="ps-mapa" aria-hidden="true" />}
        <div className="ps-mapa-encima">
          <div className="ps-mapa-cabecera">
            <h1 className="ps-h1">{nombrePredio ?? t('campo_titulo')}</h1>
            <BotonConfigurar />
          </div>
          {fechas.length > 1 ? (
            <div role="group" aria-label={t('verdor_fechas_aria')} className="ps-grupo-pestanas" style={{ ['--columnas' as string]: fechas.length }}>
              {fechas.map((f) => (
                <button key={f} type="button" aria-pressed={f === fecha} className={`ps-pill ${f === fecha ? 'activo' : ''}`} onClick={() => setElegida(f)}>{fechaCorta(f)}</button>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      <div className="ps-panel">
        <SelectorVista vista="potreros" />
        {error && !potreros ? (
          <div className="ps-pad-16" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso>
            <button type="button" className="ps-btn-secundario" onClick={recargar}>{t('reintentar')}</button>
          </div>
        ) : !potreros ? (
          <p className="ps-pad-16 ps-cuerpo" role="status" style={{ margin: 0 }}>{t('cargando')}</p>
        ) : potreros.length === 0 ? (
          <div className="ps-pad-16 ps-conclusion">
            <div>
              <h2>{t('potreros_vacio')}</h2>
              <p className="ps-contexto" style={{ margin: 'var(--space-1) 0 0' }}>{t('potreros_vacio_det')}</p>
            </div>
          </div>
        ) : (
          <>
            <ul className="ps-filas ps-pad-16">
              {filas.map(({ p, nombre, verdor, tiempo }) => (
                <li key={p.id}>
                  <Link to={`/campo/potrero/${p.id}`} className="ps-fila-potrero">
                    <i aria-hidden="true" style={verdor ? { background: verdor.color } : undefined} />
                    <span>
                      <b>{nombre}</b>
                      {tiempo ? <span className="ps-detalle">{tiempo}</span> : null}
                    </span>
                    <span className="ps-contexto">{verdor ? cambio(verdor.cambio) : t('potreros_sin_foto')}</span>
                    <strong>{verdor?.valor ?? '—'}</strong>
                    <IconoSiguiente tamano={20} />
                  </Link>
                </li>
              ))}
            </ul>
            <div className="ps-pad-16"><DeDondeSale>{t('zonas_como_leer_ndvi')} {fuente}.</DeDondeSale></div>
          </>
        )}
        {potreros ? (
          <div className="ps-pad-16" style={{ marginTop: 'var(--space-4)' }}>
            <Link to="/campo/potrero/nuevo" className={potreros.length ? 'ps-btn-secundario' : 'ps-btn'}>{t(potreros.length ? 'potreros_agregar' : 'potreros_dibujar')}</Link>
          </div>
        ) : null}
      </div>
    </Screen>
  )
}
