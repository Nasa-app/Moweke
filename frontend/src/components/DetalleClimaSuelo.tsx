import { SourceLink } from './SourceLink'
import { SerieMensual } from './grafico/SerieMensual'
import { ReglaPH } from './grafico/ReglaPH'
import { VasoAgua } from './grafico/VasoAgua'
import { ArcoSol } from './grafico/ArcoSol'
import type { DatosSitio } from '../lib/api'
import { fuenteClima, periodoClima, resumenClima } from '../lib/climaPredio'
import { nombreMes, numero } from '../lib/formato'
import { useI18n } from '../i18n'

// El año del predio mes a mes, su suelo y su sol. Va plegado bajo las cifras de Mi campo.
export function DetalleClimaSuelo({ sitio, pasadas }: { sitio: DatosSitio; pasadas: number | null | undefined }) {
  const { t } = useI18n()
  const { masFrio, masCalido, helada, mesHumedo, mesSeco } = resumenClima(sitio)
  const lluviaMeses = sitio.lluvia_mensual_mm
  const sol = sitio.ghi_mensual_kwh_m2_dia
  const solMedio = sol && sol.length ? sol.reduce((a, b) => a + b, 0) / sol.length : null
  const fuente = `${fuenteClima(sitio)} · ${periodoClima(sitio)}`

  return (
    <>
      <div className="ps-card-plana" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
        <span className="ps-contexto">{t('terreno_temperatura')}</span>
        <span style={{ fontSize: 'var(--fs-2xl)', fontWeight: 'var(--fw-titulo)', lineHeight: 1.05 }}>
          {masFrio && masCalido ? t('terreno_periodo', { desde: `${numero(masFrio.valor, 1)}°`, hasta: `${numero(masCalido.valor, 1)}°` }) : '—'}
        </span>
        <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' }}>
          {masFrio && masCalido ? t('terreno_temp_rango', { frio: nombreMes(masFrio.mes), calido: nombreMes(masCalido.mes) }) : t('terreno_sin_dato')}
        </span>
        {masFrio && masCalido && sitio.temperatura_media_mensual ? (
          <SerieMensual
            valores={sitio.temperatura_media_mensual}
            tipo="curva"
            color="var(--semaforo-amarillo)"
            marcas={[{ mes: masFrio.mes, color: 'var(--agua)' }, { mes: masCalido.mes, color: 'var(--semaforo-rojo)' }]}
            ariaLabel={t('terreno_temp_aria', { frio: nombreMes(masFrio.mes), calido: nombreMes(masCalido.mes) })}
          />
        ) : null}
        <SourceLink>{fuente}</SourceLink>
      </div>
      <div className="ps-card-plana" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
        <span className="ps-contexto">{t('terreno_lluvia_anio')}</span>
        <span style={{ fontSize: 'var(--fs-2xl)', fontWeight: 'var(--fw-titulo)', lineHeight: 1.05 }}>{sitio.lluvia_anual_mm != null ? `${numero(sitio.lluvia_anual_mm)} mm` : '—'}</span>
        <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' }}>
          {helada ? t('terreno_noche_fria', { t: numero(helada.valor, 1), mes: nombreMes(helada.mes) }) : t('terreno_sin_dato')}
        </span>
        {lluviaMeses && mesHumedo && mesSeco ? (
          <SerieMensual
            valores={lluviaMeses}
            tipo="barras"
            color="var(--agua)"
            marcas={[{ mes: mesHumedo.mes, color: 'var(--agua)' }, { mes: mesSeco.mes, color: 'var(--semaforo-amarillo)' }]}
            ariaLabel={t('terreno_lluvia_aria', { humedo: nombreMes(mesHumedo.mes), seco: nombreMes(mesSeco.mes) })}
          />
        ) : null}
        <SourceLink>{fuente}</SourceLink>
      </div>
      <div className="ps-card-plana" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
        <span className="ps-contexto">{t('terreno_suelo')}</span>
        <span style={{ fontSize: 'var(--fs-2xl)', fontWeight: 'var(--fw-titulo)' }}>{sitio.ph != null ? t('terreno_ph', { n: numero(sitio.ph, 1), tipo: t(sitio.ph < 6.5 ? 'terreno_ph_acido' : sitio.ph <= 7.5 ? 'terreno_ph_neutro' : 'terreno_ph_alcalino') }) : '—'}</span>
        {sitio.ph != null ? <ReglaPH ph={sitio.ph} /> : null}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 'var(--space-2)' }}>
          {sitio.agua_disponible_suelo_mm != null ? <VasoAgua mm={sitio.agua_disponible_suelo_mm} /> : null}
          <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' }}>
            {sitio.agua_disponible_suelo_mm != null
              ? t(sitio.fuente_agua_suelo === 'estimado_textura' ? 'terreno_agua_suelo_estimada' : 'terreno_agua_suelo', { n: numero(sitio.agua_disponible_suelo_mm) })
              : t('terreno_agua_suelo_sin')}
          </span>
        </div>
        <SourceLink>SoilGrids · CLSoilMaps</SourceLink>
      </div>
      <div className="ps-card-plana" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
        <span className="ps-contexto">{t('terreno_sol_dia')}</span>
        <span style={{ fontSize: 'var(--fs-2xl)', fontWeight: 'var(--fw-titulo)' }}>{solMedio !== null ? t('terreno_sol_horas', { n: numero(solMedio, 1) }) : '—'}</span>
        <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)' }}>
          {pasadas != null ? t('terreno_sol_nubes', { n: numero(pasadas) }) : t('terreno_promedio_anio')}
        </span>
        {solMedio !== null ? <ArcoSol horas={solMedio} /> : null}
        <SourceLink>{sitio.fuente_radiacion ?? t('terreno_radiacion')} · Sentinel-2 (Copernicus)</SourceLink>
      </div>
      {sitio.altitud_m != null && Math.abs(sitio.correccion_temperatura_c) >= 0.3 ? (
        <p className="ps-lectura" style={{ margin: 0 }}>
          {t(sitio.correccion_temperatura_c > 0 ? 'terreno_ajuste_calida' : 'terreno_ajuste_fria', { alt: numero(sitio.altitud_m), dif: numero(Math.abs(sitio.correccion_temperatura_c), 1) })}
        </p>
      ) : null}
      {sitio.fuente_clima === 'power_daymet' ? (
        <p className="ps-nota" style={{ margin: 0 }}>{t('terreno_clima_daymet')}</p>
      ) : null}
    </>
  )
}
