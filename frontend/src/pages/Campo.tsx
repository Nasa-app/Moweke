import { IndiceSeccion } from '../components/IndiceSeccion'
import { IconoCultivos, IconoFruta, IconoGanado, IconoGota, IconoLibro, IconoMapa, IconoSol, IconoTerreno } from '../components/icons'
import { useI18n } from '../i18n'
import { usePredio } from '../state/PredioContext'
import { VocacionesPredio } from '../components/VocacionesPredio'

// Mi campo: para qué sirve el terreno (las cuatro vocaciones) y, debajo, cómo está lo que hay.
export default function Campo() {
  const { t } = useI18n()
  const { idParcela } = usePredio()
  return (
    <IndiceSeccion
      titulo={t('campo_titulo')}
      sub={t('campo_sub')}
      arriba={idParcela ? <VocacionesPredio idParcela={idParcela} /> : null}
      tituloEntradas={idParcela ? t('campo_lo_que_hay') : undefined}
      entradas={[
        { a: '/cultivo', clave: 'nav_cultivos', Icono: IconoCultivos, detalle: 'campo_cultivos_det' },
        { a: '/ganado', clave: 'nav_ganado', Icono: IconoGanado, detalle: 'campo_ganado_det' },
        { a: '/terreno', clave: 'campo_terreno', Icono: IconoTerreno, detalle: 'campo_terreno_det' },
        { a: '/terreno/zonas', clave: 'campo_zonas', Icono: IconoMapa, detalle: 'campo_zonas_det' },
        { a: '/terreno/agua', clave: 'campo_agua', Icono: IconoGota, detalle: 'campo_agua_det' },
        { a: '/terreno/sol-viento', clave: 'campo_sol', Icono: IconoSol, detalle: 'campo_sol_det' },
        { a: '/especies', clave: 'especies_titulo', Icono: IconoFruta, detalle: 'campo_especies_det' },
        { a: '/historial', clave: 'historial_titulo', Icono: IconoLibro, detalle: 'campo_historial_det' },
        { a: '/terreno/parcelas', clave: 'parcelas_titulo', Icono: IconoMapa, detalle: 'campo_parcelas_det' },
      ]}
    />
  )
}
