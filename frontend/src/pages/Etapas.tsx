import type { ComponentType } from 'react'
import { Screen, BarraSuperior, Titulo } from '../components/Screen'
import { Cuadro, type TonoCuadro } from '../components/Cuadro'
import { IconoArbol, IconoCamino, IconoCheck, IconoCubo, IconoEstanque, IconoOjo, IconoOlas, IconoPanel, IconoPasto } from '../components/icons'
import { useI18n } from '../i18n'
import { usePredio } from '../state/PredioContext'
import { usePlanEtapas } from '../state/usePlanEtapas'
import { etapaActual, type EstadoEtapa, type EstadoItem, type ObraEtapa } from '../lib/etapas'

const ICONO: Record<ObraEtapa, ComponentType<{ tamano?: number }>> = {
  vocacion: IconoPasto, subterranea: IconoOlas, vigilancia: IconoOjo, hidrica: IconoEstanque, materiales: IconoCubo,
  caminos: IconoCamino, arboles: IconoArbol, producir: IconoPasto, energia: IconoPanel,
}
const TONO_ITEM: Record<EstadoItem, TonoCuadro> = { visto: 'favorable', hecha: 'favorable', por_hacer: 'precaucion', sin_plan: 'neutro', requiere: 'neutro' }
const CHIP: Record<EstadoEtapa, string> = { hecha: 'ps-chip-favorable', ahora: 'ps-chip-precaucion', despues: 'ps-chip-neutro' }

// Plan por etapas: 5 etapas en una línea de tiempo. Cada una dice cuándo conviene y por qué va en ese orden; cada obra
// lleva a su pantalla de siempre y se marca como hecha aquí. La etapa actual es la primera con algo pendiente.
export default function Etapas() {
  const { t } = useI18n()
  const { idParcela } = usePredio()
  const { etapas, mejor, cambiarHecha } = usePlanEtapas(idParcela)
  const actual = etapaActual(etapas)
  const cifra = (obra: ObraEtapa, valor: string | null) => (valor && (obra === 'vocacion' || obra === 'producir') ? t(`voc_${valor}`) : valor || undefined)

  return (
    <Screen>
      <BarraSuperior volverA="/planificar" />
      <Titulo sub={mejor ? t('etapas_sub_voc', { voc: t(`voc_${mejor.vocacion}`) }) : t('etapas_sub')}>{t('etapas_titulo')}</Titulo>

      <section className="ps-pad-16" style={{ marginTop: 'var(--space-4)' }}>
        <div className="ps-card-plana ps-etapa-partir">
          <span className="ps-etiqueta">{t('etapas_partir')}</span>
          <p className="ps-etapa-frase">{actual ? `${actual.numero}. ${t(`etapa_${actual.clave}`)}` : t('etapas_todo_hecho')}</p>
          <p className="ps-contexto" style={{ margin: 0 }}>{t('etapas_regla')}</p>
        </div>
      </section>

      <ol className="ps-etapas ps-pad-16" aria-label={t('etapas_titulo')}>
        {etapas.map((e, i) => {
          const marcables = e.items.filter((x) => x.marcable)
          return (
            <li key={e.clave} className="ps-etapa" aria-current={e.estado === 'ahora' ? 'step' : undefined}>
              <div className="ps-etapa-riel" aria-hidden="true">
                <span className={`ps-etapa-num ps-etapa-num-${e.estado}`}>{e.numero}</span>
                {i < etapas.length - 1 ? <span className={`ps-etapa-linea ps-etapa-linea-${e.estado}`} /> : null}
              </div>
              <div className="ps-card ps-etapa-cuerpo">
                <div className="ps-etapa-cabeza">
                  <div>
                    <h2 className="ps-h2" style={{ margin: 0 }}>{t(`etapa_${e.clave}`)}</h2>
                    <span className="ps-etapa-cuando">{t(`etapa_${e.clave}_cuando`)}</span>
                  </div>
                  <span className={`ps-chip ${CHIP[e.estado]}`}>{t(`etapas_estado_${e.estado}`)}</span>
                </div>
                <p className="ps-contexto" style={{ margin: 0 }}>{t(`etapa_${e.clave}_porque`)}</p>
                <div className="ps-grid-2">
                  {e.items.map((x) => {
                    const Icono = ICONO[x.obra]
                    return (
                      <Cuadro
                        key={x.obra}
                        variante="boton"
                        destino={x.destino}
                        icono={<Icono tamano={26} />}
                        esquina={t(`etapas_item_${x.estado}`)}
                        tono={TONO_ITEM[x.estado]}
                        titulo={t(`etapas_obra_${x.obra}`)}
                        detalle={cifra(x.obra, x.cifra)}
                      />
                    )
                  })}
                </div>
                {marcables.length ? (
                  <div role="group" aria-label={t('etapas_marcar_titulo')} className="ps-etapa-marcas">
                    {marcables.map((x) => {
                      const hecha = x.estado === 'hecha'
                      return (
                        <button key={x.obra} type="button" aria-pressed={hecha} onClick={() => cambiarHecha(x.obra)} className={`ps-pill ${hecha ? 'activo' : ''}`}>
                          {hecha ? <IconoCheck tamano={20} /> : null}
                          {t('etapas_marcar', { obra: t(`etapas_obra_${x.obra}`) })}
                        </button>
                      )
                    })}
                  </div>
                ) : null}
              </div>
            </li>
          )
        })}
      </ol>

      <section className="ps-pad-16" style={{ margin: 'var(--space-2) 0 var(--space-6) 0' }}>
        <div className="ps-card-plana">
          <span className="ps-etiqueta">{t('etapas_no_incluye')}</span>
          <p className="ps-cuerpo" style={{ margin: 0 }}>{t('etapas_no_incluye_det')}</p>
        </div>
      </section>
    </Screen>
  )
}
