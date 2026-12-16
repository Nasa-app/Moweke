import type { RangoGanado } from '../../lib/api'
import { numero } from '../../lib/formato'
import { useI18n } from '../../i18n'
import { EtiquetaCifra } from './EtiquetaCifra'
import { pasoDeEscala } from '../../lib/ganado'
import { PilaGrafica } from './PilaGrafica'

function Dato({ titulo, rango, unidad, escalaUnidad, color }: { titulo: string; rango: RangoGanado; unidad: string; escalaUnidad: string; color: string }) {
  const { t } = useI18n()
  const medio = (rango.min + rango.max) / 2
  const paso = pasoDeEscala(medio)
  const cifra = numero(rango.min) === numero(rango.max) ? numero(rango.min) : `${numero(rango.min)}–${numero(rango.max)}`
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, flex: '1 1 130px', minWidth: 0 }}>
      <strong style={{ fontSize: 'var(--fs-lg)' }}>{titulo}</strong>
      <EtiquetaCifra cifra={cifra} unidad={unidad} />
      <PilaGrafica base={medio / paso} colorBase={color} />
      <span className="ps-nota" style={{ textAlign: 'center' }}>{t('ganado_escala', { n: numero(paso, paso < 1 ? 1 : 0), unidad: escalaUnidad })}</span>
    </div>
  )
}

// Lo que el lote come y bebe al día, como pila de bloques con su cifra grande. Si hay un rango, la pila es el punto medio.
export function ConsumoLote({ consumo, agua, soloPradera = false }: { consumo?: RangoGanado | null; agua?: RangoGanado | null; soloPradera?: boolean }) {
  const { t } = useI18n()
  if (!consumo && !agua) return null
  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: 12, flexWrap: 'wrap' }}>
        {consumo ? <Dato titulo={t('ganado_come')} rango={consumo} unidad={t('ganado_unidad_ms')} escalaUnidad={t('ganado_escala_kg')} color="var(--ilus-sol)" /> : null}
        {agua ? <Dato titulo={t('ganado_bebe')} rango={agua} unidad={t('ganado_unidad_agua')} escalaUnidad={t('ganado_escala_l')} color="var(--agua)" /> : null}
      </div>
      {soloPradera && consumo ? <p className="ps-nota" style={{ margin: '8px 0 0 0', textAlign: 'center' }}>{t('ganado_come_pradera')}</p> : null}
    </div>
  )
}
