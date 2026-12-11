import { Link } from 'react-router-dom'
import { useGanado } from '../state/useGanado'
import { fechaCorta } from '../lib/formato'
import { ORDEN_SEVERIDAD } from '../lib/ganado'
import { useI18n } from '../i18n'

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

  return (
    <Link to="/ganado" className="ps-card" style={{ margin: '14px 16px 0 16px', display: 'block', textDecoration: 'none', color: 'var(--carbon)' }}>
      <strong style={{ fontSize: 20 }}>{t('ganado_tarjeta_titulo')}</strong>
      <p style={{ margin: '4px 0 0 0' }}>{resumen}</p>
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
