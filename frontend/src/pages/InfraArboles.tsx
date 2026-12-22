import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Screen } from '../components/Screen'
import { Aviso } from '../components/Aviso'
import { Desplegable, TablaColumnas, TablaDatos } from '../components/TablaDatos'
import { MapaSolViento, type CapasMapaSol } from '../components/Mapa'
import { CampoNumero, CifraInfra, EncabezadoInfra, LeyendaMapa, ListaVerificar } from '../components/Infra'
import { calcularPlanInfra, leerPlanInfra, mensajeDeError, verParcela, type EntradaArboles, type PlanArboles, type Poligono } from '../lib/api'
import { colorDeToken } from '../lib/escalas'
import { fechaCorta, leerNumero, numero } from '../lib/formato'
import { segmento, sectorViento } from '../lib/infraMapa'
import { usePredio } from '../state/PredioContext'
import { useI18n } from '../i18n'
import { tr } from '../i18n/dictionary'

const texto = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n).replace('.', ','))
const aLatLon = ([lon, lat]: [number, number]): [number, number] => [lat, lon]

// Árboles del predio: POST/GET /api/parcelas/{id}/infraestructura/arboles.
export default function InfraArboles() {
  const { t, idioma } = useI18n()
  const { idParcela } = usePredio()
  const [perimetro, setPerimetro] = useState<Poligono | null>(null)
  const [aproximado, setAproximado] = useState(false)   // el servidor pide el borde dibujado
  const [altura, setAltura] = useState('')
  const [vacas, setVacas] = useState('')
  const [animales, setAnimales] = useState<{ lon: number; lat: number } | null>(null)
  const [marcando, setMarcando] = useState(false)
  const [plan, setPlan] = useState<PlanArboles | null>(null)
  const [fallo, setFallo] = useState(false)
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
    leerPlanInfra(idParcela, 'arboles')
      .then((g) => {
        if (!vigente || !g) return
        setAltura(texto(g.entrada.altura_objetivo_m))
        setVacas(texto(g.entrada.vacas))
        setAnimales(g.entrada.punto_animales ?? null)
        setPlan(g.resultado)
        setActualizado(g.actualizado)
      })
      .catch((err) => vigente && setError(mensajeDeError(err, tr('infra_error_leer'))))
      .finally(() => vigente && setLeido(true))
    return () => {
      vigente = false
    }
  }, [idParcela])

  const listo = plan?.disponible ? plan : null
  const sombra = listo?.sombra_ganado

  const capas = useMemo<CapasMapaSol>(() => {
    const lineas: NonNullable<CapasMapaSol['lineas']> = []
    const puntos: NonNullable<CapasMapaSol['puntos']> = []
    if (listo) {
      const oliva = colorDeToken('--oliva')
      const blanco = colorDeToken('--blanco')
      const amarillo = colorDeToken('--semaforo-amarillo')
      for (const c of listo.cortinas ?? []) {
        const eje = segmento(c.centro, c.azimut_eje, c.largo_m)
        lineas.push({ puntos: eje, color: blanco, peso: 8 }, { puntos: eje, color: oliva, peso: 5 })
        for (const h of c.huecos) lineas.push({ puntos: segmento(h.punto, c.azimut_eje, Math.max(h.largo_m, 8)), color: amarillo, peso: 5 })
      }
      // Las punteadas llevan un borde blanco debajo para que se lean sobre el satélite.
      for (const h of listo.cortinas_nuevas?.hileras ?? []) {
        const eje: [number, number][] = [aLatLon(h.desde), aLatLon(h.hasta)]
        lineas.push({ puntos: eje, color: blanco, peso: 8 }, { puntos: eje, color: oliva, peso: 5, punteada: true })
      }
      const sugerida = sombra?.hilera_sugerida
      if (sugerida && !sombra?.cubre) {
        const eje: [number, number][] = [aLatLon(sugerida.desde), aLatLon(sugerida.hasta)]
        lineas.push({ puntos: eje, color: blanco, peso: 8 }, { puntos: eje, color: colorDeToken('--ilus-sol'), peso: 5, punteada: true })
      }
    }
    if (animales) puntos.push({ lon: animales.lon, lat: animales.lat, color: colorDeToken('--ilus-techo'), radio: 7, texto: t('infra_arb_ley_animales') })
    return { lineas, puntos }
  }, [listo, sombra, animales, t])

  if (!idParcela) return <Navigate to="/terreno/perimetro" replace />

  function calcular(e: FormEvent) {
    e.preventDefault()
    if (!idParcela) return
    const nVacas = leerNumero(vacas)
    const entrada: EntradaArboles = {
      altura_objetivo_m: leerNumero(altura) || null,
      vacas: nVacas ? Math.round(nVacas) : null,
      punto_animales: animales,
    }
    setCalculando(true)
    setError(null)
    setMarcando(false)
    calcularPlanInfra(idParcela, 'arboles', entrada)
      .then((r) => {
        setFallo(!r.disponible)
        if (!r.disponible) return
        setPlan(r)
        setActualizado(new Date().toISOString())
      })
      .catch((err) => setError(mensajeDeError(err, tr('infra_error_calcular'))))
      .finally(() => setCalculando(false))
  }

  const prot = listo?.proteccion
  const conViento = !!listo?.viento && prot?.fuerte_pct !== undefined
  const nuevas = listo?.cortinas_nuevas
  const alturaObj = listo?.altura_objetivo
  const fuentes = listo?.fuentes ? Object.values(listo.fuentes).filter((v): v is string => !!v) : []

  const formulario = (
    <form onSubmit={calcular} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      <CampoNumero etiqueta={t('infra_opcional', { campo: t('infra_arb_altura') })} nota={t('infra_arb_altura_nota')} valor={altura} onCambio={setAltura} />
      <CampoNumero entero etiqueta={t('infra_opcional', { campo: t('infra_arb_vacas') })} valor={vacas} onCambio={setVacas} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
        <span style={{ fontSize: 'var(--fs-md)', fontWeight: 'var(--fw-fuerte)' }}>{t('infra_opcional', { campo: t('infra_arb_animales') })}</span>
        <span className="ps-nota" role="status">{marcando ? t('infra_arb_toca_animales') : animales ? null : t('infra_arb_sin_punto')}</span>
        <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
          <button type="button" className="ps-btn-secundario" aria-pressed={marcando} onClick={() => setMarcando((m) => !m)} style={{ flex: 1, minHeight: 48 }}>{t('infra_arb_marcar_animales')}</button>
          {animales ? <button type="button" className="ps-btn-secundario" onClick={() => setAnimales(null)} style={{ flex: 1, minHeight: 48 }}>{t('infra_arb_quitar_animales')}</button> : null}
        </div>
      </div>
      <button type="submit" className="ps-btn" disabled={calculando}>
        {calculando ? t('infra_calculando') : plan ? t('infra_recalcular') : t('infra_calcular')}
      </button>
    </form>
  )

  return (
    <Screen>
      <EncabezadoInfra titulo={t('infra_arb_titulo')} />

      <div className="ps-pad-16" style={{ marginTop: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        {error ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : null}
        {aproximado ? (
          <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }} accion={<Link to="/terreno/perimetro" style={{ color: 'var(--verde)', fontWeight: 'var(--fw-titulo)' }}>{t('infra_ir_perimetro')}</Link>}>
            {t('infra_dibuja_perimetro')}
          </Aviso>
        ) : null}
        {aproximado ? null : perimetro ? (
          <MapaSolViento
            perimetro={perimetro}
            capas={capas}
            etiqueta={t('infra_arb_mapa_aria')}
            onTocar={marcando ? (lon, lat) => { setAnimales({ lon: Number(lon.toFixed(6)), lat: Number(lat.toFixed(6)) }); setMarcando(false) } : undefined}
            textoMarcar={t('infra_cam_marcar_centro')}
          />
        ) : (
          <div className="ps-mapa" aria-hidden="true" />
        )}
        {fallo ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('infra_arb_motivo')}{plan ? ` ${t('infra_no_guardado')}` : ''}</Aviso> : null}

        {listo ? (
          <>
            <CifraInfra
              rotulo={conViento ? t('infra_arb_cifra') : t('infra_arb_cifra_sin_viento')}
              cifra={numero(conViento ? prot?.fuerte_pct : listo.arbolado_en_predio_pct)}
              unidad="%"
              lectura={conViento ? t('infra_arb_lectura', { pct: numero(prot?.con_cortinas_nuevas?.fuerte_pct) }) : t('infra_arb_lectura_sin_viento')}
            />
            <div className="ps-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              <LeyendaMapa items={[
                { forma: 'linea', color: 'var(--oliva)', texto: t('infra_arb_ley_cortina') },
                { forma: 'linea', color: 'var(--semaforo-amarillo)', texto: t('infra_arb_ley_hueco') },
                { forma: 'linea', color: 'var(--oliva)', punteada: true, texto: t('infra_arb_ley_nueva') },
                ...(sombra?.hilera_sugerida && !sombra.cubre ? [{ forma: 'linea' as const, color: 'var(--ilus-sol)', punteada: true, texto: t('infra_arb_ley_sombra') }] : []),
                ...(animales ? [{ forma: 'punto' as const, color: 'var(--ilus-techo)', texto: t('infra_arb_ley_animales') }] : []),
              ]} />
              <TablaDatos filas={[
                ...(listo.viento ? [[t('infra_arb_fila_viento'), t('infra_arb_viento', { sector: sectorViento(listo.viento.sector, idioma), pct: listo.viento.frecuencia_pct })]] as [string, string][] : []),
                [t('infra_arb_fila_arbolado'), `${numero(listo.arbolado_en_predio_pct, 1)} %`],
                [t('infra_arb_fila_cortinas'), numero(listo.cortinas?.length ?? 0)],
                ...(alturaObj ? [[t('infra_arb_fila_altura'), alturaObj.origen === 'sugerida' ? t('infra_arb_altura_sugerida', { m: numero(alturaObj.metros) }) : `${numero(alturaObj.metros)} m`]] as [string, string][] : []),
                ...(nuevas?.hileras.length ? [
                  [t('infra_arb_fila_hileras'), t(nuevas.hileras.length === 1 ? 'infra_arb_hileras_uno' : 'infra_arb_hileras', { n: nuevas.hileras.length, m: numero(nuevas.metros_totales) })],
                  [t('infra_arb_fila_separacion'), `${numero(nuevas.separacion_m)} m`],
                ] as [string, string][] : []),
                // Sin sombra útil no se muestran ceros: si indicó vacas, el aviso de abajo dice qué falta.
                ...(sombra?.disponible && (sombra.area_sombra_m2 ?? 0) > 0 ? [
                  [t('infra_arb_fila_sombra'), `${numero(sombra.area_sombra_m2)} m²`],
                  ...((sombra.vacas_cubiertas?.max ?? 0) > 0 ? [[t('infra_arb_fila_vacas'), t('infra_rango', { a: numero(sombra.vacas_cubiertas?.min), b: numero(sombra.vacas_cubiertas?.max) })]] : []),
                ] as [string, string][] : []),
                ...(sombra?.vacas && sombra.necesario_m2 ? [[t('infra_arb_fila_necesitan', { n: sombra.vacas }), `${t('infra_rango', { a: numero(sombra.necesario_m2.min), b: numero(sombra.necesario_m2.max) })} m²`]] as [string, string][] : []),
              ]} />
              {listo.alturas_sugeridas?.opciones.length ? (
                <Desplegable titulo={t('infra_arb_otras_alturas')}>
                  <TablaColumnas
                    columnas={[t('infra_arb_col_altura'), t('infra_arb_col_hileras'), t('infra_arb_col_metros'), t('infra_arb_col_abrigo')]}
                    filas={listo.alturas_sugeridas.opciones.map((o) => [
                      o.realista ? `${numero(o.altura_m)} m` : t('infra_arb_poco_realista', { m: numero(o.altura_m) }),
                      numero(o.hileras), `${numero(o.metros_totales)} m`, `${numero(o.abrigo_fuerte_pct)} %`,
                    ])}
                  />
                </Desplegable>
              ) : null}
            </div>
            {sombra?.vacas && sombra.cubre === false && sombra.hilera_sugerida ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('infra_arb_falta_sombra', { m: numero(sombra.hilera_sugerida.largo_m) })}</Aviso> : null}
            {listo.alturas_sugeridas && !listo.alturas_sugeridas.una_hilera_alcanza ? <Aviso tono="info" rol="ninguno" style={{ margin: 0 }}>{t('infra_arb_muy_profundo')}</Aviso> : null}
            <Aviso tono="info" rol="ninguno" style={{ margin: 0 }}>{t('infra_arb_especies')}</Aviso>
            {listo.confianza === 'baja' ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('infra_confianza_baja')}</Aviso> : null}
          </>
        ) : null}

        {leido && !plan && !aproximado ? <p className="ps-cuerpo" style={{ margin: 0 }}>{t('infra_sin_plan')}</p> : null}
        {leido && !plan && !aproximado ? <div className="ps-card">{formulario}</div> : null}

        {plan ? (
          <div className="ps-card">
            {listo ? (
              <>
                <Desplegable titulo={t('infra_verificar')} nivel={2}>
                  <ListaVerificar claves={listo.verificar_en_terreno ?? []} />
                </Desplegable>
                <Desplegable titulo={t('infra_como_se_calculo')}>
                  <span className="ps-nota">{t('infra_arb_supuestos')}</span>
                </Desplegable>
                <Desplegable titulo={t('infra_no_muestra')}>
                  <ul className="ps-nota" style={{ margin: 0, paddingLeft: 'var(--space-5)' }}>
                    {(listo.limites ?? []).map((k) => <li key={k}>{t(`infra_limite_${k}`) === `infra_limite_${k}` ? k.replace(/_/g, ' ') : t(`infra_limite_${k}`)}</li>)}
                  </ul>
                </Desplegable>
              </>
            ) : null}
            <Desplegable titulo={t('infra_tus_datos')} resumen={actualizado ? fechaCorta(actualizado) : undefined} abierto={!listo}>
              {formulario}
            </Desplegable>
          </div>
        ) : null}

        {fuentes.length ? <Link to="/fuentes" className="ps-atribucion" style={{ textDecoration: 'none' }}>{t('infra_fuentes', { fuentes: fuentes.join(' · ') })}</Link> : null}
      </div>
    </Screen>
  )
}
