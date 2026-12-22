import type { AlertaGanado } from '../../lib/api'
import { diasEntre, fechaCorta, numero } from '../../lib/formato'
import { useI18n } from '../../i18n'

// Cuánta más energía piden los animales cada día, por frío o por esquila reciente. Un día sin nada extra queda con una
// marca baja. Si ningún día pide más, no se dibuja.
export function BarrasEnergia({ alertas, dias }: { alertas: AlertaGanado[]; dias: string[] }) {
  const { t } = useI18n()
  const valores = dias.map((dia) => {
    const delDia = alertas
      .filter((a) => a.tipo !== 'calor' && a.primer_dia <= dia && a.ultimo_dia >= dia)
      // Lo guardado por una versión anterior no trae el valor de cada día: queda el máximo del tramo.
      .map((a) => (a.valores ? a.valores[diasEntre(a.primer_dia, dia)] : a.valor) ?? 0)
    return Math.max(0, ...delDia)
  })
  const maximo = Math.max(...valores)
  if (!(maximo > 0)) return null
  return (
    <section aria-labelledby="energia-titulo" className="ps-pad-16" style={{ marginTop: 'var(--sep-seccion)' }}>
      <h2 id="energia-titulo" className="ps-h2">{t('ganado_energia_dia')}</h2>
      <ol className="ps-barras-dia" style={{ ['--columnas' as string]: dias.length }}>
        {dias.map((dia, i) => (
          <li key={dia} className={valores[i] > 0 ? 'con-valor' : undefined} aria-label={`${fechaCorta(dia)}: ${numero(valores[i])}%`}>
            {valores[i] > 0 ? <span>{numero(valores[i])}%</span> : null}
            <i style={{ ['--parte' as string]: valores[i] / maximo }} />
            <span>{Number(dia.slice(8))}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}
