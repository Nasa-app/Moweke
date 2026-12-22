import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { I18nProvider } from './i18n'
import { AuthProvider } from './state/AuthContext'
import { PredioProvider } from './state/PredioContext'
import { RutaPrivada } from './components/RutaPrivada'
import { AnuncioDeRuta, SaltarAlContenido } from './components/AnuncioDeRuta'
import { AvisosProvider } from './components/Avisos'
import { BottomNav } from './components/BottomNav'
import { IdiomaArriba } from './components/LangSwitch'
import { EstadoConexion } from './components/EstadoConexion'
import { ErrorBoundary } from './components/ErrorBoundary'
import { PantallaCargando } from './components/PantallaCargando'

import Portada from './pages/Portada'
const Sesion = lazy(() => import('./pages/Sesion'))
const Explorar = lazy(() => import('./pages/Explorar'))
const OnbPotencial = lazy(() => import('./pages/onboarding/OnbPotencial'))
const OnbTengo = lazy(() => import('./pages/onboarding/OnbTengo'))
const OnbAntes = lazy(() => import('./pages/onboarding/OnbAntes'))
const Configurar = lazy(() => import('./pages/Configurar'))
const Rotacion = lazy(() => import('./pages/Rotacion'))
const Etapas = lazy(() => import('./pages/Etapas'))
const Campo = lazy(() => import('./pages/Campo'))
const Potrero = lazy(() => import('./pages/Potrero'))
const PotreroNuevo = lazy(() => import('./pages/PotreroNuevo'))
const Planificar = lazy(() => import('./pages/Planificar'))
const Perimetro = lazy(() => import('./pages/Perimetro'))
const Parcelas = lazy(() => import('./pages/Parcelas'))
const Preparando = lazy(() => import('./pages/Preparando'))
const AguaPredio = lazy(() => import('./pages/AguaPredio'))
const SolViento = lazy(() => import('./pages/SolViento'))
const Especies = lazy(() => import('./pages/Especies'))
const Analisis = lazy(() => import('./pages/Analisis'))
const Historial = lazy(() => import('./pages/Historial'))
const Inicio = lazy(() => import('./pages/Inicio'))
const Main = lazy(() => import('./pages/Main'))
const Reportar = lazy(() => import('./pages/Reportar'))
const Observacion = lazy(() => import('./pages/Observacion'))
const Confirmacion = lazy(() => import('./pages/Confirmacion'))
const Alertas = lazy(() => import('./pages/Alertas'))
const Clima = lazy(() => import('./pages/Clima'))
const Fuentes = lazy(() => import('./pages/Fuentes'))
const Ganado = lazy(() => import('./pages/Ganado'))
const InfraAgua = lazy(() => import('./pages/InfraAgua'))
const InfraEnergia = lazy(() => import('./pages/InfraEnergia'))
const InfraMateriales = lazy(() => import('./pages/InfraMateriales'))
const InfraCaminos = lazy(() => import('./pages/InfraCaminos'))
const InfraArboles = lazy(() => import('./pages/InfraArboles'))
const InfraSubterranea = lazy(() => import('./pages/InfraSubterranea'))
const InfraVigilancia = lazy(() => import('./pages/InfraVigilancia'))

function App() {
  return (
    <I18nProvider>
      <AuthProvider>
        <PredioProvider>
          <BrowserRouter>
            <AvisosProvider>
            <SaltarAlContenido />
            <AnuncioDeRuta />
            <IdiomaArriba />
            <EstadoConexion />
            <BottomNav />
            <ErrorBoundary>
            <Suspense fallback={<PantallaCargando />}>
            <Routes>
              <Route path="/" element={<Portada />} />
              <Route path="/sesion" element={<Sesion />} />
              <Route path="/explorar" element={<Explorar />} />

              {/* La entrada: dibujar el campo (/terreno/perimetro?desde=onboarding), su potencial, lo que ya hay en él y Hoy. */}
              <Route path="/onboarding/potencial" element={<RutaPrivada><OnbPotencial /></RutaPrivada>} />
              <Route path="/onboarding/tengo" element={<RutaPrivada><OnbTengo /></RutaPrivada>} />
              <Route path="/onboarding/antes" element={<RutaPrivada><OnbAntes /></RutaPrivada>} />
              {/* Direcciones de la entrada anterior. */}
              <Route path="/onboarding/predio" element={<Navigate to="/terreno/perimetro?desde=onboarding" replace />} />
              <Route path="/onboarding/meta" element={<Navigate to="/onboarding/tengo" replace />} />
              <Route path="/onboarding/cultivos" element={<Navigate to="/onboarding/tengo" replace />} />
              <Route path="/onboarding/listo" element={<Navigate to="/hoy" replace />} />

              <Route path="/configurar" element={<RutaPrivada><Configurar /></RutaPrivada>} />
              {/* Direcciones de antes: Cuenta y ayuda y el perfil se unieron en Configurar. */}
              <Route path="/perfil" element={<Navigate to="/configurar" replace />} />
              <Route path="/ayuda" element={<Navigate to="/configurar" replace />} />

              <Route path="/campo" element={<RutaPrivada><Campo /></RutaPrivada>} />
              <Route path="/campo/potrero/nuevo" element={<RutaPrivada><PotreroNuevo /></RutaPrivada>} />
              <Route path="/campo/potrero/:id" element={<RutaPrivada><Potrero /></RutaPrivada>} />
              <Route path="/planificar" element={<RutaPrivada><Planificar /></RutaPrivada>} />
              <Route path="/planificar/etapas" element={<RutaPrivada><Etapas /></RutaPrivada>} />
              <Route path="/planificar/rotacion" element={<RutaPrivada><Rotacion /></RutaPrivada>} />
              {/* Direcciones de antes: Tu terreno y el mapa por zonas se unieron en Mi campo; el índice de obras, en Planificar. */}
              <Route path="/terreno" element={<Navigate to="/campo" replace />} />
              <Route path="/terreno/parcelas" element={<RutaPrivada><Parcelas /></RutaPrivada>} />
              <Route path="/terreno/perimetro" element={<RutaPrivada><Perimetro /></RutaPrivada>} />
              <Route path="/terreno/preparando" element={<RutaPrivada><Preparando /></RutaPrivada>} />
              <Route path="/terreno/zonas" element={<Navigate to="/campo" replace />} />
              <Route path="/terreno/agua" element={<RutaPrivada><AguaPredio /></RutaPrivada>} />
              <Route path="/terreno/infra" element={<Navigate to="/planificar" replace />} />
              <Route path="/terreno/infra/agua" element={<RutaPrivada><InfraAgua /></RutaPrivada>} />
              <Route path="/terreno/infra/energia" element={<RutaPrivada><InfraEnergia /></RutaPrivada>} />
              <Route path="/terreno/infra/materiales" element={<RutaPrivada><InfraMateriales /></RutaPrivada>} />
              <Route path="/terreno/infra/caminos" element={<RutaPrivada><InfraCaminos /></RutaPrivada>} />
              <Route path="/terreno/infra/arboles" element={<RutaPrivada><InfraArboles /></RutaPrivada>} />
              <Route path="/terreno/infra/subterranea" element={<RutaPrivada><InfraSubterranea /></RutaPrivada>} />
              <Route path="/terreno/infra/vigilancia" element={<RutaPrivada><InfraVigilancia /></RutaPrivada>} />
              <Route path="/terreno/sol-viento" element={<RutaPrivada><SolViento /></RutaPrivada>} />
              <Route path="/especies" element={<RutaPrivada><Especies /></RutaPrivada>} />
              <Route path="/especies/analisis" element={<RutaPrivada><Analisis /></RutaPrivada>} />
              <Route path="/historial" element={<RutaPrivada><Historial /></RutaPrivada>} />

              <Route path="/hoy" element={<RutaPrivada><Inicio /></RutaPrivada>} />
              <Route path="/cultivo" element={<RutaPrivada><Main /></RutaPrivada>} />
              <Route path="/reportar" element={<RutaPrivada><Reportar /></RutaPrivada>} />
              <Route path="/reportar/observacion" element={<RutaPrivada><Observacion /></RutaPrivada>} />
              <Route path="/reportar/confirmacion" element={<RutaPrivada><Confirmacion /></RutaPrivada>} />
              <Route path="/alertas" element={<RutaPrivada><Alertas /></RutaPrivada>} />
              <Route path="/clima" element={<RutaPrivada><Clima /></RutaPrivada>} />
              <Route path="/fuentes" element={<RutaPrivada><Fuentes /></RutaPrivada>} />
              <Route path="/ganado" element={<RutaPrivada><Ganado /></RutaPrivada>} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            </Suspense>
            </ErrorBoundary>
            </AvisosProvider>
          </BrowserRouter>
        </PredioProvider>
      </AuthProvider>
    </I18nProvider>
  )
}

export default App
