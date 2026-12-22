import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Screen } from '../components/Screen'
import { Aviso } from '../components/Aviso'
import { Chip, type TonoChip } from '../components/Chip'
import { Desplegable, TablaDatos } from '../components/TablaDatos'
import { EncabezadoInfra, ListaVerificar, Opciones } from '../components/Infra'
import { calcularPlanInfra, leerPlanInfra, mensajeDeError, type CombinacionHidrica, type PlanMateriales, type TramiteDga } from '../lib/api'
import { fechaCorta, numero } from '../lib/formato'
import { nombresOpcionesRiego } from '../lib/infra'
import { usePredio } from '../state/PredioContext'
import { useI18n } from '../i18n'
import { tr } from '../i18n/dictionary'

const TONO_TRAMITE: Record<TramiteDga, TonoChip> = { aprobacion_dga: 'riesgo', declaracion_jurada_dga: 'precaucion', sin_tramite_art_294: 'favorable' }
const SECCION = { display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' } as const

// Materiales y permisos: POST/GET /api/parcelas/{id}/infraestructura/materiales. Sale del plan del estanque.
export default function InfraMateriales() {
  const { t } = useI18n()
  const { idParcela } = usePredio()
  const [opciones, setOpciones] = useState<CombinacionHidrica[] | null>(null)   // opciones del plan del estanque; [] = no hay plan
  const [combinacion, setCombinacion] = useState(0)
  const [enCauce, setEnCauce] = useState<boolean | null>(null)
  const [plan, setPlan] = useState<PlanMateriales | null>(null)
  const [actualizado, setActualizado] = useState<string | null>(null)
  const [fallo, setFallo] = useState(false)   // el último cálculo no dio resultado: no se guardó
  const [leido, setLeido] = useState(false)
  const [calculando, setCalculando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    // Cada lectura por su lado: si falla una, lo que trae la otra se muestra igual.
    Promise.allSettled([leerPlanInfra(idParcela, 'hidrica'), leerPlanInfra(idParcela, 'materiales')])
      .then(([rHidrico, rGuardado]) => {
        if (!vigente) return
        if (rHidrico.status === 'rejected' || rGuardado.status === 'rejected') {
          setError(mensajeDeError(rHidrico.status === 'rejected' ? rHidrico.reason : (rGuardado as PromiseRejectedResult).reason, tr('infra_error_leer')))
        }
        const hidrico = rHidrico.status === 'fulfilled' ? rHidrico.value : undefined
        const guardado = rGuardado.status === 'fulfilled' ? rGuardado.value : null
        const combos = hidrico === undefined ? null : hidrico?.resultado.disponible ? hidrico.resultado.combinaciones ?? [] : []
        const n = combos?.length ?? null
        setOpciones(combos)
        if (guardado) {
          // El estanque se pudo recalcular con menos opciones que las de este plan.
          setCombinacion(Math.min(guardado.entrada.combinacion ?? 0, Math.max(0, (n ?? 1) - 1)))
          setEnCauce(guardado.entrada.en_cauce ?? null)
          setPlan(guardado.resultado)
          setActualizado(guardado.actualizado)
        }
      })
      .finally(() => vigente && setLeido(true))
    return () => {
      vigente = false
    }
  }, [idParcela])

  if (!idParcela) return <Navigate to="/terreno/perimetro" replace />

  function calcular(e: FormEvent) {
    e.preventDefault()
    if (!idParcela) return
    setCalculando(true)
    setError(null)
    calcularPlanInfra(idParcela, 'materiales', { combinacion, en_cauce: enCauce })
      .then((r) => {
        if (r.motivo === 'combinacion_inexistente') setCombinacion(0)
        setFallo(!r.disponible)
        if (!r.disponible) return
        setPlan(r)
        setActualizado(new Date().toISOString())
      })
      .catch((err) => setError(mensajeDeError(err, tr('infra_error_calcular'))))
      .finally(() => setCalculando(false))
  }

  const sinHidrico = opciones?.length === 0
  const listo = plan
  const norma = listo?.normativa
  const est = listo?.estanque
  const tub = listo?.tuberia
  const pan = listo?.paneles
  const confianzaBaja = [est?.confianza, tub?.confianza, pan?.confianza].includes('baja')
  const verificar = [...(norma?.verificar_en_terreno ?? []), ...(est?.verificar_en_terreno ?? []), ...(tub?.verificar_en_terreno ?? []), ...(pan?.verificar_en_terreno ?? [])]

  const sello = est?.sello.material
    ? t(`infra_mat_sello_${est.sello.material}`, { e: est.sello.espesor_m ? numero(est.sello.espesor_m * 100) : numero(est.sello.espesor_mm, 1) })
    : t('infra_mat_sello_sin_dato')

  const formulario = (
    <form onSubmit={calcular} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      {opciones && opciones.length > 1 ? (
        <Opciones etiqueta={t('infra_mat_cual')} valor={combinacion} onCambio={setCombinacion} opciones={nombresOpcionesRiego(opciones, t).map((texto, valor) => ({ valor, texto }))} />
      ) : null}
      <Opciones etiqueta={t('infra_mat_cauce')} valor={enCauce} onCambio={setEnCauce} opciones={[{ valor: true, texto: t('si') }, { valor: false, texto: t('no') }, { valor: null, texto: t('infra_mat_no_se') }]} />
      <button type="submit" className="ps-btn" disabled={calculando || sinHidrico}>
        {calculando ? t('infra_calculando') : plan ? t('infra_recalcular') : t('infra_calcular')}
      </button>
    </form>
  )

  return (
    <Screen>
      <EncabezadoInfra titulo={t('infra_mat_titulo')} />

      <div className="ps-pad-16" style={{ marginTop: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        {error ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : null}
        {!leido ? <span className="ps-nota">{t('cargando')}</span> : null}
        {leido && sinHidrico ? (
          <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }} accion={<Link to="/terreno/infra/agua" style={{ color: 'var(--verde)', fontWeight: 'var(--fw-titulo)' }}>{t('infra_mat_ir_estanque')}</Link>}>
            {t('infra_mat_sin_hidrico')}
          </Aviso>
        ) : null}

        {norma ? (
          <div className="ps-card" style={{ ...SECCION, padding: 'var(--space-5)' }}>
            <span style={{ fontSize: 'var(--fs-md)', fontWeight: 'var(--fw-fuerte)' }}>{t('infra_mat_tramite')}</span>
            <span><Chip tono={TONO_TRAMITE[norma.tramite]}>{t(`infra_mat_tramite_${norma.tramite}`)}</Chip></span>
            <span className="ps-cuerpo">{t(`infra_mat_tramite_det_${norma.tramite}`)}</span>
            <TablaDatos filas={[
              [t('infra_mat_fila_volumen'), `${numero(norma.capacidad_m3)} m³`],
              [t('infra_mat_fila_muro'), `${numero(norma.muro_m, 1)} m`],
              [t('infra_mat_fila_cauce'), norma.en_cauce === null ? t('infra_mat_cauce_nose') : t(norma.en_cauce ? 'infra_mat_cauce_si' : 'infra_mat_cauce_no')],
            ]} />
            <span className="ps-atribucion">{t('infra_mat_ley', { norma: norma.cita.norma, fuente: norma.cita.fuente, fecha: fechaCorta(norma.cita.leida) })}</span>
          </div>
        ) : null}

        {est ? (
          <div className="ps-card" style={SECCION}>
            <h2 className="ps-h2">{t('infra_mat_estanque')}</h2>
            <TablaDatos filas={[
              [t('infra_mat_fila_obra'), t(est.obra.tipo ? `infra_mat_obra_${est.obra.tipo}` : 'infra_mat_obra_sin_dato')],
              [t('infra_mat_fila_sello'), sello],
            ]} />
            {est.obra.alternativa ? <span className="ps-nota">{t('infra_mat_alternativa')}</span> : null}
          </div>
        ) : null}

        {tub ? (
          <div className="ps-card" style={SECCION}>
            <h2 className="ps-h2">{t('infra_mat_tuberia')}</h2>
            {tub.clase_pn ? (
              <TablaDatos filas={[
                [t('infra_mat_fila_clase'), `PN ${tub.clase_pn}`],
                [t('infra_mat_fila_material'), t(`infra_mat_material_${tub.material}`)],
                [t('infra_mat_fila_presion'), `${numero(tub.presion_trabajo_bar, 1)} bar`],
              ]} />
            ) : (
              <span className="ps-cuerpo">{t(tub.motivo === 'sobre_la_serie_comercial' ? 'infra_mat_tuberia_sobre_serie' : 'infra_mat_tuberia_sin_dato')}</span>
            )}
          </div>
        ) : null}

        {pan ? (
          <div className="ps-card" style={SECCION}>
            <h2 className="ps-h2">{t('infra_mat_paneles')}</h2>
            {pan.disponible ? (
              <TablaDatos filas={[
                [t('infra_mat_fila_montaje'), t(`infra_mat_montaje_${pan.montaje}`)],
                [t('infra_mat_fila_inclinacion'), t('infra_mat_inclinacion', { g: pan.inclinacion_grados ?? 0, o: t(`infra_mat_orientacion_${pan.orientacion}`) })],
                [t('infra_mat_fila_fundacion'), t(`infra_mat_fundacion_${pan.fundacion}`)],
                [t('infra_energia_fila_area'), `${numero(pan.area_m2, 1)} m²`],
              ]} />
            ) : (
              <span className="ps-cuerpo">
                {t('infra_mat_paneles_sin_plan')}{' '}
                <Link to="/terreno/infra/energia" style={{ color: 'var(--verde)', fontWeight: 'var(--fw-titulo)' }}>{t('infra_ir_energia')}</Link>
              </span>
            )}
          </div>
        ) : null}

        {listo?.advertencias?.includes('parte_del_predio_anegable_evitar_el_estanque') ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('infra_mat_anegable')}</Aviso> : null}
        {listo && confianzaBaja ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('infra_confianza_baja')}</Aviso> : null}
        {fallo ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('infra_error_calcular')}{plan ? ` ${t('infra_no_guardado')}` : ''}</Aviso> : null}

        {leido && !sinHidrico && !plan ? <p className="ps-cuerpo" style={{ margin: '0 var(--space-2)' }}>{t('infra_sin_plan')}</p> : null}
        {leido && !sinHidrico && !plan ? <div className="ps-card">{formulario}</div> : null}

        {plan && !sinHidrico ? (
          <div className="ps-card">
            {listo ? (
              <>
                <Desplegable titulo={t('infra_verificar')} nivel={2}>
                  <ListaVerificar claves={verificar} />
                </Desplegable>
                <Desplegable titulo={t('infra_como_se_calculo')}>
                  <span className="ps-nota">{t('infra_mat_supuestos')}</span>
                </Desplegable>
                <Desplegable titulo={t('infra_no_muestra')}>
                  <span className="ps-nota">{t('infra_mat_no_muestra')}</span>
                </Desplegable>
              </>
            ) : null}
            <Desplegable titulo={t('infra_tus_datos')} resumen={actualizado ? fechaCorta(actualizado) : undefined} abierto={!listo}>
              {formulario}
            </Desplegable>
          </div>
        ) : null}
      </div>
    </Screen>
  )
}
