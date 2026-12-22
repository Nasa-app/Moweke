import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Aviso } from './Aviso'
import { MapaCeldas } from './Mapa'
import { Desplegable, TablaDatos } from './TablaDatos'
import { aguaSomera, guardarConfigAgua, type AguaSomera, type CeldaMapa, type ChequeoAgua, type NivelAguaSomera, type Poligono, type PuntoChequeoAgua } from '../lib/api'
import { fechaCorta } from '../lib/formato'
import { useI18n } from '../i18n'
import { colorDeToken } from '../lib/escalas'

// Donde conviene buscar agua somera primero. Nunca dice "aqui hay agua": ordena donde mirar y deja la confirmacion a la
// lista de chequeo en terreno.
const VALOR: Record<NivelAguaSomera, number> = { primero: 2, segundo: 1, poco: 0 }
const COLOR = ['--mapa-somera-1', '--mapa-somera-2', '--mapa-somera-3']   // poco, segunda opcion, buscar primero
const PUNTOS: PuntoChequeoAgua[] = ['plantas', 'vertiente', 'norias', 'barreno', 'sev']
const SEGUNDOS_ENTRE_CONSULTAS = 20

export function TarjetaAguaSomera({ idParcela, perimetro }: { idParcela: number; perimetro: Poligono | null }) {
  const { t } = useI18n()
  const [datos, setDatos] = useState<AguaSomera | null>(null)
  const [error, setError] = useState(false)
  const [chequeo, setChequeo] = useState<ChequeoAgua>({})

  useEffect(() => {
    let vivo = true
    let reloj: ReturnType<typeof setTimeout> | undefined
    const consultar = () => aguaSomera(idParcela)
      .then((d) => {
        if (!vivo) return
        setDatos(d)
        setChequeo(d.chequeo_agua ?? {})
        if (d.cargando?.length) reloj = setTimeout(consultar, SEGUNDOS_ENTRE_CONSULTAS * 1000)
      })
      .catch(() => vivo && setError(true))
    consultar()
    return () => { vivo = false; if (reloj) clearTimeout(reloj) }
  }, [idParcela])

  const celdas = useMemo<CeldaMapa[]>(() => (datos?.mapa?.features ?? []).map((f, n) => ({
    type: 'Feature', geometry: f.geometry,
    properties: { i: n, j: 0, fraccion_dentro: 1, valor: VALOR[f.properties.nivel], fecha: null, dias_de_antiguedad: null, visible: 1 },
  })), [datos])
  const colorDe = useCallback((v: number) => colorDeToken(COLOR[v] ?? COLOR[0]), [])

  function marcar(punto: PuntoChequeoAgua, hecho: boolean) {
    setChequeo((c) => ({ ...c, [punto]: hecho }))
    guardarConfigAgua(idParcela, { chequeo_agua: { [punto]: hecho } }).catch(() => {})
  }

  if (error) return <Aviso tono="error" style={{ margin: 0 }}>{t('somera_error')}</Aviso>
  if (!datos) return <span className="ps-nota">{t('cargando')}</span>
  if (!datos.disponible) {
    return datos.motivo === 'perimetro_aproximado'
      ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('hidrico_motivo_perimetro_aproximado')}{' '}<Link to="/terreno/perimetro" style={{ color: 'var(--verde)', fontWeight: 'var(--fw-titulo)' }}>{t('desague_dibujar')}</Link></Aviso>
      : <span className="ps-nota">{datos.cargando?.length ? t('somera_cargando') : t('desague_motivo_sin_dem')}</span>
  }

  const conteo = datos.conteo ?? { primero: 0, segundo: 0, poco: 0 }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      <Aviso tono="info" rol="ninguno" style={{ margin: 0 }}>{t('somera_no_es_certeza')}</Aviso>
      {datos.por_celda && perimetro ? (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, auto)', justifyContent: 'start', gap: 'var(--space-2) var(--space-5)', fontSize: 'var(--fs-md)', fontWeight: 'var(--fw-fuerte)' }}>
            {(['primero', 'segundo', 'poco'] as NivelAguaSomera[]).map((n) => (
              <span key={n} style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <span aria-hidden="true" style={{ width: 16, height: 16, borderRadius: 4, background: `var(${COLOR[VALOR[n]]})` }} />{t(`somera_nivel_${n}`)}
              </span>
            ))}
          </div>
          <MapaCeldas perimetro={perimetro} celdas={celdas} colorDe={colorDe} elegida={null} onElegir={() => {}} etiqueta={t('somera_titulo')} />
          <TablaDatos filas={[
            [t('somera_nivel_primero'), `${conteo.primero}`],
            [t('somera_nivel_segundo'), `${conteo.segundo}`],
            [t('somera_nivel_poco'), `${conteo.poco}`],
          ]} />
        </>
      ) : (
        <TablaDatos filas={[[t('somera_predio'), t(`somera_nivel_${datos.nivel_predio ?? 'poco'}`)]]} />
      )}
      {datos.motivo === 'predio_chico' ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('somera_predio_chico')}</Aviso> : null}
      {!datos.con_verdor_verano ? (
        <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{datos.cargando?.includes('verdor_verano') ? t('somera_verano_cargando') : t('somera_sin_verano')}</Aviso>
      ) : null}
      {datos.celdas_nadi ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('somera_nadi', { n: String(datos.celdas_nadi) })}</Aviso> : null}

      <div>
        <Desplegable titulo={t('somera_chequeo')} nivel={2} abierto resumen={`${PUNTOS.filter((p) => chequeo[p]).length}/${PUNTOS.length}`}>
          {PUNTOS.map((p) => (
            <label key={p} style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'flex-start', minHeight: 44, cursor: 'pointer' }}>
              <input type="checkbox" checked={!!chequeo[p]} onChange={(e) => marcar(p, e.target.checked)} style={{ width: 24, height: 24, flex: 'none', marginTop: 2 }} />
              <span><strong>{t(`somera_chequeo_${p}`)}</strong><br /><span className="ps-nota">{t(`somera_chequeo_${p}_detalle`)}</span></span>
            </label>
          ))}
        </Desplegable>
        <Desplegable titulo={t('somera_como_se_calcula')}>
          <span className="ps-nota">{t('somera_metodo')}</span>
          {datos.ventana_verano ? <span className="ps-nota">{t('somera_ventana', { desde: fechaCorta(datos.ventana_verano[0]), hasta: fechaCorta(datos.ventana_verano[1]) })}</span> : null}
        </Desplegable>
      </div>
    </div>
  )
}
