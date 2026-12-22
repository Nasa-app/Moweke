import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Screen, BarraSuperior, Titulo } from '../components/Screen'
import { Chip, type TonoChip } from '../components/Chip'
import { TiraDias, type FilaTira, type TonoDia } from '../components/grafico/TiraDias'
import { IconoIncendio } from '../components/icons'
import { useSeguimiento } from '../state/useSeguimiento'
import { alertasClimaParcela, verParcela, type AlertasClima, type EventoDano, type ParcelaDetalle } from '../lib/api'
import { diasDesde, diasEntre, fechaCorta, nombreClave, nombreEfecto, nombreEspecie, nombreFase, nombreHorizonte, numero, textoAlertaClima } from '../lib/formato'
import { momentoEvento, type MomentoEvento } from '../lib/alertas'
import { useI18n } from '../i18n'

const TONO: Record<MomentoEvento, TonoChip> = { en_curso: 'riesgo', observado: 'neutro', pronostico: 'precaucion', estimado: 'neutro' }
const ORDEN: MomentoEvento[] = ['en_curso', 'pronostico', 'observado', 'estimado']
function TarjetaEvento({ evento, momento }: { evento: EventoDano; momento: MomentoEvento }) {
  const { t } = useI18n()
  const unDia = evento.primer_dia === evento.ultimo_dia
  return (
    <article className="ps-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--space-2)' }}>
        <h3 style={{ margin: 0, fontWeight: 'var(--fw-fuerte)', fontSize: 'var(--fs-xl)' }}>{nombreClave(evento.peligro)}</h3>
        <Chip tono={TONO[momento]}>{nombreHorizonte(momento)}</Chip>
      </div>
      <span style={{ fontSize: 'var(--fs-md)', fontWeight: 'var(--fw-medio)' }}>{nombreEfecto(evento.efecto)}</span>
      <span className="ps-detalle">
        {unDia ? t('alertas_el_dia', { fecha: fechaCorta(evento.primer_dia) }) : t('alertas_del_al', { desde: fechaCorta(evento.primer_dia), hasta: fechaCorta(evento.ultimo_dia) })} · {nombreFase(evento.fase).toLowerCase()}
      </span>
    </article>
  )
}

export default function Alertas() {
  const { t } = useI18n()
  const { idParcela, activo, fenologia, aviso, cargando } = useSeguimiento()
  const [parcela, setParcela] = useState<ParcelaDetalle | null>(null)
  const [clima, setClima] = useState<AlertasClima | null>(null)
  const [climaFalla, setClimaFalla] = useState(false)

  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    verParcela(idParcela)
      .then((p) => vigente && setParcela(p))
      .catch(() => vigente && setParcela(null))
    return () => {
      vigente = false
    }
  }, [idParcela])

  useEffect(() => {
    if (!idParcela) return
    let vigente = true
    alertasClimaParcela(idParcela)
      .then((a) => vigente && setClima(a))
      .catch(() => vigente && setClimaFalla(true))
    return () => {
      vigente = false
    }
  }, [idParcela])

  const diasTira = clima?.hay_datos ? diasDesde(clima.hoy, Math.min(Math.max(diasEntre(clima.hoy, clima.hasta ?? clima.hoy) + 1, 1), 16)) : []
  const filasTira: FilaTira[] = []
  for (const tipo of ['helada', 'calor', 'lluvia_fuerte', 'calentamiento_brusco', 'enfriamiento_brusco'] as const) {
    const delTipo = (clima?.alertas ?? []).filter((a) => a.tipo === tipo)
    if (!delTipo.length) continue
    filasTira.push({
      clave: tipo,
      etiqueta: t(`alerta_clima_${tipo}`),
      resumen: delTipo.map((a) => (a.primer_dia === a.ultimo_dia ? t('alertas_el_dia', { fecha: fechaCorta(a.primer_dia) }) : t('alertas_del_al', { desde: fechaCorta(a.primer_dia), hasta: fechaCorta(a.ultimo_dia) }))).join('; '),
      celdas: diasTira.map<TonoDia | null>((dia) => {
        const delDia = delTipo.filter((a) => a.primer_dia <= dia && a.ultimo_dia >= dia)
        return delDia.length ? (delDia.some((a) => a.fuerte) ? 'fuerte' : 'aviso') : null
      }),
    })
  }
  const incendios = parcela?.incendios_cercanos
  const focos = [...(incendios?.dias_con_focos ?? [])].reverse()
  const eventos = (fenologia?.fases ?? []).flatMap((f) => f.eventos)

  return (
    <Screen>
      <BarraSuperior volverA="/hoy" />
      <Titulo>{t('alertas_titulo')}</Titulo>

      <h2 className="ps-h2" style={{ margin: 'var(--space-4) var(--space-4) 0' }}>{t('alertas_emergencias')}</h2>
      <div className="ps-pad-16" style={{ marginTop: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        {focos.length ? (
          focos.slice(0, 5).map((dia) => (
            <article key={dia.fecha} className="ps-card" style={{ boxShadow: '0 0 0 3px var(--riesgo-texto), var(--sombra-1)', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--space-2)' }}>
                <h3 style={{ margin: 0, fontWeight: 'var(--fw-fuerte)', fontSize: 'var(--fs-xl)' }}>{t('alertas_foco_titulo')}</h3>
                <Chip tono="riesgo">{fechaCorta(dia.fecha)}</Chip>
              </div>
              <span style={{ fontSize: 'var(--fs-md)', fontWeight: 'var(--fw-medio)' }}>
                {t(dia.focos === 1 ? 'alertas_focos_uno' : 'alertas_focos_otros', { n: dia.focos })}
                {dia.distancia_min_km !== null ? t('alertas_la_mas_cercana', { km: numero(dia.distancia_min_km, 1) }) : ''}
              </span>
              <span className="ps-nota">{t('alertas_foco_nota')}</span>
              <a href="tel:132" style={{ minHeight: 48, borderRadius: 14, border: '2px solid var(--riesgo-texto)', color: 'var(--riesgo-texto)', textDecoration: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--fs-md)', fontWeight: 'var(--fw-fuerte)' }}>
                {t('inicio_bomberos')}
              </a>
            </article>
          ))
        ) : (
          <div className="ps-card-plana" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <IconoIncendio stroke="var(--favorable-texto)" />
            <span style={{ flex: 1, fontSize: 'var(--fs-md)', fontWeight: 'var(--fw-medio)' }}>
              {!idParcela
                ? t('alertas_marca_parcela')
                : !incendios
                  ? t('cargando')
                  : incendios.revisado
                    ? t('alertas_sin_focos', { km: numero(incendios.radio_km), desde: fechaCorta(incendios.revisado[0]), hasta: fechaCorta(incendios.revisado[1]) })
                    : t('alertas_focos_sin_revisar')}
            </span>
          </div>
        )}
      </div>

      <h2 className="ps-h2" style={{ margin: 'var(--sep-seccion) var(--space-4) 0' }}>{t('alertas_clima_titulo')}</h2>
      <div className="ps-pad-16" style={{ marginTop: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        {!idParcela ? <p className="ps-nota" style={{ margin: 0 }}>{t('alertas_marca_parcela')}</p> : null}
        {filasTira.length ? (
          <div className="ps-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            <span className="ps-contexto">{t('alertas_tira_titulo')}</span>
            <TiraDias dias={diasTira} filas={filasTira} />
            <span className="ps-nota">{t('alertas_tira_leyenda')}</span>
          </div>
        ) : null}
        {clima?.alertas.map((a) => {
          const { titulo, cifra } = textoAlertaClima(a)
          return (
            <article key={`${a.tipo}-${a.primer_dia}`} className="ps-card" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--space-2)' }}>
                <h3 style={{ margin: 0, fontWeight: 'var(--fw-fuerte)', fontSize: 'var(--fs-xl)' }}>{titulo}</h3>
                <Chip tono={a.fuerte ? 'riesgo' : 'precaucion'}>{nombreHorizonte(a.horizonte)}</Chip>
              </div>
              <span style={{ fontSize: 'var(--fs-md)', fontWeight: 'var(--fw-medio)' }}>{cifra}</span>
              <span className="ps-detalle">
                {a.primer_dia === a.ultimo_dia ? t('alertas_el_dia', { fecha: fechaCorta(a.primer_dia) }) : t('alertas_del_al', { desde: fechaCorta(a.primer_dia), hasta: fechaCorta(a.ultimo_dia) })}
              </span>
            </article>
          )
        })}
        {clima?.hay_datos && clima.alertas.length === 0 ? (
          <div className="ps-card-plana" style={{ fontSize: 'var(--fs-md)', fontWeight: 'var(--fw-medio)' }}>
            {t('explorar_alertas_ninguna', { fecha: fechaCorta(clima.hasta ?? clima.hoy) })}
          </div>
        ) : null}
        {clima?.umbrales ? (
          <p className="ps-nota" style={{ margin: 0 }}>
            {t(clima.umbrales.origen === 'local' ? 'alertas_umbrales_local' : 'alertas_umbrales_defecto', { calor: numero(clima.umbrales.calor_c), lluvia: numero(clima.umbrales.lluvia_fuerte_mm), anios: clima.umbrales.anios })}
          </p>
        ) : null}
        {clima && !clima.hay_datos ? <p className="ps-nota" style={{ margin: 0 }}>{t('explorar_alertas_sin_datos')}</p> : null}
        {climaFalla ? <p className="ps-nota" style={{ margin: 0 }}>{t('explorar_alertas_fallo')}</p> : null}
        {idParcela && !clima && !climaFalla ? <p className="ps-nota" style={{ margin: 0 }}>{t('cargando')}</p> : null}
      </div>

      <h2 className="ps-h2" style={{ margin: 'var(--sep-seccion) var(--space-4) 0' }}>
        {t('alertas_cultivo')}
        {activo ? ` · ${nombreEspecie(activo.especie)}` : ''}
      </h2>
      <div className="ps-pad-16" style={{ marginTop: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        {cargando ? <p className="ps-nota" style={{ margin: 0 }}>{t('cargando')}</p> : null}
        {!activo && !cargando ? (
          <p className="ps-cuerpo" style={{ margin: 0 }}>
            {t('alertas_sin_cultivos')} <Link to="/cultivo">{t('inicio_agrega_sembraste')}</Link>.
          </p>
        ) : null}
        {aviso ? <p className="ps-cuerpo" style={{ margin: 0 }}>{aviso}</p> : null}
        {fenologia && eventos.length === 0 ? (
          <div className="ps-card-plana" style={{ fontSize: 'var(--fs-md)', fontWeight: 'var(--fw-medio)' }}>
            {t('alertas_sin_danos', { fecha: fechaCorta(fenologia.horizontes.pronostico_hasta) })}
          </div>
        ) : null}
        {ORDEN.map((momento) => {
          const delMomento = eventos.filter((e) => momentoEvento(e, fenologia!.hoy) === momento)
          if (!delMomento.length) return null
          return (
            <section key={momento} aria-label={t(`alertas_horizonte_${momento}`)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
              <h3 className="ps-contexto" style={{ margin: 'var(--space-1) 0 0' }}>{t(`alertas_horizonte_${momento}`)}</h3>
              {delMomento.map((evento) => (
                <TarjetaEvento key={`${evento.fase}-${evento.peligro}-${evento.efecto}-${evento.primer_dia}`} evento={evento} momento={momento} />
              ))}
            </section>
          )
        })}
      </div>

      <p className="ps-pad ps-nota" style={{ margin: 'auto 0 0', padding: '16px 16px 32px 16px' }}>
        {t('alertas_nota_final')}
      </p>
    </Screen>
  )
}
