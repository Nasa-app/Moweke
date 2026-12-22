import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Screen } from '../components/Screen'
import { Aviso } from '../components/Aviso'
import { Desplegable, TablaDatos } from '../components/TablaDatos'
import { CampoNumero, CifraInfra, EncabezadoInfra, ListaVerificar, Opciones } from '../components/Infra'
import {
  calcularPlanInfra, leerPlanInfra, listarCultivos, mensajeDeError,
  type Cultivo, type EntradaHidrica, type PlanHidrico, type TipoAnimal,
} from '../lib/api'
import { fechaCorta, leerNumero, nombreEspecie, numero } from '../lib/formato'
import { nombresOpcionesRiego } from '../lib/infra'
import { usePredio } from '../state/PredioContext'
import { useI18n } from '../i18n'
import { tr } from '../i18n/dictionary'

const TIPOS: TipoAnimal[] = ['vaca', 'vaquilla_novillo', 'ternero', 'oveja']
const SIN_CABEZAS: Record<TipoAnimal, string> = { vaca: '', vaquilla_novillo: '', ternero: '', oveja: '' }
const texto = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n).replace('.', ','))

// Estanque y riego: POST/GET /api/parcelas/{id}/infraestructura/hidrica.
export default function InfraAgua() {
  const { t } = useI18n()
  const { idParcela, idCultivoActivo } = usePredio()
  const [cultivos, setCultivos] = useState<Cultivo[] | null>(null)
  const [errorCultivos, setErrorCultivos] = useState(false)
  const [fallo, setFallo] = useState<PlanHidrico | null>(null)   // último cálculo sin resultado: no se guardó
  const [modo, setModo] = useState<'cultivo' | 'ganado'>('cultivo')
  const [idCultivo, setIdCultivo] = useState<number | null>(idCultivoActivo)
  const [cabezas, setCabezas] = useState(SIN_CABEZAS)
  const [superficie, setSuperficie] = useState('')
  const [aporte, setAporte] = useState('')
  const [canal, setCanal] = useState('')
  const [plan, setPlan] = useState<PlanHidrico | null>(null)
  const [actualizado, setActualizado] = useState<string | null>(null)
  const [opcion, setOpcion] = useState(0)
  const [leido, setLeido] = useState(false)
  const [calculando, setCalculando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    listarCultivos(idParcela)
      .then(({ cultivos: lista }) => vigente && setCultivos(lista))
      .catch(() => vigente && setErrorCultivos(true))
    leerPlanInfra(idParcela, 'hidrica')
      .then((g) => {
        if (!vigente || !g) return
        const e = g.entrada
        if (e.cabezas) {
          setModo('ganado')
          setCabezas({ ...SIN_CABEZAS, ...Object.fromEntries(Object.entries(e.cabezas).map(([k, v]) => [k, v ? String(v) : ''])) })
        } else if (e.id_cultivo) setIdCultivo(e.id_cultivo)
        setSuperficie(texto(e.superficie_m2))
        setAporte(e.aporte_l_s ? texto(e.aporte_l_s) : '')
        setCanal(texto(e.canal_l_s))
        setPlan(g.resultado)
        setActualizado(g.actualizado)
      })
      .catch((err) => vigente && setError(mensajeDeError(err, tr('infra_error_leer'))))
      .finally(() => vigente && setLeido(true))
    return () => {
      vigente = false
    }
  }, [idParcela])

  if (!idParcela) return <Navigate to="/terreno/perimetro" replace />

  // El cultivo elegido (o el del plan guardado) puede ya no existir: se toma el primero de la lista.
  const cultivoValido = cultivos?.some((c) => c.id === idCultivo) ? idCultivo : cultivos?.[0]?.id ?? null
  const cabezasNum = Object.fromEntries(TIPOS.map((k) => [k, Math.max(0, Math.round(leerNumero(cabezas[k]) ?? 0))])) as Record<TipoAnimal, number>
  const listo = modo === 'cultivo' ? cultivoValido !== null : TIPOS.some((k) => cabezasNum[k] > 0)

  function calcular(e: FormEvent) {
    e.preventDefault()
    if (!idParcela || !listo) return
    const entrada: EntradaHidrica = {
      ...(modo === 'cultivo' ? { id_cultivo: cultivoValido } : { cabezas: cabezasNum }),
      superficie_m2: leerNumero(superficie) || null,
      aporte_l_s: leerNumero(aporte) ?? 0,
      canal_l_s: leerNumero(canal) || null,
    }
    setCalculando(true)
    setError(null)
    calcularPlanInfra(idParcela, 'hidrica', entrada)
      .then((r) => {
        if (!r.disponible) return setFallo(r)
        setFallo(null)
        setPlan(r)
        setOpcion(0)
        setActualizado(new Date().toISOString())
      })
      .catch((err) => setError(mensajeDeError(err, tr('infra_error_calcular'))))
      .finally(() => setCalculando(false))
  }

  const combos = plan?.disponible ? plan.combinaciones ?? [] : []
  const combo = combos[Math.min(opcion, combos.length - 1)]
  const est = combo?.estanque
  const ganado = plan?.tipo === 'ganado'
  const fuente = combo ? t(`infra_fuente_${combo.fuente_presion}`) : ''
  const descartados = plan?.metodos_descartados ?? plan?.descartados ?? []
  const clima = plan?.terreno?.clima_extremo

  const formulario = (
    <form onSubmit={calcular} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      <Opciones etiqueta={t('infra_agua_para')} valor={modo} onCambio={setModo} opciones={[{ valor: 'cultivo', texto: t('infra_agua_cultivo') }, { valor: 'ganado', texto: t('infra_agua_ganado') }]} />
      {modo === 'cultivo' ? (
        errorCultivos ? (
          <Aviso tono="error" style={{ margin: 0 }}>{t('infra_agua_error_cultivos')}</Aviso>
        ) : cultivos && cultivos.length === 0 ? (
          <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }} accion={<Link to="/especies" style={{ color: 'var(--verde)', fontWeight: 'var(--fw-titulo)' }}>{t('infra_agua_agregar_cultivo')}</Link>}>
            {t('infra_agua_sin_cultivos')}
          </Aviso>
        ) : (
          <label className="ps-etiqueta">
            {t('infra_agua_elige_cultivo')}
            <select className="ps-campo" value={cultivoValido ?? ''} onChange={(e) => setIdCultivo(Number(e.target.value) || null)}>
              {(cultivos ?? []).map((c) => (
                <option key={c.id} value={c.id}>{nombreEspecie(c.especie)} · {fechaCorta(c.fecha_siembra)}</option>
              ))}
            </select>
          </label>
        )
      ) : (
        <fieldset style={{ border: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
          <legend style={{ fontSize: 'var(--fs-md)', fontWeight: 'var(--fw-fuerte)', padding: 0, marginBottom: 'var(--space-1)' }}>{t('infra_agua_cabezas')}</legend>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
            {TIPOS.map((k) => (
              <CampoNumero key={k} entero etiqueta={t(`pastoreo_${k}`)} valor={cabezas[k]} onCambio={(v) => setCabezas((c) => ({ ...c, [k]: v }))} />
            ))}
          </div>
        </fieldset>
      )}
      <CampoNumero etiqueta={t('infra_opcional', { campo: t('infra_agua_superficie') })} nota={t('infra_agua_superficie_nota')} valor={superficie} onCambio={setSuperficie} />
      <CampoNumero etiqueta={t('infra_opcional', { campo: t('infra_agua_aporte') })} valor={aporte} onCambio={setAporte} />
      {modo === 'cultivo' ? <CampoNumero etiqueta={t('infra_opcional', { campo: t('infra_agua_canal') })} valor={canal} onCambio={setCanal} /> : null}
      <button type="submit" className="ps-btn" disabled={!listo || calculando}>
        {calculando ? t('infra_calculando') : plan ? t('infra_recalcular') : t('infra_calcular')}
      </button>
    </form>
  )

  return (
    <Screen>
      <EncabezadoInfra titulo={t('infra_agua_titulo')} />

      <div className="ps-pad-16" style={{ marginTop: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        {error ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : null}
        {!leido ? <span className="ps-nota">{t('cargando')}</span> : null}

        {fallo ? (
          <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>
            {fallo.motivo && t(`infra_agua_motivo_${fallo.motivo}`) !== `infra_agua_motivo_${fallo.motivo}` ? t(`infra_agua_motivo_${fallo.motivo}`) : t('infra_agua_motivo', { motivo: fallo.motivo ?? '' })}
            {plan ? ` ${t('infra_no_guardado')}` : ''}
          </Aviso>
        ) : null}

        {combo && est ? (
          <>
            <CifraInfra
              agua
              rotulo={t('infra_agua_cifra')}
              cifra={numero(est.volumen_util_m3)}
              unidad="m³"
              lectura={ganado
                ? t('infra_agua_lectura_ganado', { fuente, pct: numero(combo.cobertura_ano_seco_pct), dias: plan?.demanda?.estiaje_dias ?? 120 })
                : t('infra_agua_lectura_cultivo', { metodo: t(`infra_metodo_${combo.metodo_riego}`), fuente, pct: numero(combo.cobertura_ano_seco_pct) })}
            />
            {combos.length > 1 ? (
              <Opciones etiqueta={t('infra_agua_opciones_aria')} valor={opcion} onCambio={setOpcion} opciones={nombresOpcionesRiego(combos, t).map((texto, valor) => ({ valor, texto }))} />
            ) : null}
            <div className="ps-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              <TablaDatos filas={[
                [t('infra_agua_fila_espejo'), `${numero(est.espejo_lado_m, 1)} × ${numero(est.espejo_lado_m, 1)} m`],
                [t('infra_agua_fila_profundidad'), `${numero(est.profundidad_util_m, 1)} m`],
                [t('infra_agua_fila_talud'), est.talud],
                ...(combo.demanda_m3 ? [
                  [t('infra_agua_fila_demanda_normal'), `${numero(combo.demanda_m3.normal)} m³`],
                  [t('infra_agua_fila_demanda_seca'), `${numero(combo.demanda_m3.seco)} m³`],
                ] as [string, string][] : []),
                ...(combo.bombeo?.disponible ? [
                  [t('infra_agua_fila_bombeo'), `${numero(combo.bombeo.kwp, 2)} kWp`],
                  [t('infra_agua_fila_altura'), `${numero(combo.bombeo.altura_dinamica_m, 1)} m`],
                ] as [string, string][] : []),
                ...(combo.cota_estanque_m !== undefined ? [
                  [t('infra_agua_fila_cota'), `${numero(combo.cota_estanque_m)} m`],
                  [t('infra_agua_fila_carga'), `${numero(combo.carga_disponible_m, 1)} m`],
                ] as [string, string][] : []),
                ...(ganado && plan?.bebederos ? [
                  [t('infra_agua_fila_ua'), numero(plan.ua, 1)],
                  [t('infra_agua_fila_bebida'), `${numero(plan.bebederos.litros_dia)} l`],
                  [t('infra_agua_fila_bebederos'), numero(plan.bebederos.n_minimo)],
                ] as [string, string][] : []),
              ]} />
              {clima?.disponible && (clima.proteger_helada || clima.proteger_calor) ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
                  {clima.proteger_helada && clima.dias_helada ? <span className="ps-nota">{t('infra_agua_helada', { n: clima.dias_helada.mediana })}</span> : null}
                  {clima.proteger_calor && clima.dias_calor ? <span className="ps-nota">{t('infra_agua_calor', { n: clima.dias_calor.mediana })}</span> : null}
                </div>
              ) : null}
            </div>
            {!est.cabe ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('infra_agua_no_cabe', { m3: numero(est.falta_m3) })}</Aviso> : null}
            {plan?.terreno?.anegable?.evitar_estanque_y_bodega ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('infra_agua_anegable')}</Aviso> : null}
            {combo.confianza === 'baja' ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('infra_confianza_baja')}</Aviso> : null}
          </>
        ) : null}

        {leido && !plan ? <p className="ps-cuerpo" style={{ margin: '0 var(--space-2)' }}>{t('infra_sin_plan')}</p> : null}
        {leido && !plan ? <div className="ps-card">{formulario}</div> : null}

        {plan ? (
          <div className="ps-card">
            {combo ? (
              <>
                <Desplegable titulo={t('infra_verificar')} nivel={2}>
                  <ListaVerificar claves={[...combo.verificar_en_terreno, ...combo.confianza_limitada_por]} />
                </Desplegable>
                {descartados.length ? (
                  <Desplegable titulo={t('infra_agua_descartados')}>
                    <TablaDatos filas={descartados.map((d) => [t(`infra_metodo_${d.metodo}`), t(`infra_descarte_${d.motivo}`)])} />
                  </Desplegable>
                ) : null}
                <Desplegable titulo={t('infra_como_se_calculo')}>
                  <span className="ps-nota">{t('infra_agua_supuestos')}</span>
                </Desplegable>
                <Desplegable titulo={t('infra_no_muestra')}>
                  <span className="ps-nota">{t('infra_agua_no_muestra')}</span>
                </Desplegable>
              </>
            ) : null}
            <Desplegable titulo={t('infra_tus_datos')} resumen={actualizado ? fechaCorta(actualizado) : undefined} abierto={!combo}>
              {formulario}
            </Desplegable>
          </div>
        ) : null}

        {plan?.fuentes ? (
          <Link to="/fuentes" className="ps-atribucion" style={{ textDecoration: 'none' }}>
            {t('infra_fuentes', { fuentes: Object.values(plan.fuentes).filter(Boolean).join(' · ') })}
          </Link>
        ) : null}
      </div>
    </Screen>
  )
}
