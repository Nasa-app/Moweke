import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Screen } from '../components/Screen'
import { Aviso } from '../components/Aviso'
import { Desplegable, TablaColumnas, TablaDatos } from '../components/TablaDatos'
import { MapaSolViento, type CapasMapaSol } from '../components/Mapa'
import { CifraInfra, EncabezadoInfra, LeyendaMapa, ListaVerificar, Opciones } from '../components/Infra'
import {
  calcularPlanInfra, leerPlanInfra, mensajeDeError, verParcela,
  type PlanCaminos, type Poligono, type PuntoCamino, type TipoPuntoCamino, type TipoTramo,
} from '../lib/api'
import { colorDeToken } from '../lib/escalas'
import { fechaCorta, nombreMes, numero } from '../lib/formato'
import { cortarLinea } from '../lib/infraMapa'
import { usePredio } from '../state/PredioContext'
import { useI18n } from '../i18n'
import { tr } from '../i18n/dictionary'

const TIPOS: TipoPuntoCamino[] = ['acceso', 'casa', 'corrales', 'estanque', 'potrero']
const TOPE_PUNTOS = 12
const COLOR_TRAMO: Record<TipoTramo, string> = { llana: '--mapa-camino', moderada: '--semaforo-amarillo', zigzag: '--semaforo-rojo' }
const colorPunto = (tipo: TipoPuntoCamino) => (tipo === 'estanque' ? '--agua' : '--verde')

// Caminos: POST/GET /api/parcelas/{id}/infraestructura/caminos. El productor marca la entrada y los puntos a unir.
export default function InfraCaminos() {
  const { t } = useI18n()
  const { idParcela } = usePredio()
  const [perimetro, setPerimetro] = useState<Poligono | null>(null)
  const [aproximado, setAproximado] = useState(false)   // el servidor pide el borde dibujado
  const [puntos, setPuntos] = useState<PuntoCamino[]>([])
  const [guardados, setGuardados] = useState<PuntoCamino[] | null>(null)
  const [tipo, setTipo] = useState<TipoPuntoCamino>('acceso')
  const [nota, setNota] = useState<string | null>(null)
  const [plan, setPlan] = useState<PlanCaminos | null>(null)
  const [fallo, setFallo] = useState<PlanCaminos | null>(null)
  const [actualizado, setActualizado] = useState<string | null>(null)
  const [leido, setLeido] = useState(false)
  const [calculando, setCalculando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    verParcela(idParcela).then((p) => {
      if (!vigente) return
      setPerimetro(p.perimetro)
      setAproximado(p.origen_perimetro !== 'dibujado')
    }).catch((err) => vigente && setError(mensajeDeError(err, tr('infra_error_leer'))))
    leerPlanInfra(idParcela, 'caminos')
      .then((g) => {
        if (!vigente || !g) return
        setPuntos(g.entrada.puntos)
        setGuardados(g.entrada.puntos)
        setTipo('casa')
        setPlan(g.resultado)
        setActualizado(g.actualizado)
      })
      .catch((err) => vigente && setError(mensajeDeError(err, tr('infra_error_leer'))))
      .finally(() => vigente && setLeido(true))
    return () => {
      vigente = false
    }
  }, [idParcela])

  // Nombre visible: el tipo y, si hay más de uno, su número. Al servidor va un nombre sin tildes (tipo_n).
  const rotulo = useMemo(() => {
    const porNombre: Record<string, string> = {}
    for (const p of puntos) {
      const mismos = puntos.filter((q) => q.tipo === p.tipo)
      porNombre[p.nombre] = t(`infra_cam_tipo_${p.tipo}`) + (mismos.length > 1 ? ` ${mismos.indexOf(p) + 1}` : '')
    }
    return (nombre: string) => porNombre[nombre] ?? nombre
  }, [puntos, t])

  const cambiado = JSON.stringify(puntos) !== JSON.stringify(guardados)
  const rutas = useMemo(() => (plan?.disponible && !cambiado ? plan.rutas ?? [] : []), [plan, cambiado])

  const capas = useMemo<CapasMapaSol>(() => {
    const lineas: NonNullable<CapasMapaSol['lineas']> = []
    for (const r of rutas) {
      const piezas = cortarLinea(r.geometria.coordinates, r.tramos.map((x) => x.largo_m))
      piezas.forEach((pieza, i) => lineas.push({ puntos: pieza, color: colorDeToken(COLOR_TRAMO[r.tramos[i]?.tipo ?? 'llana']), peso: 5, punteada: true }))
    }
    const alcantarillas = rutas.flatMap((r) => r.obras.alcantarillas).map((a) => ({ lon: a.punto[0], lat: a.punto[1], color: colorDeToken('--mapa-canal'), radio: 7 }))
    return {
      lineas,
      puntos: [
        ...alcantarillas,
        ...puntos.map((p) => ({ lon: p.lon, lat: p.lat, color: colorDeToken(colorPunto(p.tipo)), texto: rotulo(p.nombre) })),
      ],
    }
  }, [rutas, puntos, rotulo])

  if (!idParcela) return <Navigate to="/terreno/perimetro" replace />

  function poner(lon: number, lat: number) {
    const reemplaza = tipo === 'acceso' && puntos.some((p) => p.tipo === 'acceso')
    if (!reemplaza && puntos.length >= TOPE_PUNTOS) return setNota(t('infra_cam_tope'))
    const base = reemplaza ? puntos.filter((p) => p.tipo !== 'acceso') : puntos
    let n = 1
    while (base.some((p) => p.nombre === `${tipo}_${n}`)) n++
    setPuntos([...base, { nombre: `${tipo}_${n}`, tipo, lon: Number(lon.toFixed(6)), lat: Number(lat.toFixed(6)) }])
    setNota(reemplaza ? t('infra_cam_un_acceso') : null)
    if (tipo === 'acceso') setTipo('casa')
  }

  const hayAcceso = puntos.some((p) => p.tipo === 'acceso')
  const listo = hayAcceso && puntos.length >= 2

  function calcular() {
    if (!idParcela || !listo) return
    const enviados = puntos
    setCalculando(true)
    setError(null)
    calcularPlanInfra(idParcela, 'caminos', { puntos: enviados, evitar: [] })
      .then((r) => {
        if (!r.disponible) return setFallo(r)
        setFallo(null)
        setPlan(r)
        setGuardados(enviados)
        setActualizado(new Date().toISOString())
      })
      .catch((err) => setError(mensajeDeError(err, tr('infra_error_calcular'))))
      .finally(() => setCalculando(false))
  }

  const obras = rutas.reduce(
    (s, r) => ({ zigzag: s.zigzag + r.longitud_con_zigzag_m, cuneta: s.cuneta + r.obras.cuneta_m, sombra: s.sombra + r.obras.ladera_sombra_m }),
    { zigzag: 0, cuneta: 0, sombra: 0 },
  )
  const sinPaso = plan?.meses?.sin_paso_sin_ripio ?? []
  const arbolado = plan?.bosque?.cruza_arbolado_m ?? 0
  const sinLeer = ((plan?.fuentes?.sin_leer as string[] | undefined) ?? []).length > 0
  const verificar = rutas.flatMap((r) => r.verificar_en_terreno)
  const fuentes = plan?.fuentes ? Object.entries(plan.fuentes).filter(([k, v]) => k !== 'sin_leer' && typeof v === 'string').map(([, v]) => v as string) : []

  return (
    <Screen>
      <EncabezadoInfra titulo={t('infra_cam_titulo')} />

      <div className="ps-pad-16" style={{ marginTop: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        {error ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : null}
        {aproximado ? (
          <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }} accion={<Link to="/terreno/perimetro" style={{ color: 'var(--verde)', fontWeight: 800 }}>{t('infra_ir_perimetro')}</Link>}>
            {t('infra_dibuja_perimetro')}
          </Aviso>
        ) : null}
        {aproximado ? null : perimetro ? (
          <MapaSolViento perimetro={perimetro} capas={capas} etiqueta={t('infra_cam_mapa_aria')} onTocar={poner} textoMarcar={t('infra_cam_marcar_centro')} brujula={false} />
        ) : (
          <div className="ps-mapa" aria-hidden="true" />
        )}

        {aproximado ? null : <>
        <Opciones etiqueta={t('infra_cam_que_pones')} valor={tipo} onCambio={setTipo} opciones={TIPOS.map((k) => ({ valor: k, texto: t(`infra_cam_tipo_${k}`) }))} />
        <span className="ps-nota" role="status">{nota ?? t('infra_cam_toca', { tipo: t(`infra_cam_tipo_${tipo}`) })}</span>

        {puntos.length ? (
          <div className="ps-card-plana" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
            <span style={{ fontSize: 'var(--fs-md)', fontWeight: 'var(--fw-fuerte)' }}>{t('infra_cam_puntos')}</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
              {puntos.map((p) => (
                <button key={p.nombre} type="button" className="ps-pill" aria-label={t('infra_cam_quitar', { nombre: rotulo(p.nombre) })} onClick={() => setPuntos((l) => l.filter((q) => q !== p))} style={{ padding: '0 var(--space-3)', gap: 'var(--space-2)', background: 'var(--blanco)' }}>
                  <span aria-hidden="true" style={{ width: 14, height: 14, borderRadius: 7, background: `var(${colorPunto(p.tipo)})` }} />
                  {rotulo(p.nombre)}
                  <span aria-hidden="true" style={{ color: 'var(--texto-tenue)' }}>×</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {!hayAcceso && puntos.length ? <span className="ps-nota">{t('infra_cam_falta_acceso')}</span> : null}
        {plan && cambiado ? <Aviso tono="info" rol="ninguno" style={{ margin: 0 }}>{t('infra_cam_cambiaste')}</Aviso> : null}
        {fallo ? (
          <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>
            {t(`infra_cam_motivo_${fallo.motivo}`) !== `infra_cam_motivo_${fallo.motivo}` ? t(`infra_cam_motivo_${fallo.motivo}`) : t('infra_error_calcular')}
          </Aviso>
        ) : null}
        <button type="button" className="ps-btn" disabled={!listo || calculando} onClick={calcular}>
          {calculando ? t('infra_calculando') : plan ? t('infra_recalcular') : t('infra_calcular')}
        </button>
        </>}

        {rutas.length && plan ? (
          <>
            <CifraInfra rotulo={t('infra_cam_cifra')} cifra={numero(plan.longitud_total_m)} unidad="m" lectura={t(rutas.length === 1 ? 'infra_cam_lectura_uno' : 'infra_cam_lectura', { n: rutas.length })} />
            <div className="ps-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              <LeyendaMapa items={[
                { forma: 'linea', color: 'var(--mapa-camino)', punteada: true, texto: t('infra_cam_ley_llana') },
                { forma: 'linea', color: 'var(--semaforo-amarillo)', punteada: true, texto: t('infra_cam_ley_moderada') },
                { forma: 'linea', color: 'var(--semaforo-rojo)', punteada: true, texto: t('infra_cam_ley_zigzag') },
                { forma: 'punto', color: 'var(--verde)', texto: t('infra_cam_ley_punto') },
                ...(plan.alcantarillas ? [{ forma: 'punto' as const, color: 'var(--mapa-canal)', texto: t('infra_cam_ley_alcantarilla') }] : []),
              ]} />
              <TablaDatos filas={[
                ...(obras.zigzag > (plan.longitud_total_m ?? 0) ? [[t('infra_cam_fila_zigzag'), `${numero(obras.zigzag)} m`]] as [string, string][] : []),
                [t('infra_cam_fila_alcantarillas'), numero(plan.alcantarillas)],
                [t('infra_cam_fila_cuneta'), `${numero(obras.cuneta)} m`],
                ...(plan.ripio_m3 ? [[t('infra_cam_fila_ripio'), `${numero(plan.ripio_m3)} m³`]] as [string, string][] : []),
                ...(obras.sombra ? [[t('infra_cam_fila_sombra'), `${numero(obras.sombra)} m`]] as [string, string][] : []),
              ]} />
              <Desplegable titulo={t('infra_cam_tramos')}>
                <TablaColumnas
                  columnas={[t('infra_cam_col_tramo'), t('infra_cam_col_largo'), t('infra_cam_col_desnivel')]}
                  filas={rutas.map((r) => [`${rotulo(r.desde)} → ${rotulo(r.hasta)}`, `${numero(r.longitud_m)} m`, `${numero(r.desnivel_m)} m`])}
                />
              </Desplegable>
            </div>
            {sinPaso.length ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('infra_cam_meses', { meses: sinPaso.map((m) => nombreMes(m - 1)).join(', ') })}</Aviso> : null}
            {arbolado > 0 ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('infra_cam_arbolado', { m: numero(arbolado) })}</Aviso> : null}
            {sinLeer ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('infra_cam_sin_leer')}</Aviso> : null}
            {rutas.some((r) => r.confianza === 'baja') ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('infra_confianza_baja')}</Aviso> : null}
          </>
        ) : null}

        {leido && rutas.length ? (
          <div className="ps-card">
            <Desplegable titulo={t('infra_verificar')} nivel={2}>
              <ListaVerificar claves={verificar} />
            </Desplegable>
            <Desplegable titulo={t('infra_como_se_calculo')} resumen={actualizado ? fechaCorta(actualizado) : undefined}>
              <span className="ps-nota">{t('infra_cam_supuestos')}</span>
            </Desplegable>
            <Desplegable titulo={t('infra_no_muestra')}>
              <span className="ps-nota">{t('infra_cam_no_muestra')}</span>
            </Desplegable>
          </div>
        ) : null}

        {fuentes.length && rutas.length ? (
          <Link to="/fuentes" className="ps-atribucion" style={{ textDecoration: 'none' }}>{t('infra_fuentes', { fuentes: fuentes.join(' · ') })}</Link>
        ) : null}
      </div>
    </Screen>
  )
}
