import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError, leerVocaciones, type NivelVocacion, type NotaVocacion, type VocacionesPredio as Datos } from '../lib/api'
import { nombreEspecie } from '../lib/formato'
import { useI18n } from '../i18n'
import { Aviso } from './Aviso'
import { Cargando } from './Cargando'
import { AnilloNivel } from './grafico/AnilloNivel'
import { DeDondeSale } from './DeDondeSale'

// De 1 (difícil) a 4 (muy bueno): el número del anillo.
const PASOS: NivelVocacion[] = ['dificil', 'regular', 'bueno', 'muy_bueno']
const DESTINO: Record<NotaVocacion['vocacion'], string> = { cultivos: '/especies', frutales: '/especies', bosque: '/terreno/infra/arboles', ganado: '/ganado' }

const paso = (n: NivelVocacion) => PASOS.indexOf(n) + 1

// Para qué sirve el terreno: cultivos, frutales, bosque y ganado con su nivel, del mejor al peor. Tocar uno abre debajo las especies que lo sostienen, qué lo frena y de dónde sale.
export function VocacionesPredio({ idParcela }: { idParcela: number }) {
  const { t } = useI18n()
  const [estado, setEstado] = useState<{ id: number; datos: Datos | null; fallo: 'clima' | 'error' | null } | null>(null)
  const [abierta, setAbierta] = useState<NotaVocacion['vocacion'] | null>(null)

  useEffect(() => {
    let vigente = true
    leerVocaciones(idParcela)
      .then((datos) => vigente && setEstado({ id: idParcela, datos, fallo: null }))
      .catch((err) => vigente && setEstado({ id: idParcela, datos: null, fallo: err instanceof ApiError && err.status === 409 ? 'clima' : 'error' }))
    return () => {
      vigente = false
    }
  }, [idParcela])

  const actual = estado && estado.id === idParcela ? estado : null
  const factor = (f: string) => t(`voc_factor_${f}`)
  const nota = actual?.datos?.vocaciones.find((n) => n.vocacion === abierta) ?? null

  return (
    <section aria-labelledby="voc-titulo" className="ps-pad-16" style={{ marginTop: 'var(--sep-seccion)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      <h2 id="voc-titulo" className="ps-h2">{t('voc_titulo')}</h2>
      {!actual ? <Cargando texto={t('cargando')} /> : null}
      {actual?.fallo === 'clima' ? (
        <Link to="/terreno/preparando" className="ps-card-plana ps-lectura" style={{ textDecoration: 'none', color: 'var(--carbon)' }}>{t('voc_reuniendo')}</Link>
      ) : null}
      {actual?.fallo === 'error' ? <Aviso tono="error" style={{ margin: 0 }}>{t('voc_error')}</Aviso> : null}
      {actual?.datos ? (
        <div className="ps-niveles">
          {[...actual.datos.vocaciones].sort((a, b) => paso(b.nivel) - paso(a.nivel)).map((n) => (
            <button
              key={n.vocacion}
              type="button"
              className={`ps-nivel ${abierta === n.vocacion ? 'activo' : ''}`}
              aria-expanded={abierta === n.vocacion}
              onClick={() => setAbierta(abierta === n.vocacion ? null : n.vocacion)}
            >
              <AnilloNivel nivel={paso(n.nivel)} />
              {t(`voc_${n.vocacion}`)}
              <span className="visually-hidden">{t('voc_nivel_aria', { nivel: t(`voc_nivel_${n.nivel}`), n: paso(n.nivel) })}</span>
            </button>
          ))}
        </div>
      ) : null}
      {nota ? (
        <article className="ps-card-plana" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
          <h3 className="ps-h2" style={{ margin: 0 }}>{t(`voc_${nota.vocacion}`)}: {t(`voc_nivel_${nota.nivel}`)}</h3>
          <span className="ps-cuerpo"><b>{t('voc_especies')}:</b> {nota.especies.length ? nota.especies.map((e) => nombreEspecie(e)).join(', ') : t('voc_sin_especies')}</span>
          {nota.frena ? <span className="ps-cuerpo">{t('voc_frena', { factor: factor(nota.frena) })}</span> : null}
          {nota.nivel_con_riego ? <span className="ps-cuerpo">{t('voc_con_riego', { nivel: t(`voc_nivel_${nota.nivel_con_riego}`) })}</span> : null}
          {nota.vocacion === 'ganado' && nota.animales ? <span className="ps-cuerpo">{t('voc_animales', { n: nota.animales })}</span> : null}
          {nota.confianza === 'falta_informacion' ? <Aviso tono="advertencia" style={{ margin: 0 }}>{t('voc_falta_info')}</Aviso> : null}
          <DeDondeSale>
            {t('voc_fuente')}
            {nota.vocacion === 'ganado' ? ` ${t('voc_fuente_ganado')}` : ''}
          </DeDondeSale>
          <Link to={DESTINO[nota.vocacion]} className="ps-btn-secundario">{nota.vocacion === 'ganado' ? t('voc_ver_ganado') : t('voc_ver_especies')}</Link>
        </article>
      ) : null}
    </section>
  )
}
