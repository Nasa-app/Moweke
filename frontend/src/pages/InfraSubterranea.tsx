import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Screen } from '../components/Screen'
import { Aviso } from '../components/Aviso'
import { Desplegable, TablaDatos } from '../components/TablaDatos'
import { MapaSolViento, type CapasMapaSol } from '../components/Mapa'
import { CifraInfra, EncabezadoInfra, LeyendaMapa, ListaVerificar } from '../components/Infra'
import {
  calcularAguaSubterranea, leerAguaSubterranea, mensajeDeError, verParcela,
  type NivelSomero, type PlanAguaSubterranea, type Poligono,
} from '../lib/api'
import { colorDeToken } from '../lib/escalas'
import { fechaCorta, numero } from '../lib/formato'
import { usePredio } from '../state/PredioContext'
import { useI18n } from '../i18n'
import { tr } from '../i18n/dictionary'

// Los mismos colores que el mapa de agua somera, del que sale este.
const COLOR_NIVEL: Record<NivelSomero, string> = { primero: '--mapa-somera-3', segundo: '--mapa-somera-2', poco: '--mapa-somera-1' }
const NIVELES: NivelSomero[] = ['primero', 'segundo', 'poco']

// Agua subterránea: POST/GET /api/parcelas/{id}/infraestructura/agua-subterranea. El cálculo no pide datos: cruza el mapa de
// agua somera con el térmico de Landsat y lo que publica la DGA. Tarda unos 30 s.
export default function InfraSubterranea() {
  const { t } = useI18n()
  const { idParcela } = usePredio()
  const [perimetro, setPerimetro] = useState<Poligono | null>(null)
  const [aproximado, setAproximado] = useState(false)
  const [plan, setPlan] = useState<PlanAguaSubterranea | null>(null)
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
    leerAguaSubterranea(idParcela)
      .then((g) => {
        if (!vigente || !g) return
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

  const capas = useMemo<CapasMapaSol>(() => {
    if (!listo?.mapa) return {}
    const agua = colorDeToken('--agua')
    return {
      poligonos: listo.mapa.features.map((f) => {
        const relleno = colorDeToken(COLOR_NIVEL[f.properties.nivel])
        const fria = !!f.properties.fria
        return {
          puntos: f.geometry.coordinates[0].map(([lon, lat]) => [lat, lon] as [number, number]),
          color: fria ? agua : relleno, relleno, peso: fria ? 3 : 1, opacidad: 0.6,
        }
      }),
    }
  }, [listo])

  if (!idParcela) return <Navigate to="/terreno/perimetro" replace />

  function calcular() {
    if (!idParcela) return
    setCalculando(true)
    setError(null)
    calcularAguaSubterranea(idParcela)
      .then((r) => {
        setFallo(!r.disponible)
        if (!r.disponible) return
        setPlan(r)
        if (!r.reutilizado) setActualizado(new Date().toISOString())
      })
      .catch((err) => setError(mensajeDeError(err, tr('infra_error_calcular'))))
      .finally(() => setCalculando(false))
  }

  const term = listo?.termico
  const pozos = listo?.pozos_dga
  const sector = listo?.sector_hidrogeologico
  const conteo = listo?.conteo
  const avisos = listo?.avisos ?? []
  const cercano = pozos?.pozos[0]
  const sectorTexto = sector?.sectores.length
    ? sector.sectores.map((s) => [s.acuifero ?? s.sector, s.estado].filter(Boolean).join(', ')).join(' · ')
    : null
  const verificar = [
    ...(sector?.restringido ? ['sub_sector_dga'] : []),
    'sub_pozo_vecino', 'sub_plantas_de_agua', 'sub_sondeo',
    ...(listo?.celdas_nadi ? ['sub_nadi'] : []),
  ]
  // Los nombres que entrega el servidor traen notas internas: se muestran las fuentes por su nombre.
  const fuentes = listo ? ['Copernicus GLO-30', 'ASF HAND', 'Sentinel-2', ...(term?.disponible ? ['Landsat 8/9 (USGS)'] : []), 'DGA'] : []

  const boton = (
    <button type="button" className="ps-btn" disabled={calculando || aproximado} onClick={calcular}>
      {calculando ? t('infra_sub_calculando') : plan ? t('infra_recalcular') : t('infra_calcular')}
    </button>
  )

  return (
    <Screen>
      <EncabezadoInfra titulo={t('infra_sub_titulo')} />

      <div className="ps-pad-16" style={{ marginTop: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        {error ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : null}
        {aproximado ? (
          <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }} accion={<Link to="/terreno/perimetro" style={{ color: 'var(--verde)', fontWeight: 'var(--fw-titulo)' }}>{t('infra_ir_perimetro')}</Link>}>
            {t('infra_dibuja_perimetro')}
          </Aviso>
        ) : null}
        {!leido ? <span className="ps-nota">{t('cargando')}</span> : null}
        {fallo ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('infra_sub_motivo')}{plan ? ` ${t('infra_no_guardado')}` : ''}</Aviso> : null}

        {listo && conteo ? (
          <>
            {perimetro && listo.mapa ? <MapaSolViento perimetro={perimetro} capas={capas} etiqueta={t('infra_sub_mapa_aria')} /> : null}
            <CifraInfra
              agua
              rotulo={t('infra_sub_cifra')}
              cifra={numero(conteo.primero)}
              unidad={t(conteo.primero === 1 ? 'infra_sub_celda' : 'infra_sub_celdas')}
              lectura={term?.disponible
                ? t('infra_sub_lectura', { n: numero(term.coinciden_con_primero) })
                : t('infra_sub_lectura_sin_termico')}
            />
            <div className="ps-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              {listo.mapa ? (
                <LeyendaMapa items={[
                  ...NIVELES.map((n) => ({ forma: 'area' as const, color: `var(${COLOR_NIVEL[n]})`, texto: t(`somera_nivel_${n}`) })),
                  ...(term?.disponible ? [{ forma: 'linea' as const, color: 'var(--agua)', texto: t('infra_sub_ley_fresca') }] : []),
                ]} />
              ) : null}
              <TablaDatos filas={[
                [t('infra_sub_fila_predio'), t(`somera_nivel_${listo.nivel_predio ?? 'poco'}`)],
                [t('infra_sub_fila_segundo'), numero(conteo.segundo)],
                ...(term?.disponible ? [
                  [t('infra_sub_fila_frescas'), numero(term.celdas_frias)],
                  [t('infra_sub_fila_rango'), `${numero(term.rango_c, 1)} °C`],
                ] as [string, string][] : []),
                [t('infra_sub_fila_pozo'), !pozos?.disponible
                  ? t('infra_sub_dga_no_responde')
                  : cercano ? t('infra_sub_pozo', { km: numero(cercano.distancia_km, 1), nombre: cercano.nombre }) : t('infra_sub_sin_pozos', { km: numero(pozos.radio_km) })],
                [t('infra_sub_fila_sector'), !sector?.disponible ? t('infra_sub_dga_no_responde') : sectorTexto ?? t('infra_sub_sin_sector')],
              ]} />
            </div>
            {sector?.restringido ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('infra_sub_restringido')}</Aviso> : null}
            {term?.disponible && term.frias_en_poco_probable ? <Aviso tono="info" rol="ninguno" style={{ margin: 0 }}>{t(term.frias_en_poco_probable === 1 ? 'infra_sub_frescas_en_poco_uno' : 'infra_sub_frescas_en_poco', { n: numero(term.frias_en_poco_probable) })}</Aviso> : null}
            {avisos.includes('nadi') ? <Aviso tono="info" rol="ninguno" style={{ margin: 0 }}>{t(listo.celdas_nadi === 1 ? 'infra_sub_nadi_uno' : 'infra_sub_nadi', { n: numero(listo.celdas_nadi) })}</Aviso> : null}
            {avisos.includes('sin_termico') ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t(`infra_sub_termico_${term?.motivo === 'sin_contraste' ? 'sin_contraste' : 'sin_escena'}`)}</Aviso> : null}
            {avisos.includes('termico_no_responde') || avisos.includes('dga_no_responde') ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('infra_sub_fuente_caida')}</Aviso> : null}
            {listo.reutilizado ? <span className="ps-nota">{t('infra_sub_reutilizado')}</span> : null}
          </>
        ) : null}

        {leido && !plan && !aproximado ? <p className="ps-cuerpo" style={{ margin: '0 var(--space-2)' }}>{t('infra_sub_sin_plan')}</p> : null}
        {leido && !plan && !aproximado ? boton : null}

        {plan ? (
          <div className="ps-card">
            {listo ? (
              <>
                <Desplegable titulo={t('infra_verificar')} nivel={2}>
                  <ListaVerificar claves={verificar} />
                </Desplegable>
                <Desplegable titulo={t('infra_como_se_calculo')} resumen={actualizado ? fechaCorta(actualizado) : undefined}>
                  <span className="ps-nota">{t('infra_sub_supuestos')}</span>
                </Desplegable>
                <Desplegable titulo={t('infra_no_muestra')}>
                  <span className="ps-nota">{t('infra_sub_no_muestra')}</span>
                </Desplegable>
              </>
            ) : null}
            <div style={{ paddingTop: 'var(--space-3)' }}>{boton}</div>
          </div>
        ) : null}

        {fuentes.length ? (
          <Link to="/fuentes" className="ps-atribucion" style={{ textDecoration: 'none' }}>{t('infra_fuentes', { fuentes: fuentes.join(' · ') })}</Link>
        ) : null}
      </div>
    </Screen>
  )
}
