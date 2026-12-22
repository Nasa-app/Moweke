import { Link, useLocation } from 'react-router-dom'
import { Screen } from '../components/Screen'
import { IconoCheck } from '../components/icons'
import { useI18n } from '../i18n'

export default function Confirmacion() {
  const { t } = useI18n()
  const estado = useLocation().state as { enviado?: boolean; tipo?: 'senal' } | null
  const senal = estado?.tipo === 'senal'   // un aviso de señal local (aves, floración), no un reporte del cultivo
  const enviado = senal || estado?.enviado === true
  return (
    <Screen>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <div style={{ marginTop: 110, position: 'relative', width: 180, height: 180 }}>
          <svg width={180} height={180} viewBox="0 0 180 180" aria-hidden="true">
            <circle cx="90" cy="90" r="84" fill="var(--cielo)" />
          </svg>
          <span
            style={{
              position: 'absolute',
              right: 6,
              top: 10,
              width: 56,
              height: 56,
              borderRadius: 28,
              background: 'var(--verde)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 0 0 6px var(--blanco)',
            }}
          >
            <IconoCheck tamano={30} stroke="#fff" />
          </span>
        </div>

        <h1 style={{ margin: 'var(--space-5) var(--space-5) 0', fontFamily: 'var(--font-display)', fontWeight: 'var(--fw-titulo)', fontSize: 'var(--fs-2xl)', lineHeight: 1.1, textAlign: 'center' }}>
          {t('confirmacion_gracias')}
        </h1>
        <p style={{ margin: 'var(--space-2) var(--space-5) 0', fontSize: 'var(--fs-lg)', lineHeight: 1.35, textAlign: 'center' }}>{t(senal ? 'confirmacion_senal' : enviado ? 'confirmacion_actualizado' : 'confirmacion_en_telefono')}</p>

        <div style={{ marginTop: 'var(--space-5)', padding: '0 24px', alignSelf: 'stretch', display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
          <div className="ps-card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
            <span style={{ fontSize: 'var(--fs-xl)', fontWeight: 'var(--fw-titulo)' }}>{t(enviado ? 'confirmacion_enviado' : 'confirmacion_guardado')}</span>
            <span className="ps-nota">{t(senal ? 'confirmacion_senal_detalle' : enviado ? 'confirmacion_enviado_detalle' : 'confirmacion_en_cola')}</span>
          </div>
        </div>

        <div style={{ marginTop: 'auto', alignSelf: 'stretch', padding: '24px 16px 32px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <Link to="/hoy" className="ps-btn">
            {t('confirmacion_volver_hoy')}
          </Link>
          {senal ? null : (
            <Link to="/reportar" className="ps-btn-texto">
              {t('confirmacion_corregir')}
            </Link>
          )}
        </div>
      </div>
    </Screen>
  )
}
