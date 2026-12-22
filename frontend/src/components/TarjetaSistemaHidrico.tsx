import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Aviso } from './Aviso'
import { MapaCeldas } from './Mapa'
import { TarjetaAguaSomera } from './TarjetaAguaSomera'
import { Desplegable, TablaDatos } from './TablaDatos'
import { sistemaHidrico, verParcela, type Poligono, type SistemaHidrico } from '../lib/api'
import { numero } from '../lib/formato'
import { useI18n } from '../i18n'

// Leyenda en una fila.
const LEYENDA = { display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)' } as const
const PUNTO = { width: 14, height: 14, borderRadius: 7, border: '2px solid var(--blanco)', boxShadow: '0 0 0 1px rgba(0,0,0,.25)' } as const

const SIN_CELDAS: never[] = []
const SIN_COLOR = () => '#000000'
const SIN_ELEGIR = () => undefined

// En Agua: por dónde corre el agua en el predio, sus puntos alto y bajo, y dónde buscar agua somera. Se pide al abrirlo.
export function TarjetaSistemaHidrico({ idParcela }: { idParcela: number }) {
  const { t } = useI18n()
  const [abierto, setAbierto] = useState(false)
  const [perimetro, setPerimetro] = useState<Poligono | null>(null)
  const [hidrico, setHidrico] = useState<SistemaHidrico | null>(null)
  const [errorHidrico, setErrorHidrico] = useState(false)

  function alternar() {
    setAbierto(!abierto)
    if (abierto || hidrico) return
    setErrorHidrico(false)
    Promise.all([verParcela(idParcela), sistemaHidrico(idParcela)])
      .then(([p, h]) => {
        setPerimetro(p.perimetro)
        setHidrico(h)
      })
      .catch(() => setErrorHidrico(true))
  }

  return (
    <section className="ps-card" style={{ margin: 'var(--sep-seccion) var(--space-4) 0', padding: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      <button type="button" aria-pressed={abierto} className={abierto ? 'ps-btn' : 'ps-btn-secundario'} onClick={alternar} style={{ minHeight: 48 }}>
        {t('hidrico_boton')}
      </button>
      {abierto ? (
        errorHidrico ? <Aviso tono="error" style={{ margin: 0 }}>{t('hidrico_error')}</Aviso>
          : !hidrico ? <span className="ps-nota">{t('cargando')}</span>
          : !hidrico.disponible ? (
            hidrico.motivo === 'perimetro_aproximado' ? (
              <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('hidrico_motivo_perimetro_aproximado')}{' '}<Link to="/terreno/perimetro" style={{ color: 'var(--verde)', fontWeight: 'var(--fw-titulo)' }}>{t('desague_dibujar')}</Link></Aviso>
            ) : <span className="ps-nota">{t('desague_motivo_sin_dem')}</span>
          )
          : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              {perimetro ? <MapaCeldas perimetro={perimetro} celdas={SIN_CELDAS} colorDe={SIN_COLOR} elegida={null} onElegir={SIN_ELEGIR} hidrico={hidrico} /> : <div className="ps-mapa" aria-hidden="true" />}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, auto)', justifyContent: 'start', gap: 'var(--space-2) var(--space-5)', fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-fuerte)' }}>
                <span style={LEYENDA}><span aria-hidden="true" style={{ width: 22, height: 5, borderRadius: 3, background: 'var(--mapa-canal)' }} />{t('hidrico_ley_desague')}</span>
                <span style={LEYENDA}><span aria-hidden="true" style={{ ...PUNTO, background: 'var(--mapa-punto-alto)' }} />{t('hidrico_alto_corto')}</span>
                <span style={LEYENDA}><span aria-hidden="true" style={{ ...PUNTO, background: 'var(--mapa-canal)' }} />{t('hidrico_bajo_corto')}</span>
              </div>
              <TablaDatos filas={[
                [t('hidrico_fila_alto'), `${numero(hidrico.alto?.altitud_m)} m`],
                [t('hidrico_fila_bajo'), `${numero(hidrico.bajo?.altitud_m)} m`],
                [t('hidrico_fila_desnivel'), `${numero(hidrico.desnivel_m, 1)} m`],
                [t('hidrico_fila_lineas'), `${hidrico.lineas?.length ?? 0}`],
              ]} />
              {!hidrico.confiable && hidrico.motivo ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t(`hidrico_motivo_${hidrico.motivo}`)}</Aviso> : null}
              <div>
                <Desplegable titulo={t('somera_titulo')} nivel={2}>
                  <TarjetaAguaSomera idParcela={idParcela} perimetro={perimetro} />
                </Desplegable>
                <Desplegable titulo={t('hidrico_como_leer')}>
                  <span className="ps-nota">{t('hidrico_nota', { d: numero(hidrico.desnivel_m, 1) })}</span>
                </Desplegable>
              </div>
            </div>
          )
      ) : null}
    </section>
  )
}
