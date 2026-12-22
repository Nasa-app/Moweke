import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Screen, BarraSuperior, Titulo } from '../components/Screen'
import { Paso } from '../components/Paso'
import { MapaDibujo } from '../components/Mapa'
import { aPoligono, hectareasDe, type Punto } from '../lib/geometria'
import { crearParcela, mensajeDeError } from '../lib/api'
import { numero } from '../lib/formato'
import { paisDelNavegador, vistaDePais } from '../lib/paises'
import { usePredio } from '../state/PredioContext'
import { useI18n } from '../i18n'
import { Desplegable } from '../components/TablaDatos'
import { Aviso } from '../components/Aviso'
import { CasillaAcepto, ID_CASILLA_ACEPTO } from '../components/CasillaAcepto'
import { leerBorrador } from '../lib/comunas'

// Los mismos límites que valida POST /api/parcelas.
const HECTAREAS_MIN = 0.05
const HECTAREAS_MAX = 1000
// Zoom con el que se ve un predio (se usa con la ubicación del dispositivo).
const ZOOM_PARCELA = 18

interface Vista {
  centro: Punto
  zoom: number
}

// Sin ubicación el mapa abre en el país del idioma del navegador (o en el mundo si no se sabe cuál): no se supone un país
// fijo ni se reusa el lugar de un predio anterior.
const VISTA_MUNDO: Vista = { centro: [20, 0], zoom: 2 }
const VISTA_INICIAL: Vista = vistaDePais(paisDelNavegador()) ?? VISTA_MUNDO

function claveBloqueo(): string {
  const ua = navigator.userAgent
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'perimetro_gps_bloqueado_ios'
  if (/Android/.test(ua)) return 'perimetro_gps_bloqueado_android'
  return 'perimetro_gps_bloqueado'
}

export default function Perimetro() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const enOnboarding = params.get('desde') === 'onboarding'
  const { idParcela, setParcelaActiva, setCultivoActivo } = usePredio()
  const [elegida, setVista] = useState<Vista | null>(null)
  const vista = elegida ?? VISTA_INICIAL
  const [esquinas, setEsquinas] = useState<Punto[]>([])
  const [nombre, setNombre] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [errorGps, setErrorGps] = useState<string | null>(null)
  const [buscando, setBuscando] = useState(false)

  // A esta pantalla se llega también sin pasar por el registro: si el permiso no está dado, se pide aquí.
  const [pedirPermiso] = useState(() => !leerBorrador().acepto)
  const [acepto, setAcepto] = useState(!pedirPermiso)
  const [faltaPermiso, setFaltaPermiso] = useState(false)

  const hectareas = hectareasDe(esquinas)
  const medidaValida = hectareas >= HECTAREAS_MIN && hectareas <= HECTAREAS_MAX
  const listo = esquinas.length >= 3 && medidaValida

  function pedirUbicacion() {
    if (!('geolocation' in navigator)) {
      setErrorGps(t('perimetro_sin_gps'))
      return
    }
    setBuscando(true)
    setErrorGps(null)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setBuscando(false)
        setVista({ centro: [pos.coords.latitude, pos.coords.longitude], zoom: ZOOM_PARCELA })
      },
      (fallo) => {
        setBuscando(false)
        if (fallo.code === fallo.PERMISSION_DENIED) setErrorGps(t(claveBloqueo()))
        else if (fallo.code === fallo.POSITION_UNAVAILABLE) setErrorGps(t('perimetro_gps_apagada'))
        else setErrorGps(t('perimetro_gps_fallo'))
      },
      { timeout: 15000, maximumAge: 300000, enableHighAccuracy: true },
    )
  }

  // Si el permiso ya estaba dado el mapa abre solo en la ubicación. Si no, el navegador solo muestra su aviso tras un
  // toque (Safari y varios móviles ignoran el pedido al abrir la pantalla): por eso el botón de arriba del mapa.
  useEffect(() => {
    if (!('permissions' in navigator)) return
    let vigente = true
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((estado) => vigente && estado.state === 'granted' && pedirUbicacion())
      .catch(() => undefined)
    return () => {
      vigente = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function analizar() {
    if (!acepto) {
      setFaltaPermiso(true)
      document.getElementById(ID_CASILLA_ACEPTO)?.focus()
      return
    }
    setEnviando(true)
    setError(null)
    try {
      const parcela = await crearParcela(aPoligono(esquinas), nombre)
      setParcelaActiva(parcela.id)
      setCultivoActivo(null)
      navigate(enOnboarding ? '/onboarding/potencial' : '/terreno/preparando')
    } catch (err) {
      setError(mensajeDeError(err, t('perimetro_error_guardar')))
    } finally {
      setEnviando(false)
    }
  }

  return (
    <Screen>
      <BarraSuperior volverA={enOnboarding ? '/' : idParcela ? '/campo' : '/hoy'} />
      {enOnboarding ? <Paso n={1} /> : null}
      <Titulo sub={t('perimetro_sub')}>
        {t('perimetro_titulo')}
      </Titulo>

      {elegida ? null : (
        <div className="ps-pad-16" style={{ marginTop: 'var(--space-3)' }}>
          <button type="button" onClick={pedirUbicacion} disabled={buscando} className={esquinas.length ? 'ps-btn-secundario' : 'ps-btn'} style={{ width: '100%' }}>
            {buscando ? t('cargando') : t('perimetro_usar_ubicacion')}
          </button>
        </div>
      )}
      {errorGps ? (
        <div className="ps-pad-16" style={{ margin: 'var(--space-2) 0 0' }}>
<Aviso tono="error">{errorGps}</Aviso>
</div>
      ) : null}

      <div className="ps-pad-16" style={{ marginTop: elegida ? 14 : 8, position: 'relative' }}>
        <MapaDibujo centro={vista.centro} zoom={vista.zoom} esquinas={esquinas} onCambio={setEsquinas} />
      </div>

      <div className="ps-pad-16" style={{ marginTop: 'var(--space-3)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', color: 'var(--texto-tenue)' }}>
            {esquinas.length === 1 ? t('perimetro_esquina_una') : t('perimetro_esquinas', { n: esquinas.length })}
          </span>
          <span style={{ fontSize: esquinas.length >= 3 ? 'var(--fs-2xl)' : 'var(--fs-lg)', fontWeight: 'var(--fw-titulo)', lineHeight: 1.2 }}>
            {esquinas.length >= 3 ? `≈ ${numero(hectareas, 2)} ha` : t('perimetro_toca_esquinas')}
          </span>
        </div>
        <span style={{ display: 'flex', gap: 8 }}>
          <button type="button" onClick={() => setEsquinas(esquinas.slice(0, -1))} disabled={esquinas.length === 0} className="ps-btn-secundario" style={{ padding: '0 14px', minHeight: 52 }}>
            {t('deshacer')}
          </button>
          <button type="button" onClick={() => setEsquinas([])} disabled={esquinas.length === 0} className="ps-btn-secundario" style={{ padding: '0 14px', minHeight: 52 }}>
            {t('perimetro_borrar')}
          </button>
        </span>
      </div>

      {esquinas.length >= 3 && !medidaValida ? (
        <p className="ps-pad-16 ps-lectura" role="status" style={{ margin: 'var(--space-2) 0 0' }}>
          {t('perimetro_medida', { min: numero(HECTAREAS_MIN, 2), max: numero(HECTAREAS_MAX) })}
        </p>
      ) : null}
      {error ? (
        <div className="ps-pad-16" style={{ margin: 'var(--space-2) 0 0' }}>
<Aviso tono="error">{error}</Aviso>
</div>
      ) : null}

      <label className="ps-pad-16" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', marginTop: 'var(--space-3)' }}>
        <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 'var(--fw-medio)', padding: '0 4px' }}>{t('perimetro_nombre')}</span>
        <input
          type="text"
          value={nombre}
          maxLength={60}
          placeholder={t('terreno_nombre_ejemplo')}
          onChange={(e) => setNombre(e.target.value)}
          style={{ minHeight: 52, padding: '0 14px', borderRadius: 16, border: '2px solid var(--borde-control)', background: 'var(--blanco)', color: 'var(--carbon)', font: "var(--fw-fuerte) var(--fs-lg) var(--font-texto)" }}
        />
      </label>

      {pedirPermiso ? (
        <div className="ps-pad-16" style={{ marginTop: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
          <p className="ps-lectura" style={{ margin: 0 }}>{t('onb_priv_corta')}</p>
          <Desplegable titulo={t('onb_priv_titulo')}>
            <span className="ps-cuerpo">{t('onb_priv_uso')}</span>
            <span className="ps-cuerpo">{t('onb_priv_nombre')} {t('onb_priv_borrar')}</span>
          </Desplegable>
          <CasillaAcepto acepto={acepto} falta={faltaPermiso} onCambio={(valor) => { setAcepto(valor); setFaltaPermiso(false) }} />
        </div>
      ) : null}

      <div style={{ marginTop: 'auto', padding: '16px 16px 32px 16px' }}>
        <button type="button" onClick={analizar} disabled={enviando || !listo} className="ps-btn">
          {enviando ? t('cargando') : t(enOnboarding ? 'perimetro_ver_potencial' : 'perimetro_analizar')}
        </button>
      </div>
    </Screen>
  )
}
