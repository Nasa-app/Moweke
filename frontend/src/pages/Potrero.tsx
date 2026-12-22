import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Screen, BotonConfigurar } from '../components/Screen'
import { Fila } from '../components/Accion'
import { Aviso } from '../components/Aviso'
import { DeDondeSale } from '../components/DeDondeSale'
import { MapaPotreros } from '../components/Mapa'
import { UsoPotrero } from '../components/UsoPotrero'
import { SerieVerdor } from '../components/grafico/SerieVerdor'
import { IconoVolver } from '../components/icons'
import { editarPotrero, fenologiaCultivo, mensajeDeError, quitarPotrero, type Potrero as Datos, type Riego, type UsoPotrero as Uso } from '../lib/api'
import { aIso, fechaCorta, nombreEspecie, numero } from '../lib/formato'
import { grupoDePotrero } from '../lib/historial'
import { nombreLote, nombrePotrero, ocupacion, tendencia, verdorEn } from '../lib/potreros'
import { pasadasDeLaSerie } from '../lib/verdor'
import { useAvisos } from '../state/useAvisos'
import { usePotreros } from '../state/usePotreros'
import { usePredio } from '../state/PredioContext'
import { useI18n } from '../i18n'

const MARGENES = { arriba: 76, abajo: 60 }
const VISTA = '/campo?vista=potreros'

// La ficha de un potrero: dónde está, cómo viene su verdor y la acción que sigue según lo que hay en él.
export default function Potrero() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const id = Number(useParams().id)
  const { idParcela } = usePredio()
  const { potreros, fuente, perimetro, error, recargar } = usePotreros(idParcela)
  const potrero = potreros?.find((p) => p.id === id)

  const figuras = useMemo(
    () => (potreros ?? []).map((p) => {
      const verdor = verdorEn(p.pasadas, p.pasadas[p.pasadas.length - 1]?.fecha)
      return { id: p.id, perimetro: p.perimetro, punto: p.punto, color: verdor?.color ?? null, nombre: nombrePotrero(p, potreros ?? []), cifra: verdor ? String(verdor.valor) : null }
    }),
    [potreros],
  )

  return (
    <Screen>
      <section aria-label={t('mapa_aria_potreros')} className="ps-mapa-base">
        {perimetro && potrero ? (
          <MapaPotreros perimetro={perimetro} figuras={figuras} elegido={id} onElegir={(otro) => navigate(`/campo/potrero/${otro}`, { replace: true })} margenes={MARGENES} />
        ) : <div className="ps-mapa" aria-hidden="true" />}
        <div className="ps-mapa-encima">
          <div className="ps-mapa-cabecera" style={{ paddingLeft: 0 }}>
            <Link to={VISTA} className="ps-cuenta" aria-label={t('volver')}><IconoVolver tamano={24} /></Link>
            <h1 className="ps-h1" style={{ flex: 1, padding: 0 }}>{potrero ? nombrePotrero(potrero, potreros!) : t('campo_vista_potreros')}</h1>
            <BotonConfigurar />
          </div>
        </div>
      </section>
      <div className="ps-panel">
        {potrero ? <Ficha key={id} potrero={potrero} fuente={fuente} idParcela={idParcela!} recargar={recargar} /> : (
          <div className="ps-pad-16" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            {error && !potreros ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : <p className="ps-cuerpo" role="status" style={{ margin: 0 }}>{t(potreros || !idParcela ? 'potrero_no_esta' : 'cargando')}</p>}
            {potreros || error || !idParcela ? <Link to={VISTA} className="ps-btn-secundario">{t('potrero_ver_todos')}</Link> : null}
          </div>
        )}
      </div>
    </Screen>
  )
}

function Ficha({ potrero, fuente, idParcela, recargar }: { potrero: Datos; fuente: string; idParcela: number; recargar: () => void }) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const avisar = useAvisos()
  const { setCultivoActivo } = usePredio()
  const { cultivo, lote } = potrero
  const [hoy] = useState(() => aIso(new Date()))
  const [editando, setEditando] = useState<'uso' | 'nombre' | null>(null)
  const [uso, setUso] = useState<Uso>({ id_cultivo: cultivo?.id ?? null, id_lote: lote?.id ?? null, fecha: potrero.animales_desde ?? undefined })
  const [nombre, setNombre] = useState(potrero.nombre ?? '')
  const [seguro, setSeguro] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [riego, setRiego] = useState<Riego | null>(null)

  const idCultivo = cultivo?.id
  useEffect(() => {
    if (!idCultivo) return
    let vigente = true
    fenologiaCultivo(idCultivo).then((f) => vigente && setRiego(f.riego)).catch(() => undefined)
    return () => {
      vigente = false
    }
  }, [idCultivo])

  const serie = pasadasDeLaSerie(potrero.pasadas)
  const ultima = serie[serie.length - 1]
  const verdor = verdorEn(serie, ultima?.fecha, serie[serie.length - 2]?.fecha)
  const hacia = tendencia(verdor?.cambio ?? null)
  const animales = lote ? t(lote.n_animales === 1 ? 'ganado_animales_uno' : 'ganado_animales', { n: numero(lote.n_animales) }) : null
  const queHay = cultivo ? nombreEspecie(cultivo.especie) : lote ? nombreLote(lote) : t('potrero_nada')
  const tiempo = ocupacion(potrero, hoy)
  const detalle = cultivo?.fecha_siembra ? t('potrero_siembra', { fecha: fechaCorta(cultivo.fecha_siembra) }) : animales ?? tiempo?.toLowerCase() ?? t('potrero_nada').toLowerCase()
  const textoRiego = riego?.disponible && 'agua_pct' in riego
    ? riego.estado === 'regar_ya' ? t('riego_conviene_hoy') : riego.estado === 'proximos_dias' ? t('riego_antes_del', { fecha: fechaCorta(riego.fecha_limite) }) : t('riego_no_hace_falta')
    : null

  async function hacer(accion: () => Promise<unknown>, mensaje: string, despues: () => void) {
    setEnviando(true)
    setError(null)
    try {
      await accion()
      avisar(t(mensaje))
      despues()
    } catch (err) {
      setError(mensajeDeError(err, t('potrero_error_guardar')))
    }
    setEnviando(false)
  }
  const guardar = (cambios: Uso | { nombre: string | null }) => hacer(() => editarPotrero(potrero.id, cambios), 'potrero_cambios', () => {
    setEditando(null)
    recargar()
  })

  function irAlCultivo(ruta: string) {
    if (cultivo) setCultivoActivo(cultivo.id, cultivo.especie)
    navigate(ruta)
  }

  const botones = (alGuardar?: () => void) => (
    <div className="ps-acciones">
      <button type={alGuardar ? 'button' : 'submit'} className="ps-btn" disabled={enviando} onClick={alGuardar}>{enviando ? t('cargando') : t('potrero_guardar')}</button>
      <button type="button" className="ps-btn-secundario" onClick={() => setEditando(null)}>{t('ganado_cancelar')}</button>
    </div>
  )

  return (
    <>
      <div className="ps-pad-16" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        <div className="ps-conclusion">
          <div>
            <h2>{t(hacia ? `potrero_verdor_${hacia}` : verdor ? 'potrero_verdor' : 'potrero_verdor_sin')}</h2>
            <p className="ps-contexto" style={{ margin: 'var(--space-1) 0 0' }}>{numero(potrero.hectareas, 1)} ha · {detalle}</p>
          </div>
          {verdor ? (
            <p className="ps-conclusion-cifra" style={{ margin: 0 }}>
              <b>{verdor.valor}</b>
              <span className="ps-contexto">{fechaCorta(ultima.fecha)}</span>
            </p>
          ) : null}
        </div>
        {serie.length > 1 ? <SerieVerdor pasadas={serie} haceUnAno={null} elegida={ultima.fecha} /> : null}
        {potrero.mezcla && verdor ? <p className="ps-contexto" style={{ margin: 0 }}>{t('potrero_mezcla')}</p> : null}

        {editando ? null : (
          <div className="ps-acciones">
            {cultivo ? (
              <button type="button" className="ps-btn" onClick={() => irAlCultivo('/cultivo#labor')}>{t('potrero_anotar')}</button>
            ) : lote ? (
              <Link to={`/ganado?lote=${lote.id}`} className="ps-btn">{t('potrero_animales')}</Link>
            ) : (
              <button type="button" className="ps-btn" onClick={() => setEditando('uso')}>{t('potrero_elegir')}</button>
            )}
            <Link to={`/historial?ver=${grupoDePotrero(potrero)}`} className="ps-btn-secundario">{t('historial_titulo')}</Link>
          </div>
        )}
      </div>

      <div className="ps-pad-16" style={{ marginTop: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        {error ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : null}
        {editando === 'uso' ? (
          <>
            <UsoPotrero idParcela={idParcela} actual={potrero} valor={uso} onCambio={setUso} />
            {botones(() => guardar(uso))}
          </>
        ) : editando === 'nombre' ? (
          <form onSubmit={(e: FormEvent) => { e.preventDefault(); guardar({ nombre: nombre.trim() || null }) }} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
              <span className="ps-contexto">{t('potrero_nombre')}</span>
              <input type="text" autoFocus className="ps-campo" value={nombre} maxLength={60} placeholder={t('potrero_nombre_ejemplo')} onChange={(e) => setNombre(e.target.value)} />
            </label>
            {botones()}
          </form>
        ) : (
          <>
            <ul className="ps-filas">
              {textoRiego ? (
                <Fila titulo={t('potrero_riego')} detalle={textoRiego}>
                  <button type="button" className="ps-btn-secundario" onClick={() => irAlCultivo('/cultivo')}>{t('tareas_ver')}</button>
                </Fila>
              ) : null}
              {cultivo || lote ? (
                <Fila titulo={t('potrero_que_hay')} detalle={lote && tiempo ? `${queHay}. ${tiempo}` : queHay}>
                  <button type="button" className="ps-btn-secundario" onClick={() => setEditando('uso')}>{t('potrero_cambiar')}</button>
                </Fila>
              ) : null}
              <Fila titulo={t('potrero_nombre')} detalle={potrero.nombre ?? t('potrero_sin_nombre')}>
                <button type="button" className="ps-btn-secundario" onClick={() => setEditando('nombre')}>{t('ganado_editar')}</button>
              </Fila>
              <Fila titulo={t('potrero_quitar')} detalle={seguro ? t('potrero_quitar_nota') : undefined}>
                <button type="button" className="ps-btn-secundario" disabled={enviando} onClick={() => (seguro ? hacer(() => quitarPotrero(potrero.id), 'potrero_quitado', () => navigate(VISTA, { replace: true })) : setSeguro(true))}>
                  {t(seguro ? 'potrero_quitar_seguro' : 'potrero_quitar_corto')}
                </button>
              </Fila>
            </ul>
            <DeDondeSale>{t('zonas_como_leer_ndvi')} {fuente}.</DeDondeSale>
          </>
        )}
      </div>
    </>
  )
}
