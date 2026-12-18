import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Screen } from '../components/Screen'
import { Aviso } from '../components/Aviso'
import { Desplegable, TablaDatos } from '../components/TablaDatos'
import { SerieMensual } from '../components/grafico/SerieMensual'
import { CampoNumero, CifraInfra, EncabezadoInfra, ListaVerificar, Opciones } from '../components/Infra'
import { calcularPlanInfra, leerPlanInfra, mensajeDeError, type EntradaEnergia, type PlanEnergia } from '../lib/api'
import { fechaCorta, leerNumero, nombreMes, numero } from '../lib/formato'
import { usePredio } from '../state/PredioContext'
import { useI18n } from '../i18n'
import { tr } from '../i18n/dictionary'

const texto = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n).replace('.', ','))

// Energía: POST/GET /api/parcelas/{id}/infraestructura/energia.
export default function InfraEnergia() {
  const { t } = useI18n()
  const { idParcela } = usePredio()
  const [personas, setPersonas] = useState('')
  const [consumo, setConsumo] = useState('')
  const [bombeo, setBombeo] = useState('')
  const [conectada, setConectada] = useState(false)
  const [plan, setPlan] = useState<PlanEnergia | null>(null)
  const [declarado, setDeclarado] = useState(false)
  const [fallo, setFallo] = useState(false)   // el último cálculo no dio resultado: no se guardó
  const [actualizado, setActualizado] = useState<string | null>(null)
  const [leido, setLeido] = useState(false)
  const [calculando, setCalculando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    leerPlanInfra(idParcela, 'energia')
      .then((g) => {
        if (!vigente || !g) return
        setPersonas(String(g.entrada.personas))
        setConsumo(texto(g.entrada.consumo_casa_kwh_mes))
        setBombeo(texto(g.entrada.kwp_bombeo))
        setConectada(!!g.entrada.conectada)
        setDeclarado(g.entrada.consumo_casa_kwh_mes != null)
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

  const nPersonas = Math.round(leerNumero(personas) ?? 0)
  const listo = nPersonas >= 1 && nPersonas <= 50

  function calcular(e: FormEvent) {
    e.preventDefault()
    if (!idParcela || !listo) return
    const entrada: EntradaEnergia = {
      personas: nPersonas,
      consumo_casa_kwh_mes: leerNumero(consumo) || null,
      kwp_bombeo: leerNumero(bombeo),
      conectada,
    }
    setCalculando(true)
    setError(null)
    calcularPlanInfra(idParcela, 'energia', entrada)
      .then((r) => {
        setFallo(!r.disponible)
        if (!r.disponible) return
        setPlan(r)
        setDeclarado(entrada.consumo_casa_kwh_mes != null)
        setActualizado(new Date().toISOString())
      })
      .catch((err) => setError(mensajeDeError(err, tr('infra_error_calcular'))))
      .finally(() => setCalculando(false))
  }

  const fv = plan?.disponible ? plan.fotovoltaica : undefined
  const termica = plan?.termica?.disponible ? plan.termica : undefined
  const mesMax = fv ? fv.kwh_por_kwp_mes.indexOf(Math.max(...fv.kwh_por_kwp_mes)) : 0
  const mesMin = fv ? fv.kwh_por_kwp_mes.indexOf(Math.min(...fv.kwh_por_kwp_mes)) : 0

  const formulario = (
    <form onSubmit={calcular} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      <CampoNumero entero etiqueta={t('infra_energia_personas')} valor={personas} onCambio={setPersonas} />
      <CampoNumero etiqueta={t('infra_opcional', { campo: t('infra_energia_consumo') })} nota={t('infra_energia_consumo_nota')} valor={consumo} onCambio={setConsumo} />
      <CampoNumero etiqueta={t('infra_opcional', { campo: t('infra_energia_bombeo') })} nota={t('infra_energia_bombeo_nota')} valor={bombeo} onCambio={setBombeo} />
      <Opciones etiqueta={t('infra_energia_red')} valor={conectada} onCambio={setConectada} opciones={[{ valor: true, texto: t('si') }, { valor: false, texto: t('no') }]} />
      <button type="submit" className="ps-btn" disabled={!listo || calculando}>
        {calculando ? t('infra_calculando') : plan ? t('infra_recalcular') : t('infra_calcular')}
      </button>
    </form>
  )

  return (
    <Screen>
      <EncabezadoInfra titulo={t('infra_energia_titulo')} />

      <div className="ps-pad-16" style={{ marginTop: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        {error ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : null}
        {!leido ? <span className="ps-nota">{t('cargando')}</span> : null}
        {fallo ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('infra_energia_motivo')}{plan ? ` ${t('infra_no_guardado')}` : ''}</Aviso> : null}

        {fv ? (
          <>
            <CifraInfra
              rotulo={t('infra_energia_cifra')}
              cifra={numero(fv.kwp_total, 1)}
              unidad="kWp"
              lectura={fv.modo === 'aislada' ? t('infra_energia_lectura_aislada', { mes: nombreMes(fv.mes_exigente - 1) }) : t('infra_energia_lectura_conectada')}
            />
            <div className="ps-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              <TablaDatos filas={[
                [t('infra_energia_fila_casa'), `${numero(fv.casa.kwp, 2)} kWp`],
                ...(fv.bombeo.kwp ? [[t('infra_energia_fila_bomba'), `${numero(fv.bombeo.kwp, 2)} kWp`]] as [string, string][] : []),
                [t('infra_energia_fila_area'), `${numero(fv.area_paneles_m2, 1)} m²`],
                ...(fv.bateria_util_kwh !== null ? [[t('infra_energia_fila_bateria'), `${numero(fv.bateria_util_kwh, 1)} kWh`]] as [string, string][] : []),
                [t('infra_energia_fila_consumo'), t('infra_energia_kwh_mes', { n: numero(fv.casa.consumo_kwh_mes) })],
                [t('infra_energia_fila_rinde'), `${numero(fv.kwh_por_kwp_ano)} kWh`],
              ]} />
              <SerieMensual
                valores={fv.kwh_por_kwp_mes}
                tipo="barras"
                color="var(--semaforo-amarillo)"
                marcas={[{ mes: mesMin, color: 'var(--agua)' }, { mes: mesMax, color: 'var(--semaforo-rojo)' }]}
                ariaLabel={t('infra_energia_mes_aria')}
              />
            </div>
            {!declarado ? <Aviso tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{t('infra_energia_consumo_estimado')}</Aviso> : null}
            {termica ? (
              <div className="ps-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
                <h2 className="ps-h2">{t('infra_energia_termica')}</h2>
                <TablaDatos filas={[
                  [t('infra_energia_fila_colector'), `${numero(termica.area_colector_m2, 1)} m²`],
                  [t('infra_energia_fila_acumulador'), `${numero(termica.acumulador_l)} l`],
                  [t('infra_energia_fila_litros'), `${numero(termica.litros_dia)} l`],
                  [t('infra_energia_fila_ahorro'), `${numero(termica.ahorro_electrico_kwh_ano)} kWh`],
                ]} />
              </div>
            ) : null}
          </>
        ) : null}

        {leido && !plan ? <p className="ps-cuerpo" style={{ margin: '0 var(--space-2)' }}>{t('infra_sin_plan')}</p> : null}
        {leido && !plan ? <div className="ps-card">{formulario}</div> : null}

        {plan ? (
          <div className="ps-card">
            {fv ? (
              <>
                <Desplegable titulo={t('infra_verificar')} nivel={2}>
                  <ListaVerificar claves={plan.verificar_en_terreno ?? []} />
                </Desplegable>
                <Desplegable titulo={t('infra_como_se_calculo')}>
                  <span className="ps-nota">{t('infra_energia_supuestos')}</span>
                </Desplegable>
                <Desplegable titulo={t('infra_no_muestra')}>
                  <span className="ps-nota">{t('infra_energia_no_muestra')}</span>
                </Desplegable>
              </>
            ) : null}
            <Desplegable titulo={t('infra_tus_datos')} resumen={actualizado ? fechaCorta(actualizado) : undefined} abierto={!fv}>
              {formulario}
            </Desplegable>
          </div>
        ) : null}

        {plan?.fuente_radiacion ? (
          <Link to="/fuentes" className="ps-atribucion" style={{ textDecoration: 'none' }}>
            {t('infra_fuentes', { fuentes: plan.fuente_radiacion })}
          </Link>
        ) : null}
      </div>
    </Screen>
  )
}
