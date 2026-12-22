import { useState } from 'react'
import { mensajeDeError, planPastoreo, type AvisoPastoreo, type PlanPastoreo, type Rebano, type TipoAnimal } from '../lib/api'
import { numero } from '../lib/formato'
import { guardar, leer } from '../state/storage'
import { useI18n } from '../i18n'
import { Aviso } from './Aviso'

const TIPOS: TipoAnimal[] = ['vaca', 'vaquilla_novillo', 'ternero', 'oveja']
const CAMPO = { minHeight: 48, padding: '0 12px', borderRadius: 14, border: '2px solid var(--borde-control)', background: 'var(--blanco)', color: 'var(--carbon)', font: "var(--fw-fuerte) var(--fs-lg) var(--font-texto)", width: '100%' } as const
const ETIQUETA = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' } as const
const VACIO: Rebano = { vaca: 0, vaquilla_novillo: 0, ternero: 0, oveja: 0 }

function textoAviso(a: AvisoPastoreo, t: (c: string, v?: Record<string, string | number>) => string): string {
  const v: Record<string, string | number> =
    a.tipo === 'ocupacion_fuera_de_rango' ? { a: a.rango?.[0] ?? 0, b: a.rango?.[1] ?? 0 }
      : a.tipo === 'potrero_bajo_minimo' ? { ha: numero(a.minimo_ha, 1), d: a.ocupacion_ajustada_dias ?? 0 }
        : a.tipo === 'superficie_insuficiente' ? { ha: numero(a.necesaria_ha, 1), ua: numero(a.ua_sostenibles, 1) }
          : a.tipo === 'dividir_rebano' ? { ua: a.ua_max ?? 0, ha: a.ha_max ?? 0 } : {}
  return t(`pastoreo_aviso_${a.tipo}`, v)
}

// Rotación de potreros para un solo rebaño: cabezas por tipo -> cuántos potreros, de qué tamaño y cuántos días.
export function TarjetaPastoreo({ idParcela }: { idParcela: number }) {
  const { t } = useI18n()
  const clave = `rebano_${idParcela}`
  const [rebano, setRebano] = useState<Rebano>(() => leer(clave, VACIO))
  const [plan, setPlan] = useState<PlanPastoreo | null>(null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const hayAnimales = TIPOS.some((k) => (rebano[k] ?? 0) > 0)

  async function calcular() {
    setCargando(true)
    setError(null)
    guardar(clave, rebano)
    try {
      setPlan(await planPastoreo(idParcela, rebano))
    } catch (err) {
      setError(mensajeDeError(err, t('pastoreo_error')))
    } finally {
      setCargando(false)
    }
  }

  const cambiar = (k: keyof Rebano, valor: string) =>
    setRebano((r) => ({ ...r, [k]: valor === '' ? (k === 'superficie_ha' ? undefined : 0) : Number(valor) }))

  return (
    <section className="ps-card" aria-labelledby="pastoreo-titulo" style={{ margin: 'var(--sep-seccion) var(--space-4) 0', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      <h2 id="pastoreo-titulo" style={{ margin: 0, fontSize: 'var(--fs-lg)' }}>{t('pastoreo_titulo')}</h2>
      <p className="ps-detalle" style={{ margin: 0 }}>{t('pastoreo_sub')}</p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
        {TIPOS.map((k) => (
          <label key={k} style={ETIQUETA}>
            {t(`pastoreo_${k}`)}
            <input type="number" inputMode="numeric" min={0} max={5000} step={1} value={rebano[k] || ''} onChange={(ev) => cambiar(k, ev.target.value)} style={CAMPO} />
          </label>
        ))}
      </div>
      <label style={ETIQUETA}>
        {t('pastoreo_superficie')}
        <input type="number" inputMode="decimal" min={0.1} step="any" value={rebano.superficie_ha ?? ''} onChange={(ev) => cambiar('superficie_ha', ev.target.value)} style={CAMPO} />
      </label>
      <button type="button" className="ps-btn-secundario" disabled={!hayAnimales || cargando} onClick={calcular}>
        {cargando ? t('pastoreo_calculando') : t('pastoreo_calcular')}
      </button>
      {error ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : null}

      {plan ? (
        <div role="status" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', borderTop: '1px solid var(--linea)', paddingTop: 10 }}>
          {plan.area_potrero_ha ? (
            <span style={{ fontSize: 'var(--fs-lg)', fontWeight: 'var(--fw-titulo)' }}>{t('pastoreo_resumen', { n: plan.n_potreros, ha: numero(plan.area_potrero_ha.max, 1) })}</span>
          ) : null}
          <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' }}>{t('pastoreo_dias', { ocup: plan.ocupacion_elegida_dias, descanso: plan.descanso_dias })}</span>
          <span className="ps-detalle">{t('pastoreo_ua', { ua: numero(plan.ua.ua, 1), segmento: t(`pastoreo_segmento_${plan.segmento}`) })}</span>
          <span className="ps-detalle">
            {t('pastoreo_pasto', { kg: numero(plan.pasto_kg_ms_ha), residuo: numero(plan.residuo_kg_ms_ha), fuente: t(plan.pasto_medido ? 'pastoreo_pasto_satelite' : 'pastoreo_pasto_referencia') })}
          </span>
          <span className="ps-detalle">{t(`pastoreo_crecimiento_${plan.crecimiento.metodo}`, { tasa: numero(plan.crecimiento.tasa, 1) })}</span>
          <span className="ps-detalle">
            {t('pastoreo_consumo', { min: numero(plan.demanda_ms_kg_dia.min), max: numero(plan.demanda_ms_kg_dia.max), amin: numero(plan.agua_bebida.min_l_dia), amax: numero(plan.agua_bebida.max_l_dia), tmax: numero(plan.agua_bebida.con_tmax_c) })}
          </span>
          {plan.avisos.map((a) => (
            <Aviso key={a.tipo} tono="advertencia" rol="ninguno" style={{ margin: 0 }}>{textoAviso(a, t)}</Aviso>
          ))}
          <span className="ps-nota">{t('pastoreo_nota')}</span>
        </div>
      ) : null}
    </section>
  )
}
