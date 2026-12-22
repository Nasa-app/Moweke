import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Aviso } from './Aviso'
import { PreguntaSuelo } from './PreguntaSuelo'
import { Desplegable } from './TablaDatos'
import { guardarSuelo, mensajeDeError, verParcela, type SueloDeclarado } from '../lib/api'
import { PREGUNTAS_SUELO } from '../lib/suelo'
import { useI18n } from '../i18n'
import { tr } from '../i18n/dictionary'

// En Cultivos: lo que el satélite no ve del suelo. Parte plegado con cuántas respuestas hay; un enlace a /cultivo#suelo
// lo abre y lo pone a la vista.
export function SueloPredio({ idParcela }: { idParcela: number }) {
  const { t } = useI18n()
  const { hash } = useLocation()
  const pedido = useRef(0)
  const seccion = useRef<HTMLElement>(null)
  const [suelo, setSuelo] = useState<SueloDeclarado | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let vigente = true
    verParcela(idParcela)
      .then((p) => vigente && setSuelo(p.suelo))
      .catch((err) => vigente && setError(mensajeDeError(err, tr('terreno_error_cargar'))))
    return () => {
      vigente = false
    }
  }, [idParcela])

  const listo = suelo !== null
  useEffect(() => {
    if (listo && hash === '#suelo') seccion.current?.scrollIntoView({ block: 'start' })
  }, [listo, hash])

  function elegir(campo: keyof SueloDeclarado, valor: string | null) {
    if (!suelo) return
    const anterior = suelo
    const este = ++pedido.current    // si se responden dos preguntas seguidas, solo cuenta la respuesta de la última
    setError(null)
    setSuelo({ ...suelo, [campo]: valor })
    guardarSuelo(idParcela, { [campo]: valor })
      .then((r) => este === pedido.current && setSuelo(r.suelo))
      .catch((err) => {
        if (este !== pedido.current) return
        setSuelo(anterior)
        setError(mensajeDeError(err, tr('terreno_error_guardar')))
      })
  }

  if (!suelo) return error ? <Aviso tono="error" style={{ margin: 'var(--space-4) var(--space-4) 0' }}>{error}</Aviso> : null
  const respondidas = PREGUNTAS_SUELO.filter((p) => suelo[p.campo] !== null).length
  return (
    <section ref={seccion} id="suelo" className="ps-card" style={{ margin: 'var(--sep-seccion) var(--space-4) 0', padding: '0 var(--space-4)' }}>
      <Desplegable titulo={t('terreno_suelo_titulo')} resumen={t('terreno_suelo_respondidas', { n: respondidas, total: PREGUNTAS_SUELO.length })} abierto={hash === '#suelo'}>
        <p className="ps-cuerpo" style={{ margin: 0 }}>{t('terreno_suelo_intro')}</p>
        {PREGUNTAS_SUELO.map((p) => (
          <PreguntaSuelo key={p.campo} pregunta={p.pregunta} ayuda={p.ayuda} opciones={p.opciones} valor={suelo[p.campo]} onElegir={(v) => elegir(p.campo, v)} />
        ))}
        {error ? <Aviso tono="error" style={{ margin: 0 }}>{error}</Aviso> : null}
      </Desplegable>
    </section>
  )
}
