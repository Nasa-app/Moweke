import { numero } from '../../lib/formato'
import { useI18n } from '../../i18n'
import { EtiquetaCifra } from './EtiquetaCifra'
import { PilaGrafica } from './PilaGrafica'

// "Ración normal" contra "con este frío" (o la esquila reciente): dos pilas lado a lado, la de la derecha con la energía
// de más en rojo. Cada bloque es el 10 % de la ración normal; no se convierte a kilos porque depende de lo que coman.
export function ComparaEnergia({ pctDeMas, clave }: { pctDeMas: number; clave: 'ganado_energia_frio' | 'ganado_energia_esquila' }) {
  const { t } = useI18n()
  const con = 100 + pctDeMas
  return (
    <figure style={{ margin: '10px 0 0 0' }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          <EtiquetaCifra cifra="100" unidad={t('ganado_energia_unidad')} />
          <PilaGrafica base={10} colorBase="var(--oliva)" />
          <figcaption style={{ fontWeight: 'var(--fw-medio)', fontSize: 'var(--fs-sm)' }}>{t('ganado_energia_normal')}</figcaption>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          <EtiquetaCifra cifra={numero(con)} unidad={t('ganado_energia_unidad')} tono="alerta" />
          <PilaGrafica base={10} extra={pctDeMas / 10} colorBase="var(--oliva)" colorExtra="var(--semaforo-rojo)" />
          <figcaption style={{ fontWeight: 'var(--fw-medio)', fontSize: 'var(--fs-sm)' }}>{t(clave)}</figcaption>
        </div>
      </div>
      <p className="ps-nota" style={{ margin: '6px 0 0 0', textAlign: 'center' }}>{t('ganado_energia_escala')}</p>
    </figure>
  )
}
