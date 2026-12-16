import { Chip, type TonoChip } from './Chip'
import { ComparaEnergia } from './grafico/ComparaEnergia'
import { IlustracionAlerta } from './grafico/IlustracionAlerta'
import type { AlertaGanado as Alerta, AlimentacionGanado, SeveridadGanado } from '../lib/api'
import { fechaCorta, numero } from '../lib/formato'
import { useI18n } from '../i18n'

const TONO: Record<SeveridadGanado, TonoChip> = { info: 'neutro', atencion: 'precaucion', alta: 'riesgo', critica: 'riesgo' }

const texto = (v: unknown) => (typeof v === 'number' ? numero(v, Number.isInteger(v) ? 0 : 1) : String(v ?? '—'))

// Una alerta del clima para un lote: qué pasa, cuándo, qué hacer, con qué datos y cuánto respaldo tiene la regla. La
// comparación de energía en pilas va solo en una alerta por lote (la más fuerte): en todas, la pantalla se haría eterna.
export function AlertaGanado({ alerta, comparar = false, alimentacion = null }: { alerta: Alerta; comparar?: boolean; alimentacion?: AlimentacionGanado | null }) {
  const { t } = useI18n()
  const d = alerta.datos
  const cuando =
    alerta.primer_dia === alerta.ultimo_dia
      ? t('ganado_dia_uno', { dia: fechaCorta(alerta.primer_dia) })
      : t('ganado_dia_rango', { desde: fechaCorta(alerta.primer_dia), hasta: fechaCorta(alerta.ultimo_dia) })

  // Con ración o sin declarar queda el texto de siempre; con pradera, el aviso dice que el pasto puede no alcanzar.
  const sufijoFrio = alimentacion === 'pradera' ? 'pradera' : alimentacion === 'pradera_suplemento' ? 'suplemento' : null
  let detalle = ''
  let datos = ''
  if (alerta.tipo === 'calor') {
    detalle = t('ganado_calor_detalle')
    if (d.motivo === 'noche_calida') datos = t('ganado_calor_noche', { tmin: texto(d.tmin_c) })
    else if (d.thi !== undefined) datos = t(d.thi_fuente === 'horario' ? 'ganado_calor_thi' : 'ganado_calor_thi_aprox', { thi: texto(d.thi) })
    else datos = t('ganado_calor_tmax', { tmax: texto(d.tmax_c) })
  } else if (alerta.tipo === 'frio') {
    detalle = t(sufijoFrio ? `ganado_frio_detalle_${sufijoFrio}` : 'ganado_frio_detalle', { pct: texto(alerta.valor), cc: texto(d.cc_minima) })
    datos = t('ganado_frio_datos', { pelaje: t(d.pelaje_mojado ? 'ganado_frio_mojado' : 'ganado_frio_seco'), tef: texto(d.temperatura_efectiva_c) })
  } else {
    detalle = t('ganado_post_esquila_detalle', { pct: texto(alerta.valor) })
    const motivos = (Array.isArray(d.motivos) ? d.motivos : []).map((m) => t(`ganado_motivo_${m}`)).join(', ')
    datos = t('ganado_post_esquila_motivos', { dias: texto(d.dias_desde_esquila), motivos })
  }

  return (
    <li style={{ listStyle: 'none', padding: '10px 0', borderTop: '1px solid var(--linea)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <IlustracionAlerta tipo={alerta.tipo} severidad={alerta.severidad} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
          <Chip tono={TONO[alerta.severidad]}>{t(`ganado_sev_${alerta.severidad}`)}</Chip>
          <strong style={{ fontSize: 18 }}>{t(alerta.tipo === 'frio' && sufijoFrio ? `ganado_alerta_frio_${sufijoFrio}` : `ganado_alerta_${alerta.tipo}`)}</strong>
          <span className="ps-detalle">{cuando}</span>
        </div>
      </div>
      {comparar && alerta.tipo !== 'calor' && alerta.valor !== null && alerta.valor > 0 ? (
        <ComparaEnergia pctDeMas={alerta.valor} clave={alerta.tipo === 'frio' ? 'ganado_energia_frio' : 'ganado_energia_esquila'} />
      ) : null}
      <p style={{ margin: '6px 0 0 0' }}>{detalle}</p>
      <p className="ps-nota" style={{ margin: '4px 0 0 0' }}>{datos}</p>
      <p className="ps-nota" style={{ margin: '2px 0 0 0' }}>
        {t(`ganado_conf_${alerta.confianza}`)} · {t('ganado_fuente')}: {alerta.fuente}
      </p>
    </li>
  )
}
