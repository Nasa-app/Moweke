import { useEffect, useState } from 'react'
import { listarCultivos, listarLotes, listarPotreros, type Cultivo, type Lote, type Potrero, type UsoPotrero as Uso } from '../lib/api'
import { fechaCorta, nombreEspecie } from '../lib/formato'
import { nombreLote, nombrePotrero } from '../lib/potreros'
import { useI18n } from '../i18n'

const NADA: Uso = { id_cultivo: null, id_lote: null }

// Qué hay en un potrero: uno de los cultivos del predio, uno de sus lotes o nada. Si los animales ya están en otro, avisa
// de dónde se mueven. `idPotrero` es el que se edita, para no decir que se mueven de donde ya están.
export function UsoPotrero({ idParcela, idPotrero, valor, onCambio }: { idParcela: number; idPotrero?: number; valor: Uso; onCambio: (uso: Uso) => void }) {
  const { t } = useI18n()
  const [cultivos, setCultivos] = useState<Cultivo[]>([])
  const [lotes, setLotes] = useState<Lote[]>([])
  const [potreros, setPotreros] = useState<Potrero[]>([])

  useEffect(() => {
    let vigente = true
    listarCultivos(idParcela).then((r) => vigente && setCultivos(r.cultivos)).catch(() => undefined)
    listarLotes(idParcela).then((r) => vigente && setLotes(r.lotes)).catch(() => undefined)
    listarPotreros(idParcela).then((r) => vigente && setPotreros(r.potreros)).catch(() => undefined)
    return () => {
      vigente = false
    }
  }, [idParcela])

  const repetida = (c: Cultivo) => cultivos.filter((o) => o.especie === c.especie).length > 1
  const opciones: { clave: string; texto: string; uso: Uso }[] = [
    ...cultivos.map((c) => ({ clave: `c${c.id}`, texto: `${nombreEspecie(c.especie)}${repetida(c) ? ` · ${fechaCorta(c.fecha_siembra)}` : ''}`, uso: { ...NADA, id_cultivo: c.id } })),
    ...lotes.map((l) => ({ clave: `l${l.id}`, texto: nombreLote(l), uso: { ...NADA, id_lote: l.id } })),
    { clave: 'nada', texto: t('potrero_nada'), uso: NADA },
  ]
  const desde = valor.id_lote === null ? undefined : potreros.find((p) => p.lote?.id === valor.id_lote && p.id !== idPotrero)

  return (
    <fieldset style={{ border: 'none', padding: 0, margin: 0, minWidth: 0 }}>
      <legend className="ps-h2" style={{ padding: 0, marginBottom: 'var(--space-2)' }}>{t('potrero_que_hay')}</legend>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
        {opciones.map((o) => {
          const activa = o.uso.id_cultivo === valor.id_cultivo && o.uso.id_lote === valor.id_lote
          return (
            <label key={o.clave} className={`ps-pill ${activa ? 'activo' : ''}`} style={{ padding: '0 var(--space-4)' }}>
              <input type="radio" name="uso-potrero" checked={activa} onChange={() => onCambio(o.uso)} className="visually-hidden" />
              {o.texto}
            </label>
          )
        })}
      </div>
      {desde ? <p className="ps-contexto" role="status" style={{ margin: 'var(--space-2) 0 0' }}>{t('potrero_se_mueven', { nombre: nombreEnLista(desde, potreros) })}</p> : null}
    </fieldset>
  )
}

// El potrero del que salen los animales se llama como ellos si no tiene nombre propio: entonces se dice su número.
const nombreEnLista = (p: Potrero, todos: Potrero[]) => nombrePotrero({ ...p, lote: null }, todos)
