import { Link } from 'react-router-dom'
import { useGanado } from '../state/useGanado'
import { diasDesde, fechaCorta } from '../lib/formato'
import { ORDEN_SEVERIDAD } from '../lib/ganado'
import { useI18n } from '../i18n'
import { TiraDias, type TonoDia } from './grafico/TiraDias'

// En Hoy: cuántas alertas del clima hay en los lotes y la más fuerte, o el aviso de que se pueden registrar animales.
// Si no se pudo leer se calla: Ganado es opcional y la pantalla propia ya muestra el error.
export function TarjetaGanado({ idParcela }: { idParcela: number }) {
  const { t } = useI18n()
  const { datos } = useGanado(idParcela)
  if (!datos) return null

  const alertas = datos.lotes.flatMap((l) => l.alertas ?? []).filter((a) => a.severidad !== 'info')
  const mayor = [...alertas].sort((a, b) => ORDEN_SEVERIDAD[b.severidad] - ORDEN_SEVERIDAD[a.severidad] || a.primer_dia.localeCompare(b.primer_dia))[0]
  const resumen = !datos.hay_lotes
    ? t('ganado_tarjeta_vacio')
    : !datos.hay_datos
      ? t('ganado_sin_clima')
      : datos.sin_evaluar
        ? t('ganado_tarjeta_sin_evaluar')
        : alertas.length === 0
          ? t('ganado_tarjeta_sin_alertas')
          : alertas.length === 1
            ? t('ganado_tarjeta_uno')
            : t('ganado_tarjeta_varias', { n: alertas.length })

  const inicio = datos.clima?.[0]?.fecha
  const hayTira = Boolean(inicio) && datos.hay_lotes && datos.hay_datos && !datos.sin_evaluar
  const dias = hayTira && inicio ? diasDesde(inicio, Math.min(datos.clima?.length ?? 0, 15)) : []
  const celdas = dias.map<TonoDia | null>((dia) => {
    const delDia = alertas.filter((a) => a.primer_dia <= dia && a.ultimo_dia >= dia)
    if (!delDia.length) return null
    return delDia.some((a) => ORDEN_SEVERIDAD[a.severidad] >= ORDEN_SEVERIDAD.alta) ? 'fuerte' : 'aviso'
  })
  const diasConAviso = dias.filter((_, i) => celdas[i]).map((d) => fechaCorta(d))
  const resumenTira = diasConAviso.length ? t('ganado_tira_con_avisos', { dias: diasConAviso.join(', ') }) : t('ganado_tira_sin_avisos')

  return (
    <Link to="/ganado" className="ps-card" style={{ margin: '14px 16px 0 16px', display: 'block', textDecoration: 'none', color: 'var(--carbon)' }}>
      <strong style={{ fontSize: 'var(--fs-xl)' }}>{t('ganado_tarjeta_titulo')}</strong>
      <p style={{ margin: '4px 0 0 0' }}>{resumen}</p>
      {dias.length ? (
        <div style={{ marginTop: 10 }}>
          <TiraDias dias={dias} filas={[{ clave: 'semana', etiqueta: t('ganado_tarjeta_semana', { n: dias.length }), resumen: resumenTira, celdas }]} />
        </div>
      ) : null}
      {datos.datos_vencidos && !datos.sin_evaluar ? (
        <p className="ps-detalle" style={{ margin: '4px 0 0 0', color: 'var(--riesgo-texto)' }}>{t('ganado_clima_vencido')}</p>
      ) : null}
      {mayor ? (
        <p className="ps-detalle" style={{ margin: '4px 0 0 0' }}>
          {t('ganado_sev_' + mayor.severidad)} · {t('ganado_alerta_' + mayor.tipo)} · {fechaCorta(mayor.primer_dia)}
        </p>
      ) : null}
    </Link>
  )
}
