import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { Aviso, type TonoAviso } from './Aviso'
import { rutaSinMenu } from '../lib/rutas'
import { ContextoAvisos } from '../state/useAvisos'
import { useI18n } from '../i18n'

// Avisos emergentes para confirmar algo que el usuario acaba de hacer ("Lote agregado"). No roban el foco, se anuncian
// con cortesía (aria-live="polite") y se van solos a los 5 s; también se pueden cerrar. Los errores no van aquí: se
// quedan en la pantalla, junto a lo que falló, hasta que se resuelvan.
const DURACION_MS = 5000
const MAXIMO = 3

type Emergente = { id: number; tono: TonoAviso; texto: string }

function Item({ aviso, cerrar }: { aviso: Emergente; cerrar: (id: number) => void }) {
  useEffect(() => {
    const reloj = setTimeout(() => cerrar(aviso.id), DURACION_MS)
    return () => clearTimeout(reloj)
  }, [aviso.id, cerrar])
  return (
    <Aviso tono={aviso.tono} rol="ninguno" onCerrar={() => cerrar(aviso.id)}>
      {aviso.texto}
    </Aviso>
  )
}

export function AvisosProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  const { pathname } = useLocation()
  const [lista, setLista] = useState<Emergente[]>([])
  const siguiente = useRef(1)

  const cerrar = useCallback((id: number) => setLista((l) => l.filter((a) => a.id !== id)), [])
  const avisar = useCallback((texto: string, tono: Exclude<TonoAviso, 'error'> = 'exito') => {
    setLista((l) => [...l, { id: siguiente.current++, tono, texto }].slice(-MAXIMO))
  }, [])
  const valor = useMemo(() => avisar, [avisar])

  return (
    <ContextoAvisos.Provider value={valor}>
      {children}
      <div className={`ps-avisos ${rutaSinMenu(pathname) ? 'ps-avisos--sin-menu' : ''}`} aria-live="polite" aria-label={t('avisos_aria')} role="region">
        {lista.map((a) => (
          <Item key={a.id} aviso={a} cerrar={cerrar} />
        ))}
      </div>
    </ContextoAvisos.Provider>
  )
}
