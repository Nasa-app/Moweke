import type { GanadoHoy } from '../lib/api'
import { fechaCorta, numero } from '../lib/formato'
import { useI18n } from '../i18n'
import { GraficoClimaGanado } from './grafico/GraficoClimaGanado'

// Qué clima miran las alertas: el predio, el punto, la fuente y los días tal como llegaron. Para que el agricultor pueda
// contrastarlo con lo que ve afuera y saber de dónde sale cada aviso.
export function DatosLeidosGanado({ datos, nombrePredio }: { datos: GanadoHoy; nombrePredio: string }) {
  const { t } = useI18n()
  const dias = datos.clima ?? []
  if (!dias.length) return null
  const celda = (v: number | null, dec = 0) => (v === null ? '—' : numero(v, dec))

  return (
    <>
    <section aria-labelledby="graf-clima-ganado" className="ps-pad-16" style={{ marginTop: 'var(--sep-seccion)' }}>
      <h2 id="graf-clima-ganado" className="ps-contexto" style={{ margin: '0 0 var(--space-2)' }}>{t('ganado_graf_titulo')}</h2>
      <div className="ps-card">
        <GraficoClimaGanado dias={dias} />
      </div>
    </section>
    <details className="ps-pad-16" style={{ marginTop: 'var(--space-3)' }}>
      <summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', fontWeight: 'var(--fw-fuerte)', cursor: 'pointer' }}>{t('ganado_datos_titulo')}</summary>
      <p className="ps-detalle" style={{ margin: 'var(--space-1) 0 0' }}>
        {t('ganado_datos_predio', { nombre: nombrePredio, ha: numero(datos.predio.hectareas, 2), lat: numero(datos.predio.lat, 4), lon: numero(datos.predio.lon, 4) })}
      </p>
      <p className="ps-detalle" style={{ margin: 'var(--space-1) 0 0' }}>
        {t('ganado_datos_fuente', { desde: fechaCorta(dias[0].fecha), hasta: fechaCorta(dias[dias.length - 1].fecha) })}
      </p>
      <div style={{ overflowX: 'auto', marginTop: 'var(--space-2)' }}>
        <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 'var(--fs-sm)', fontVariantNumeric: 'tabular-nums' }}>
          <thead>
            <tr style={{ textAlign: 'right' }}>
              <th scope="col" style={{ textAlign: 'left', padding: '4px 6px' }}>{t('ganado_datos_dia')}</th>
              <th scope="col" style={{ padding: '4px 6px' }}>{t('ganado_datos_tmin')}</th>
              <th scope="col" style={{ padding: '4px 6px' }}>{t('ganado_datos_tmax')}</th>
              <th scope="col" style={{ padding: '4px 6px' }}>{t('ganado_datos_lluvia')}</th>
              <th scope="col" style={{ padding: '4px 6px' }}>{t('ganado_datos_viento')}</th>
              <th scope="col" style={{ padding: '4px 6px' }}>{t('ganado_datos_thi')}</th>
            </tr>
          </thead>
          <tbody>
            {dias.map((d) => (
              <tr key={d.fecha} style={{ borderTop: '1px solid var(--linea)', textAlign: 'right' }}>
                <th scope="row" style={{ textAlign: 'left', padding: '4px 6px', fontWeight: 'var(--fw-medio)', whiteSpace: 'nowrap' }}>{fechaCorta(d.fecha)}</th>
                <td style={{ padding: '4px 6px' }}>{celda(d.tmin, 1)}</td>
                <td style={{ padding: '4px 6px' }}>{celda(d.tmax, 1)}</td>
                <td style={{ padding: '4px 6px' }}>{celda(d.lluvia, 1)}</td>
                <td style={{ padding: '4px 6px' }}>{celda(d.viento_medio_kmh)}</td>
                <td style={{ padding: '4px 6px' }}>{celda(d.thi_max)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="ps-nota" style={{ margin: 'var(--space-2) 0 0' }}>{t('ganado_datos_nota')}</p>
    </details>
    </>
  )
}
