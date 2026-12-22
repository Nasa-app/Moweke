import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { NotaVocacion } from '../lib/api'
import { nombreEspecie } from '../lib/formato'
import { pasoVocacion } from '../lib/vocaciones'
import { useVocaciones } from '../state/useVocaciones'
import { useI18n } from '../i18n'
import { Aviso } from './Aviso'
import { Cargando } from './Cargando'
import { AnilloNivel } from './grafico/AnilloNivel'
import { DeDondeSale } from './DeDondeSale'

const DESTINO: Record<NotaVocacion['vocacion'], string> = { cultivos: '/especies', frutales: '/especies', bosque: '/terreno/infra/arboles', ganado: '/ganado' }

// Para qué sirve el terreno, en Mi campo: el título, la espera y los niveles.
export function VocacionesPredio({ idParcela }: { idParcela: number }) {
  const { t } = useI18n()
  const estado = useVocaciones(idParcela)

  return (
    <section aria-labelledby="voc-titulo" className="ps-pad-16" style={{ marginTop: 'var(--sep-seccion)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      <h2 id="voc-titulo" className="ps-h2">{t('voc_titulo')}</h2>
      {!estado ? <Cargando texto={t('cargando')} /> : null}
      {estado?.fallo === 'clima' ? (
        <Link to="/terreno/preparando" className="ps-card-plana ps-lectura" style={{ textDecoration: 'none', color: 'var(--carbon)' }}>{t('voc_reuniendo')}</Link>
      ) : null}
      {estado?.fallo === 'error' ? <Aviso tono="error" style={{ margin: 0 }}>{t('voc_error')}</Aviso> : null}
      {estado?.datos ? <NivelesVocacion vocaciones={estado.datos.vocaciones} /> : null}
    </section>
  )
}

// Cultivos, frutales, bosque y ganado con su nivel, del mejor al peor. Tocar uno abre debajo las especies que lo sostienen,
// qué lo frena y de dónde sale. En la entrada va sin enlaces, para no sacar a la persona
// del recorrido, y el aviso de lo que falta lo pone la pantalla una sola vez.
export function NivelesVocacion({ vocaciones, enlaces = true }: { vocaciones: NotaVocacion[]; enlaces?: boolean }) {
  const { t } = useI18n()
  const [abierta, setAbierta] = useState<NotaVocacion['vocacion'] | null>(null)
  const factor = (f: string) => t(`voc_factor_${f}`)
  const nota = vocaciones.find((n) => n.vocacion === abierta) ?? null

  return (
    <>
      <div className="ps-niveles">
        {[...vocaciones].sort((a, b) => pasoVocacion(b.nivel) - pasoVocacion(a.nivel)).map((n) => (
          <button
            key={n.vocacion}
            type="button"
            className={`ps-nivel ${abierta === n.vocacion ? 'activo' : ''}`}
            aria-expanded={abierta === n.vocacion}
            onClick={() => setAbierta(abierta === n.vocacion ? null : n.vocacion)}
          >
            <AnilloNivel nivel={pasoVocacion(n.nivel)} />
            {t(`voc_${n.vocacion}`)}
            <span className="visually-hidden">{t('voc_nivel_aria', { nivel: t(`voc_nivel_${n.nivel}`), n: pasoVocacion(n.nivel) })}</span>
          </button>
        ))}
      </div>
      {nota ? (
        <article className="ps-card-plana" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
          <h3 className="ps-h2" style={{ margin: 0 }}>{t(`voc_${nota.vocacion}`)}: {t(`voc_nivel_${nota.nivel}`)}</h3>
          <span className="ps-cuerpo"><b>{t('voc_especies')}:</b> {nota.especies.length ? nota.especies.map((e) => nombreEspecie(e)).join(', ') : t('voc_sin_especies')}</span>
          {nota.frena ? <span className="ps-cuerpo">{t('voc_frena', { factor: factor(nota.frena) })}</span> : null}
          {nota.nivel_con_riego ? <span className="ps-cuerpo">{t('voc_con_riego', { nivel: t(`voc_nivel_${nota.nivel_con_riego}`) })}</span> : null}
          {nota.vocacion === 'ganado' && nota.animales ? <span className="ps-cuerpo">{t('voc_animales', { n: nota.animales })}</span> : null}
          {enlaces && nota.confianza === 'falta_informacion' ? <Aviso tono="advertencia" style={{ margin: 0 }}>{t('voc_falta_info')}</Aviso> : null}
          <DeDondeSale>
            {t('voc_fuente')}
            {nota.vocacion === 'ganado' ? ` ${t('voc_fuente_ganado')}` : ''}
          </DeDondeSale>
          {enlaces ? <Link to={DESTINO[nota.vocacion]} className="ps-btn-secundario">{nota.vocacion === 'ganado' ? t('voc_ver_ganado') : t('voc_ver_especies')}</Link> : null}
        </article>
      ) : null}
    </>
  )
}
