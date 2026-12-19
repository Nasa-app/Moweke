import { useI18n } from '../../i18n'

export interface ResultadoAnio {
  anio: number
  bueno: boolean
}

// Un punto por año, verde si el cultivo salió bien y rosado si no: el patrón se entiende sin contar. La cifra va en
// el pie ("Salió bien 29 de 35 años"), y cada punto dice su año y su resultado al lector de pantalla.
export function PuntosAnios({ anios, columnas = 7 }: { anios: ResultadoAnio[]; columnas?: number }) {
  const { t } = useI18n()
  const buenos = anios.filter((a) => a.bueno).length
  return (
    <div className="ps-puntos-anios">
      <ul
        aria-label={t('puntos_anios_aria', { buenos, total: anios.length })}
        style={{ gridTemplateColumns: `repeat(${columnas}, minmax(0, 1fr))` }}
      >
        {anios.map((a) => (
          <li
            key={a.anio}
            className={a.bueno ? 'bueno' : 'malo'}
            title={`${a.anio}: ${a.bueno ? t('puntos_anios_bueno') : t('puntos_anios_malo')}`}
          />
        ))}
      </ul>
      <div className="ps-puntos-leyenda" aria-hidden="true">
        <span><i className="bueno" />{t('puntos_anios_bueno')}</span>
        <span><i className="malo" />{t('puntos_anios_malo')}</span>
      </div>
    </div>
  )
}
