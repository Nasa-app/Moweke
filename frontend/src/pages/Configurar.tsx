import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Screen, BarraSuperior, Titulo } from '../components/Screen'
import { Fila } from '../components/Accion'
import { Aviso } from '../components/Aviso'
import { ComoFunciona } from '../components/ComoFunciona'
import { LangSwitch } from '../components/LangSwitch'
import { borrarCuenta, mensajeDeError } from '../lib/api'
import { nombreEspecie, numero } from '../lib/formato'
import { nombreLote } from '../lib/potreros'
import { PREGUNTAS_SUELO } from '../lib/suelo'
import { useAuth } from '../state/AuthContext'
import { usePredio } from '../state/PredioContext'
import { useConfiguracion } from '../state/useConfiguracion'
import { useI18n } from '../i18n'

// Configurar: el único lugar para dejar listo el campo y la cuenta. Cada fila dice qué hay o qué falta y su botón lleva a
// donde se cambia.
export default function Configurar() {
  const { t } = useI18n()
  const { idParcela } = usePredio()
  return (
    <Screen>
      <BarraSuperior volverA="/hoy" />
      <Titulo>{t('configurar_titulo')}</Titulo>
      <Seccion id="tu-campo" titulo={t('configurar_campo')}>
        {idParcela ? <TuCampo idParcela={idParcela} /> : (
          <ul className="ps-filas">
            <Fila titulo={t('inicio_sin_parcela_titulo')} detalle={t('hoy_sin_predio')}>
              <Link to="/terreno/perimetro" className="ps-btn-secundario">{t('configurar_dibujar')}</Link>
            </Fila>
          </ul>
        )}
      </Seccion>
      <TuCuenta />
      <ComoFunciona />
    </Screen>
  )
}

function Seccion({ id, titulo, children }: { id: string; titulo: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="ps-pad-16" style={{ marginTop: 'var(--sep-seccion)' }}>
      <h2 id={id} className="ps-h2">{titulo}</h2>
      {children}
    </section>
  )
}

function TuCampo({ idParcela }: { idParcela: number }) {
  const { t } = useI18n()
  const { datos, error, recargar } = useConfiguracion(idParcela)
  if (error) {
    return (
      <div style={{ marginTop: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        <Aviso tono="error" style={{ margin: 0 }}>{t('configurar_error')}</Aviso>
        <button type="button" className="ps-btn-secundario" onClick={recargar}>{t('reintentar')}</button>
      </div>
    )
  }
  if (!datos) return <p className="ps-detalle" role="status" style={{ margin: 'var(--space-3) 0 0' }}>{t('cargando')}</p>

  const { parcela, falta } = datos
  const cultivos = [...new Set(datos.cultivos.map((c) => nombreEspecie(c.especie)))].join(', ')
  const lotes = datos.lotes.map(nombreLote).join(', ')
  const ha = `${numero(parcela.hectareas, 1)} ha`
  const filas = [
    { clave: 'predio', titulo: parcela.nombre ?? t('perfil_mi_parcela'), detalle: ha, a: '/terreno/parcelas', boton: 'configurar_cambiar' },
    { clave: 'cultivos', titulo: t('nav_cultivos'), detalle: cultivos || t('onb_tengo_ninguno'), a: cultivos ? '/cultivo' : '/onboarding/tengo', boton: cultivos ? 'configurar_cambiar' : 'onb_tengo_agregar' },
    { clave: 'animales', titulo: t('nav_animales'), detalle: lotes || t('onb_tengo_ninguno'), a: lotes ? '/ganado' : '/onboarding/tengo', boton: lotes ? 'configurar_cambiar' : 'onb_tengo_agregar' },
    { clave: 'potreros', titulo: t('campo_vista_potreros'), detalle: datos.potreros ? t(datos.potreros === 1 ? 'configurar_potrero_uno' : 'configurar_potreros_n', { n: datos.potreros }) : t(falta.includes('potreros') ? 'configurar_falta_potreros' : 'onb_tengo_ninguno'), a: datos.potreros ? '/campo?vista=potreros' : '/campo/potrero/nuevo', boton: datos.potreros ? 'configurar_cambiar' : 'configurar_dibujar' },
    { clave: 'suelo', titulo: t('terreno_suelo'), detalle: datos.sueloRespondidas ? t('configurar_suelo_n', { n: datos.sueloRespondidas, total: PREGUNTAS_SUELO.length }) : t('configurar_falta_suelo'), a: '/cultivo#suelo', boton: datos.sueloRespondidas ? 'configurar_cambiar' : 'configurar_responder' },
    { clave: 'agua', titulo: t('configurar_agua'), detalle: t(datos.aguaLista ? 'configurar_agua_lista' : datos.cultivos.length ? 'configurar_falta_agua' : 'configurar_agua_sin_cultivo'), a: '/terreno/agua', boton: datos.aguaLista ? 'configurar_cambiar' : datos.cultivos.length ? 'configurar_completar' : null },
  ]
  return (
    <ul className="ps-filas">
      {filas.map((f) => (
        <Fila key={f.clave} titulo={f.titulo} detalle={f.detalle}>
          {f.boton ? <Link to={f.a} className="ps-btn-secundario" aria-label={`${t(f.boton)}: ${f.titulo}`}>{t(f.boton)}</Link> : null}
        </Fila>
      ))}
    </ul>
  )
}

function TuCuenta() {
  const { t } = useI18n()
  const { cerrarSesion } = useAuth()
  const navigate = useNavigate()
  const [borrando, setBorrando] = useState(false)
  const [errorBorrado, setErrorBorrado] = useState<string | null>(null)

  // Primero se borra en el servidor; solo si eso resulta se limpia el teléfono. Si falla, nada se toca y se avisa:
  // borrar solo el teléfono dejaría los datos en el servidor sin forma de volver a ellos.
  async function borrar() {
    if (!confirm(t('perfil_confirmar_borrado'))) return
    setBorrando(true)
    setErrorBorrado(null)
    try {
      await borrarCuenta()
    } catch (err) {
      setErrorBorrado(mensajeDeError(err, t('perfil_error_borrado')))
      setBorrando(false)
      return
    }
    cerrarSesion()
    navigate('/')
  }

  // Sin cuenta con contraseña, cerrar sesión es abandonar la cuenta de este teléfono: no hay cómo volver a entrar.
  function cerrar() {
    if (!confirm(t('perfil_confirmar_cerrar'))) return
    cerrarSesion()
    navigate('/')
  }

  return (
    <Seccion id="tu-cuenta" titulo={t('configurar_cuenta')}>
      <ul className="ps-filas">
        <Fila titulo={t('ayuda_idioma')}><LangSwitch /></Fila>
        <Fila titulo={t('ayuda_fuentes')} detalle={t('ayuda_fuentes_det')}>
          <Link to="/fuentes" className="ps-btn-secundario" aria-label={`${t('tareas_ver')}: ${t('ayuda_fuentes')}`}>{t('tareas_ver')}</Link>
        </Fila>
        <Fila titulo={t('perfil_cerrar_sesion')} detalle={t('configurar_cerrar_det')}>
          <button type="button" className="ps-btn-secundario" aria-label={t('perfil_cerrar_sesion')} onClick={cerrar}>{t('configurar_cerrar')}</button>
        </Fila>
        <Fila titulo={t('perfil_borrar_datos')} detalle={t('configurar_borrar_det')}>
          <button type="button" className="ps-btn-secundario" aria-label={t('perfil_borrar_datos')} disabled={borrando} onClick={borrar} style={{ color: 'var(--riesgo-texto)', background: 'var(--riesgo-fondo)' }}>{borrando ? '…' : t('configurar_borrar')}</button>
        </Fila>
      </ul>
      {errorBorrado ? <Aviso tono="error" style={{ margin: 'var(--space-3) 0 0' }}>{errorBorrado}</Aviso> : null}
    </Seccion>
  )
}
