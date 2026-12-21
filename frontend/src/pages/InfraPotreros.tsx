import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Screen } from '../components/Screen'
import { Aviso } from '../components/Aviso'
import { Desplegable, TablaColumnas, TablaDatos } from '../components/TablaDatos'
import { MapaSolViento, type CapasMapaSol } from '../components/Mapa'
import { CampoNumero, CifraInfra, EncabezadoInfra, LeyendaMapa, ListaVerificar, Opciones, type MuestraLeyenda } from '../components/Infra'
import {
  calcularPlanInfra, leerPlanInfra, mensajeDeError, verParcela,
  type EntradaPotreros, type Estacion, type PlanPotreros, type Poligono, type Rebano,
} from '../lib/api'
import { colorDeToken } from '../lib/escalas'
import { fechaCorta, numero } from '../lib/formato'
import { claveRebano, leerRebano, moverPoste, postesCompartidos, textoAvisoPastoreo, TIPOS_ANIMAL } from '../lib/pastoreo'
import { guardar } from '../state/storage'
import { usePredio } from '../state/PredioContext'
import { useI18n } from '../i18n'
import { tr } from '../i18n/dictionary'

const ESTACIONES: Estacion[] = ['primavera', 'verano', 'otono', 'invierno']
type Modo = 'mover' | 'agua' | 'excluir'
type LonLat = { lon: number; lat: number }
const SI_NO = [true, false]
const TOPE_AGUA = 5          // los del servidor (repositorio_infra.EntradaPotreros)
const TOPE_ZONAS = 10
const TOPE_ESQUINAS = 40
const MIN_POTREROS = 2
const MAX_POTREROS = 12
const COLOR_APARTADO = { humedo: '--mapa-somera-2', arboles: '--oliva' } as const
const redondo = (v: number) => Number(v.toFixed(6))
const aLatLng = ([lon, lat]: number[]) => [lat, lon] as [number, number]

// Potreros: POST/GET /api/parcelas/{id}/infraestructura/potreros. El servidor divide; el productor corre los cercos y guarda.
export default function InfraPotreros() {
  const { idParcela } = usePredio()
  if (!idParcela) return <Navigate to="/terreno/perimetro" replace />
  return <Potreros key={idParcela} idParcela={idParcela} />
}

function Potreros({ idParcela }: { idParcela: number }) {
  const { t } = useI18n()
  const [perimetro, setPerimetro] = useState<Poligono | null>(null)
  const [aproximado, setAproximado] = useState(false)   // el servidor pide el borde dibujado
  const [rebano, setRebano] = useState<Rebano>(() => leerRebano(idParcela))
  const [cuantos, setCuantos] = useState('')
  const [agua, setAgua] = useState<LonLat[]>([])
  const [zonas, setZonas] = useState<number[][][]>([])
  const [humedo, setHumedo] = useState(true)   // apartar los bajos húmedos y los árboles que ve el satélite
  const [arboles, setArboles] = useState(true)
  const [borrador, setBorrador] = useState<number[][]>([])   // esquinas de la zona que se está marcando
  const [dibujo, setDibujo] = useState<Poligono[] | null>(null)   // los potreros con cercos corridos a mano
  const [plan, setPlan] = useState<PlanPotreros | null>(null)
  const [guardado, setGuardado] = useState<string | null>(null)
  const [actualizado, setActualizado] = useState<string | null>(null)
  const [estacion, setEstacion] = useState<Estacion>('primavera')
  const [modo, setModo] = useState<Modo>('mover')
  const [nota, setNota] = useState<string | null>(null)
  const [motivo, setMotivo] = useState<string | null>(null)
  const [calculando, setCalculando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let vigente = true
    verParcela(idParcela).then((p) => {
      if (!vigente) return
      setPerimetro(p.perimetro)
      setAproximado(p.origen_perimetro !== 'dibujado')
    }).catch((err) => vigente && setError(mensajeDeError(err, tr('infra_error_leer'))))
    leerPlanInfra(idParcela, 'potreros')
      .then((g) => {
        if (!vigente || !g) return
        const e = g.entrada
        setRebano((r) => ({ ...r, vaca: 0, vaquilla_novillo: 0, ternero: 0, oveja: 0, ...e.cabezas }))
        setCuantos(e.n_potreros ? String(e.n_potreros) : '')
        setAgua(e.agua ?? [])
        setZonas(e.excluir ?? [])
        setHumedo(e.separar_humedo ?? true)
        setArboles(e.separar_arboles ?? true)
        recibir(g.resultado, firma(e), g.actualizado)
      })
      .catch((err) => vigente && setError(mensajeDeError(err, tr('infra_error_leer'))))
    return () => {
      vigente = false
    }
  }, [idParcela])

  function recibir(r: PlanPotreros, f: string, fecha: string) {
    setPlan(r)
    setDibujo(r.corregido ? (r.potreros ?? []).map((p) => p.geometria) : null)
    setGuardado(f)
    setActualizado(fecha)
    if (r.estacion) setEstacion(r.estacion)
  }

  const n = cuantos.trim() === '' ? null : Number(cuantos)
  const nValido = n === null || (Number.isInteger(n) && n >= MIN_POTREROS && n <= MAX_POTREROS)
  const cabezas = Object.fromEntries(TIPOS_ANIMAL.map((k) => [k, rebano[k] || 0])) as Record<(typeof TIPOS_ANIMAL)[number], number>
  const hayAnimales = TIPOS_ANIMAL.some((k) => cabezas[k] > 0)
  const entrada: EntradaPotreros = { cabezas, n_potreros: n, agua, excluir: zonas, separar_humedo: humedo, separar_arboles: arboles }
  const actual = firma(entrada)
  const cambiado = plan !== null && actual !== guardado

  const deServidor = useMemo(() => (plan?.potreros ?? []).map((p) => p.geometria), [plan])
  const potreros = dibujo ?? deServidor
  const movido = dibujo !== null && dibujo.some((p, i) => JSON.stringify(p) !== JSON.stringify(deServidor[i]))
  const turnos = plan?.estaciones?.[estacion]

  const capas = useMemo<CapasMapaSol>(() => {
    const [amarillo, rojo, blanco] = [colorDeToken('--mapa-potrero'), colorDeToken('--semaforo-rojo'), colorDeToken('--blanco')]
    const areas: NonNullable<CapasMapaSol['areas']> = []
    for (const k of ['humedo', 'arboles'] as const) {
      const g = plan?.apartado?.[k].geometria
      const c = colorDeToken(COLOR_APARTADO[k])
      if (g) areas.push({ geometria: g, color: c, relleno: c, peso: 2, opacidad: 0.45 })
    }
    potreros.forEach((p, i) => areas.push({ geometria: p as GeoJSON.Polygon, color: amarillo, relleno: amarillo, peso: 4, opacidad: 0.12, texto: String(i + 1) }))
    const lineas: NonNullable<CapasMapaSol['lineas']> = []
    if (!movido) for (const x of turnos?.potreros ?? []) for (const l of x.lineas) lineas.push({ puntos: l.map(aLatLng), color: blanco, peso: 3, punteada: true })
    if (borrador.length > 1) lineas.push({ puntos: borrador.map(aLatLng), color: rojo, peso: 3, punteada: true })
    return {
      areas,
      lineas,
      poligonos: zonas.map((z) => ({ puntos: z.map(aLatLng), color: rojo, relleno: rojo, peso: 3, opacidad: 0.25 })),
      puntos: [
        ...(movido ? [] : plan?.bebederos ?? []).map((b) => ({ lon: b.punto[0], lat: b.punto[1], color: colorDeToken('--mapa-canal'), radio: 7 })),
        ...borrador.map(([lon, lat]) => ({ lon, lat, color: rojo, radio: 6 })),
        ...agua.map((a, i) => ({ ...a, color: colorDeToken('--agua'), texto: t('infra_pot_agua_n', { n: i + 1 }) })),
      ],
      manijas: modo === 'mover' ? postesCompartidos(potreros) : [],
    }
  }, [plan, potreros, movido, turnos, borrador, zonas, agua, modo, t])

  // Cambiar cuántos potreros o qué no se pastorea pide dividir de nuevo: lo corrido a mano ya no calza.
  function tocar(lon: number, lat: number) {
    if (modo === 'agua') {
      if (agua.length >= TOPE_AGUA) return setNota(t('infra_pot_tope_agua', { n: TOPE_AGUA }))
      setNota(null)
      return setAgua([...agua, { lon: redondo(lon), lat: redondo(lat) }])
    }
    if (zonas.length >= TOPE_ZONAS) return setNota(t('infra_cam_tope_zonas', { n: TOPE_ZONAS }))
    if (borrador.length >= TOPE_ESQUINAS) return setNota(t('infra_cam_tope_esquinas', { n: TOPE_ESQUINAS }))
    setNota(null)
    setBorrador([...borrador, [redondo(lon), redondo(lat)]])
  }

  function cerrarZona() {
    if (borrador.length < 3) return
    setZonas([...zonas, [...borrador, borrador[0]]])
    setBorrador([])
    setDibujo(null)
  }

  function cambiarModo(m: Modo) {
    setModo(m)
    setNota(null)
    if (m !== 'excluir') setBorrador([])
  }

  function enviar(conDibujo: boolean) {
    if (!hayAnimales || !nValido) return
    setCalculando(true)
    setError(null)
    setMotivo(null)
    guardar(claveRebano(idParcela), rebano)
    calcularPlanInfra(idParcela, 'potreros', { ...entrada, dibujo: conDibujo && dibujo ? dibujo.map((p) => p.coordinates) : null })
      .then((r) => (r.disponible ? recibir(r, actual, new Date().toISOString()) : setMotivo(r.motivo ?? null)))
      .catch((err) => setError(mensajeDeError(err, tr('infra_error_calcular'))))
      .finally(() => setCalculando(false))
  }

  const lista = (numeros?: number[]) => (numeros ?? []).map((x) => `${t('infra_pot_col_potrero').toLowerCase()} ${x}`).join(', ')
  const listo = plan?.potreros && turnos && !cambiado && !movido
  const fuentes = Object.entries(plan?.fuentes ?? {}).filter(([k, v]) => k !== 'sin_leer' && typeof v === 'string').map(([, v]) => v as string)
  const leyenda: MuestraLeyenda[] = [
    { forma: 'area', color: 'var(--mapa-potrero)', texto: t('infra_pot_ley_potrero') },
    ...(turnos?.potreros.some((x) => x.franjas > 1) ? [{ forma: 'linea' as const, color: 'var(--borde-control)', punteada: true, texto: t('infra_pot_ley_franja') }] : []),
    { forma: 'punto', color: 'var(--mapa-canal)', texto: t('infra_pot_ley_bebedero') },
    ...(agua.length ? [{ forma: 'punto' as const, color: 'var(--agua)', texto: t('infra_pot_ley_fuente') }] : []),
    ...(plan?.apartado?.humedo.ha ? [{ forma: 'area' as const, color: 'var(--mapa-somera-2)', texto: t('infra_pot_ley_humedo') }] : []),
    ...(plan?.apartado?.arboles.ha ? [{ forma: 'area' as const, color: 'var(--oliva)', texto: t('infra_pot_ley_arboles') }] : []),
    ...(zonas.length ? [{ forma: 'area' as const, color: 'var(--semaforo-rojo)', texto: t('infra_pot_ley_excluir') }] : []),
  ]

  return (
    <Screen>
      <EncabezadoInfra titulo={t('infra_ir_potreros')} />

      <div className="ps-pad-16" style={{ marginTop: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        {error ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : null}
        {aproximado ? (
          <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }} accion={<Link to="/terreno/perimetro" style={{ color: 'var(--verde)', fontWeight: 800 }}>{t('infra_ir_perimetro')}</Link>}>
            {t('infra_dibuja_perimetro')}
          </Aviso>
        ) : <>
          {perimetro ? (
            <MapaSolViento
              perimetro={perimetro} capas={capas} etiqueta={t('infra_pot_mapa_aria')} brujula={false}
              onTocar={modo === 'mover' ? undefined : tocar} textoMarcar={t('infra_cam_marcar_centro')}
              onMover={(id, lon, lat) => setDibujo(moverPoste(potreros, id, lon, lat))}
            />
          ) : <div className="ps-mapa" aria-hidden="true" />}

          {listo ? <Opciones etiqueta={t('infra_pot_estacion')} valor={estacion} onCambio={setEstacion} opciones={ESTACIONES.map((e) => ({ valor: e, texto: t(`infra_pot_${e}`) }))} /> : null}

          <Opciones etiqueta={t('infra_pot_que_haces')} valor={modo} onCambio={cambiarModo} opciones={(['mover', 'agua', 'excluir'] as const).map((m) => ({ valor: m, texto: t(`infra_pot_modo_${m}`) }))} />
          <span className="ps-nota" role="status">{nota ?? t(modo === 'mover' && !potreros.length ? 'infra_pot_nota_sin_plan' : `infra_pot_nota_${modo}`)}</span>
          {borrador.length ? (
            <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
              <button type="button" className="ps-btn-secundario" onClick={() => setBorrador(borrador.slice(0, -1))} style={{ flex: 1, minHeight: 48 }}>{t('infra_cam_quitar_esquina')}</button>
              <button type="button" className="ps-btn-secundario" disabled={borrador.length < 3} onClick={cerrarZona} style={{ flex: 1, minHeight: 48 }}>{t('infra_cam_cerrar_zona', { n: borrador.length })}</button>
            </div>
          ) : null}
          {agua.length || zonas.length ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
              {agua.map((a, i) => <Marcado key={`a${i}`} nombre={t('infra_pot_agua_n', { n: i + 1 })} color="--agua" redonda onQuitar={() => setAgua(agua.filter((x) => x !== a))} />)}
              {zonas.map((z, i) => <Marcado key={`z${i}`} nombre={t('infra_pot_zona_n', { n: i + 1 })} color="--semaforo-rojo" onQuitar={() => { setZonas(zonas.filter((x) => x !== z)); setDibujo(null) }} />)}
            </div>
          ) : null}

          <section className="ps-card" aria-labelledby="rebano-titulo" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            <h2 id="rebano-titulo" className="ps-h2" style={{ margin: 0 }}>{t('infra_pot_rebano')}</h2>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
              {TIPOS_ANIMAL.map((k) => (
                <CampoNumero key={k} entero etiqueta={t(`pastoreo_${k}`)} valor={rebano[k] ? String(rebano[k]) : ''} onCambio={(v) => setRebano((r) => ({ ...r, [k]: Math.min(5000, Number(v.replace(/\D/g, ''))) }))} />
              ))}
            </div>
            <CampoNumero entero etiqueta={t('infra_pot_cuantos')} nota={`${MIN_POTREROS}–${MAX_POTREROS}`} valor={cuantos} onCambio={(v) => { setCuantos(v.replace(/\D/g, '')); setDibujo(null) }} />
            <Opciones etiqueta={t('infra_pot_apartar_humedo')} valor={humedo} onCambio={(v) => { setHumedo(v); setDibujo(null) }} opciones={SI_NO.map((v) => ({ valor: v, texto: t(v ? 'si' : 'no') }))} />
            <Opciones etiqueta={t('infra_pot_apartar_arboles')} valor={arboles} onCambio={(v) => { setArboles(v); setDibujo(null) }} opciones={SI_NO.map((v) => ({ valor: v, texto: t(v ? 'si' : 'no') }))} />
          </section>

          {!hayAnimales ? <span className="ps-nota">{t('infra_pot_falta_rebano')}</span> : null}
          {movido ? <Aviso tono="info" rol="ninguno" style={{ margin: 0 }}>{t('infra_pot_moviste')}</Aviso>
            : cambiado ? <Aviso tono="info" rol="ninguno" style={{ margin: 0 }}>{t('infra_pot_cambiaste')}</Aviso> : null}
          {motivo ? <Aviso tono="advertencia" style={{ margin: 0 }}>{t(`infra_pot_motivo_${motivo}`)}</Aviso> : null}
          <button type="button" className="ps-btn" disabled={!hayAnimales || !nValido || calculando} onClick={() => enviar(dibujo !== null)}>
            {calculando ? t('infra_calculando') : t(dibujo ? 'infra_pot_guardar' : 'infra_pot_dividir')}
          </button>
          {dibujo ? <button type="button" className="ps-btn-secundario" disabled={!hayAnimales || calculando} onClick={() => enviar(false)}>{t('infra_pot_dividir_de_nuevo')}</button> : null}
        </>}

        {listo && plan.potreros ? <>
          <CifraInfra
            rotulo={t('infra_pot_cifra')} cifra={numero(plan.potreros.length)} unidad={t('infra_pot_unidad')}
            lectura={t('infra_pot_lectura', { ha: numero((plan.pastoreo_ha ?? 0) / plan.potreros.length, 2), estacion: t(`infra_pot_${estacion}`).toLowerCase(), d: turnos.descanso_dias })}
          />
          <div className="ps-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            <LeyendaMapa items={leyenda} />
            <TablaDatos filas={[
              [t('infra_pot_fila_cerco'), `${numero(plan.cerco_m)} m`],
              [t('infra_pot_fila_bebederos'), numero(plan.bebederos?.length)],
              ...(plan.manguera_m != null ? [[t('infra_pot_fila_manguera'), `${numero(plan.manguera_m)} m`]] as [string, string][] : []),
              [t('infra_pot_fila_pastoreo'), `${numero(plan.pastoreo_ha, 2)} ha`],
              ...(plan.apartado?.humedo.ha ? [[t('infra_pot_fila_humedo'), `${numero(plan.apartado.humedo.ha, 2)} ha`]] as [string, string][] : []),
              ...(plan.apartado?.arboles.ha ? [[t('infra_pot_fila_arboles'), `${numero(plan.apartado.arboles.ha, 2)} ha`]] as [string, string][] : []),
              ...((plan.sin_usar_ha ?? 0) >= 0.1 ? [[t('infra_pot_fila_sin_usar'), `${numero(plan.sin_usar_ha, 2)} ha`]] as [string, string][] : []),
            ]} />
            <Desplegable titulo={t('infra_pot_cada_uno')} resumen={t(`infra_pot_${estacion}`)}>
              <TablaColumnas
                columnas={[t('infra_pot_col_potrero'), t('infra_pot_col_ha'), t('infra_pot_col_dias'), t('infra_pot_col_franjas')]}
                filas={plan.potreros.map((p, i) => [String(p.numero), numero(p.ha, 2), numero(turnos.potreros[i].dias, 0), numero(turnos.potreros[i].franjas)])}
              />
            </Desplegable>
          </div>
          {(plan.rebano?.avisos ?? []).map((a) => <Aviso key={a.tipo} tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{textoAvisoPastoreo(a, t)}</Aviso>)}
          {(plan.avisos ?? []).map((a) => (
            <Aviso key={a.tipo} tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t(`infra_pot_aviso_${a.tipo}`, { ha: numero(a.ha), pct: numero(a.pct), m: numero(a.m), lista: lista(a.potreros) })}</Aviso>
          ))}
          {(plan.fuentes?.sin_leer as string[] | undefined)?.length ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('infra_pot_sin_leer')}</Aviso> : null}
          <div className="ps-card">
            <Desplegable titulo={t('infra_verificar')} nivel={2}><ListaVerificar claves={plan.verificar_en_terreno ?? []} /></Desplegable>
            <Desplegable titulo={t('infra_como_se_calculo')} resumen={actualizado ? fechaCorta(actualizado) : undefined}>
              <span className="ps-nota">{t('infra_pot_supuestos', { d: plan.rebano?.ocupacion_max_dias ?? 7 })}</span>
            </Desplegable>
            <Desplegable titulo={t('infra_no_muestra')}><span className="ps-nota">{t('infra_pot_no_muestra')}</span></Desplegable>
          </div>
          {fuentes.length ? <Link to="/fuentes" className="ps-atribucion" style={{ textDecoration: 'none' }}>{t('infra_fuentes', { fuentes: fuentes.join(' · ') })}</Link> : null}
        </> : null}
      </div>
    </Screen>
  )
}

// Lo que se manda al servidor, sin el dibujo, para saber si algo cambió desde el último plan.
function firma(e: EntradaPotreros): string {
  return JSON.stringify([TIPOS_ANIMAL.map((k) => e.cabezas[k] ?? 0), e.n_potreros ?? null, (e.agua ?? []).map((a) => [a.lon, a.lat]), e.excluir ?? [], e.separar_humedo ?? true, e.separar_arboles ?? true])
}

function Marcado({ nombre, color, redonda, onQuitar }: { nombre: string; color: string; redonda?: boolean; onQuitar: () => void }) {
  const { t } = useI18n()
  return (
    <button type="button" className="ps-pill" aria-label={t('infra_cam_quitar', { nombre })} onClick={onQuitar} style={{ padding: '0 var(--space-3)', gap: 'var(--space-2)', background: 'var(--blanco)' }}>
      <span aria-hidden="true" style={{ width: 14, height: 14, borderRadius: redonda ? 7 : 3, background: `var(${color})` }} />
      {nombre}
      <span aria-hidden="true" style={{ color: 'var(--texto-tenue)' }}>×</span>
    </button>
  )
}
