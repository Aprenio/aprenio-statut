/* =====================================================================
   ÉTAT DES SERVICES, avec les pièces de Dice UI (demande du 25/12/2026 : les mêmes que la
   plateforme) : un bandeau dit d'abord si tout va bien (Banner), trois chiffres résument la période (Stat), puis
   chaque service avec sa pastille (Status) et sa disponibilité jour par jour sur 90 jours (une barre par jour, de J-89 à
   aujourd'hui ; 60 ou 30 jours quand la rangée est étroite), l'historique des incidents en frise (Timeline) et la
   disponibilité mois par mois, repliée : elle s'ouvre d'un clic sur son titre.
   Infobulle au survol, au toucher ou au clavier : la date, la disponibilité du jour et ses incidents (titre et durée).
   Les données se mettent à jour toutes les 30 secondes sans recharger la page (useStatut) ; elles viennent d'un
   « chargeur » : chargeurApi() pour GET /api/status, chargeurDemo() pour des données fictives.
   Accessibilité : une seule tabulation par rangée de barres (flèches, Origine, Fin, Page précédente et suivante),
   chaque barre se lit en entier, les changements d'état sont annoncés, l'historique des incidents existe en texte,
   les états ont un texte en couleur contrastée (AA), les animations respectent « réduire les animations ».
   ===================================================================== */
import { cn } from 'cn'
import { Activity, CalendarCheck, ChevronRight, CircleCheck, CircleX, Hourglass, RefreshCw, TriangleAlert, Wrench, type LucideIcon } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { Etat, type Ton } from '@/components/etat'
import { LogoAprenio } from '@/components/logo'
import { Banner, BannerContent, BannerDescription, BannerIcon, BannerTitle } from '@/components/ui/banner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { RelativeTimeCard } from '@/components/ui/relative-time-card'
import { Skeleton } from '@/components/ui/skeleton'
import { Stat, StatDescription, StatIndicator, StatLabel, StatValue } from '@/components/ui/stat'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Timeline, TimelineConnector, TimelineContent, TimelineDescription, TimelineDot, TimelineHeader, TimelineItem, TimelineTime, TimelineTitle } from '@/components/ui/timeline'
import type { Chargeur } from './api'
import {
  ECART_BARRES,
  INTERVALLE_MS,
  LIBELLE_ETAT,
  LIBELLE_NIVEAU,
  NB_JOURS,
  chiffresPeriode,
  dateLocale,
  descriptionJour,
  detailIncident,
  disponibiliteGlobale,
  dureeMinutes,
  etatActuel,
  fenetreDeJours,
  formatAnciennete,
  formatDateCourte,
  formatDateLongue,
  formatDuree,
  formatHeure,
  formatMois,
  formatMoisCourt,
  formatPeriode,
  formatPourcentage,
  historiqueIncidents,
  incidentsEnCours,
  nbJoursPourLargeur,
  niveauDuJour,
  resumeGlobal,
  type Annonce,
  type EtatService,
  type Gravite,
  type Incident,
  type Jour,
  type NiveauJour,
  type RapportMois,
  type ReponseStatut,
  type Service,
} from './modele'
import { useStatut } from './useStatut'

const BARRE: Readonly<Record<NiveauJour, string>> = { ok: 'bg-barre-ok', mineur: 'bg-barre-mineur', majeur: 'bg-barre-majeur', maintenance: 'bg-barre-maintenance', inconnu: 'bg-barre-vide' }
const TON: Readonly<Record<EtatService, Ton>> = { operationnel: 'ok', degrade: 'alerte', panne: 'danger', maintenance: 'info' }
const BANDEAU = { operationnel: 'success', degrade: 'warning', panne: 'destructive', maintenance: 'info' } as const
const ICONE_ETAT: Readonly<Record<EtatService, LucideIcon>> = { operationnel: CircleCheck, degrade: TriangleAlert, panne: CircleX, maintenance: Wrench }
const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'

export interface PropsPageDeStatut {
  /** d'où viennent les données : chargeurApi() pour GET /api/status, chargeurDemo() pour essayer */
  charger: Chargeur
  /** rafraîchissement automatique, en millisecondes (30 secondes par défaut) */
  intervalleMs?: number
  /** entre les services et l'historique : la carte des temps de réponse */
  children?: ReactNode
}

export function PageDeStatut({ charger, intervalleMs = INTERVALLE_MS, children }: PropsPageDeStatut) {
  const { donnees, misAJourLe, erreur, chargement, actualiser } = useStatut(charger, intervalleMs)
  const annonce = useAnnonce(donnees)
  const maintenant = misAJourLe ?? Date.now()

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="flex items-center gap-3">
          <LogoAprenio className="size-11" />
          <div>
            <p className="text-sm font-medium text-muted-foreground">Aprenio</p>
            <h1 className="text-2xl leading-tight font-semibold tracking-tight">État des services</h1>
          </div>
        </div>
        <IndicateurMiseAJour verifieLe={donnees ? Date.parse(donnees.genereLe) : null} erreur={erreur} chargement={chargement} intervalleMs={intervalleMs} onActualiser={actualiser} />
      </header>

      {donnees ? (
        <>
          <div className="flex flex-col gap-2">
            <Resume services={donnees.services} maintenant={maintenant} />
            <Annonces annonces={donnees.annonces ?? []} services={donnees.services} />
          </div>
          <Chiffres services={donnees.services} maintenant={maintenant} />
          <Bloc titre="Services">
            <ul aria-label="Services" className="-my-1 divide-y">
              {donnees.services.map((s) => (
                <LigneService key={s.id} service={s} maintenant={maintenant} />
              ))}
            </ul>
            <Legende />
          </Bloc>
          {children}
          <Historique services={donnees.services} maintenant={maintenant} />
          <RapportsMensuels rapports={donnees.rapports ?? []} objectif={donnees.objectif} />
        </>
      ) : erreur ? (
        <EchecChargement erreur={erreur} onReessayer={actualiser} />
      ) : (
        <Squelette />
      )}

      <p className="sr-only" aria-live="polite">
        {annonce}
      </p>
    </>
  )
}

/** Une carte et son titre. Rien n'y est coupé : l'infobulle d'une barre peut en dépasser. */
export function Bloc({ titre, compte, action, children }: { titre: string; compte?: number; action?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id}>
      <Card className="overflow-visible sm:[--card-spacing:--spacing(5)]">
        <CardHeader className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <CardTitle>
            <h2 id={id}>
              {titre}
              {compte !== undefined && <span className="font-normal text-muted-foreground tabular-nums"> ({compte})</span>}
            </h2>
          </CardTitle>
          {action}
        </CardHeader>
        <CardContent className="flex flex-col gap-4">{children}</CardContent>
      </Card>
    </section>
  )
}

/** Un bloc fermé, qui s'ouvre d'un clic sur son titre : ce qu'on ne lit que si on le cherche. */
function BlocReplie({ titre, children }: { titre: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id}>
      <Card className="py-0 sm:[--card-spacing:--spacing(5)]">
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-xl p-(--card-spacing) text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
            <CardTitle className="text-card-foreground">
              <h2 id={id}>{titre}</h2>
            </CardTitle>
            <ChevronRight aria-hidden="true" className="size-4 shrink-0 group-open:rotate-90 motion-safe:transition-transform" />
          </summary>
          <CardContent className="flex flex-col gap-4 pb-(--card-spacing)">{children}</CardContent>
        </details>
      </Card>
    </section>
  )
}

/* ---------- en tête : la fraîcheur, le bandeau, les annonces, les chiffres ---------- */

/** Au-delà, la dernière vérification est trop ancienne : elle passe à l'orange. */
const VERIFICATION_ANCIENNE_MS = 20 * 60_000

/** L'heure de la dernière vérification des services (genereLe des données), pas celle de la lecture de la page. */
function IndicateurMiseAJour({ verifieLe, erreur, chargement, intervalleMs, onActualiser }: { verifieLe: number | null; erreur: string | null; chargement: boolean; intervalleMs: number; onActualiser: () => void }) {
  const maintenant = useHorloge(15_000)
  const ancienne = verifieLe !== null && maintenant - verifieLe > VERIFICATION_ANCIENNE_MS
  return (
    <div className="flex items-center gap-1 text-sm text-muted-foreground">
      {verifieLe === null ? (
        <span>{erreur ? 'Échec du chargement' : 'Chargement…'}</span>
      ) : erreur ? (
        <Etat ton="alerte">Mise à jour impossible, nouvel essai dans {Math.round(intervalleMs / 1000)}&nbsp;s</Etat>
      ) : (
        <span className={cn(ancienne && 'text-alerte')}>
          Vérifié <RelativeTimeCard date={verifieLe} updateInterval={15_000} align="end" className="rounded-sm text-inherit" />
        </span>
      )}
      <Button variant="ghost" size="icon-sm" onClick={onActualiser} aria-label="Actualiser maintenant" title="Actualiser maintenant">
        <RefreshCw aria-hidden="true" className={cn('size-3.5', chargement && 'motion-safe:animate-spin')} />
      </Button>
    </div>
  )
}

/** Tout va bien, ou non : l'état le plus grave ; et ce qui se passe en ce moment, avec le dernier message de l'équipe. */
function Resume({ services, maintenant }: { services: readonly Service[]; maintenant: number }) {
  const { etat, texte } = resumeGlobal(services)
  const Icone = ICONE_ETAT[etat]
  const enCours = incidentsEnCours(services)
  return (
    // le changement d'état est déjà annoncé, service par service, par useAnnonce : le bandeau ne le redit pas
    <Banner variant={BANDEAU[etat]} role={undefined} aria-live="off" className="items-start gap-3 rounded-xl border border-foreground/10 px-4 py-3.5">
      <BannerIcon className="mt-0.5 [&>svg]:size-5">
        <Icone aria-hidden="true" />
      </BannerIcon>
      <BannerContent>
        <BannerTitle className="text-base leading-snug">{texte}</BannerTitle>
        {enCours.map(({ service, incident }) => (
          <BannerDescription key={`${service}/${incident.id}`} className="text-sm">
            {enCours.length > 1 ? `${service} : ` : ''}
            {incident.titre}, depuis {formatDuree(dureeMinutes(incident, maintenant))}.{incident.messages?.length ? ` ${incident.messages.at(-1)?.texte}` : ''}
          </BannerDescription>
        ))}
      </BannerContent>
    </Banner>
  )
}

/** Les maintenances en cours ou prévues, sous le bandeau : la période, les services, le message de l'équipe. */
function Annonces({ annonces, services }: { annonces: readonly Annonce[]; services: readonly Service[] }) {
  if (!annonces.length) return null
  return (
    <ul aria-label="Maintenances annoncées" className="flex flex-col gap-2">
      {annonces.map((a) => {
        const noms = a.services.map((id) => services.find((s) => s.id === id)?.nom).filter(Boolean)
        const enCours = Date.parse(a.debut) <= Date.now()
        return (
          <li key={a.id}>
            <Banner variant="info" role={undefined} aria-live="off" className="items-start gap-3 rounded-xl border border-foreground/10 px-4 py-3">
              <BannerIcon className="mt-0.5">
                <Wrench aria-hidden="true" />
              </BannerIcon>
              <BannerContent>
                <BannerTitle className="leading-snug">
                  {enCours ? `Maintenance en cours jusqu’à ${formatHeure(a.fin)}` : `Maintenance prévue ${formatPeriode(a.debut, a.fin)}`}
                  {noms.length ? <span className="font-normal opacity-80"> · {noms.join(', ')}</span> : null}
                </BannerTitle>
                <BannerDescription className="text-sm">{a.message || a.titre}</BannerDescription>
              </BannerContent>
            </Banner>
          </li>
        )
      })}
    </ul>
  )
}

/** La période en trois chiffres : la disponibilité, les incidents, et depuis quand il n'y en a plus. */
function Chiffres({ services, maintenant }: { services: readonly Service[]; maintenant: number }) {
  const { disponibilite, depuis, incidents, dernier } = chiffresPeriode(services)
  const enCours = incidentsEnCours(services)[0]
  const periode = depuis === null ? `sur les ${NB_JOURS} derniers jours` : `depuis le ${formatDateCourte(depuis)}`
  const calme = dernier?.incident.fin ? Date.parse(dernier.incident.fin) : depuis ? Date.parse(`${depuis}T00:00:00`) : null
  return (
    <div role="group" aria-label="La période en bref" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      <Chiffre titre="Disponibilité" valeur={disponibilite === null ? '—' : formatPourcentage(disponibilite)} detail={disponibilite === null ? 'aucune mesure pour l’instant' : `en moyenne, ${periode}`} Icone={Activity} ton="success" className="max-sm:col-span-2" />
      <Chiffre titre="Incidents" valeur={String(incidents)} detail={periode} Icone={TriangleAlert} ton={incidents ? 'warning' : 'default'} />
      {enCours ? (
        <Chiffre titre="Incident en cours" valeur={formatDuree(dureeMinutes(enCours.incident, maintenant))} detail={enCours.service} Icone={Hourglass} ton="error" />
      ) : (
        <Chiffre
          titre="Sans incident"
          valeur={calme === null ? `${NB_JOURS} jours` : formatAnciennete(Math.max(0, maintenant - calme) / 60_000)}
          detail={dernier ? `le dernier : ${dernier.service}` : 'depuis le début du suivi'}
          Icone={CalendarCheck}
          ton="info"
        />
      )}
    </div>
  )
}

const Chiffre = ({ titre, valeur, detail, Icone, ton, className }: { titre: string; valeur: string; detail: string; Icone: LucideIcon; ton: 'success' | 'warning' | 'error' | 'info' | 'default'; className?: string }) => (
  // sur téléphone, sans dessin : le mot, le chiffre et sa précision l'un sous l'autre
  <Stat className={cn('content-start rounded-xl border-0 px-4 py-3.5 shadow-none ring-1 ring-foreground/10 max-sm:**:data-[slot=stat-label]:col-span-2 max-sm:**:data-[slot=stat-value]:col-span-2', className)}>
    <StatLabel>{titre}</StatLabel>
    <StatIndicator variant="icon" color={ton} aria-hidden="true" className="max-sm:hidden">
      <Icone />
    </StatIndicator>
    <StatValue className="tabular-nums">{valeur}</StatValue>
    <StatDescription>{detail}</StatDescription>
  </Stat>
)

/* ---------- un service ---------- */

function LigneService({ service, maintenant }: { service: Service; maintenant: number }) {
  const [rangee, nb] = useNbJours()
  const jours = fenetreDeJours(service.jours, nb, dateLocale(maintenant))
  const etat = etatActuel(service)
  return (
    <li className="py-4 first:pt-1 last:pb-1">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {/* les noms peuvent être longs (« Envois des e-mails et des documents ») : ils passent à la ligne sur téléphone */}
          <h3 className="text-[0.9375rem] font-medium text-pretty">{service.nom}</h3>
          {service.description ? <p className="mt-0.5 text-xs text-pretty text-muted-foreground">{service.description}</p> : null}
        </div>
        <Etat ton={TON[etat]} vif={etat !== 'operationnel'}>
          {LIBELLE_ETAT[etat]}
        </Etat>
      </div>
      <div ref={rangee} className="@container mt-3">
        <Barres jours={jours} nomService={service.nom} maintenant={maintenant} />
        <Pied nb={nb} disponibilite={disponibiliteGlobale(jours)} />
      </div>
    </li>
  )
}

/** Combien de jours afficher selon la largeur réelle de la rangée (90, 60 ou 30), mesurée avant l'affichage. */
function useNbJours(): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null)
  const [nb, setNb] = useState(NB_JOURS)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const mesurer = () => {
      const largeur = el.getBoundingClientRect().width
      if (largeur > 0) setNb(nbJoursPourLargeur(largeur))
    }
    mesurer()
    if (typeof ResizeObserver === 'undefined') return
    const observateur = new ResizeObserver(mesurer)
    observateur.observe(el)
    return () => observateur.disconnect()
  }, [])
  return [ref, nb]
}

/* ---------- les barres et leur infobulle ---------- */

function Barres({ jours, nomService, maintenant }: { jours: Jour[]; nomService: string; maintenant: number }) {
  const n = jours.length
  const [survol, setSurvol] = useState<number | null>(null)
  const [choisi, setChoisi] = useState<number | null>(null)
  const [focus, setFocus] = useState(n - 1)
  const zone = useRef<HTMLDivElement>(null)
  const boutons = useRef<(HTMLButtonElement | null)[]>([])
  const idAide = useId()
  const f = Math.min(focus, n - 1)
  const montre = survol ?? choisi
  const index = montre !== null && montre < n ? montre : null

  // un toucher ou un clic ailleurs referme l'infobulle restée ouverte
  useEffect(() => {
    if (choisi === null) return
    const ailleurs = (e: PointerEvent) => {
      if (!zone.current?.contains(e.target as Node)) setChoisi(null)
    }
    document.addEventListener('pointerdown', ailleurs)
    return () => document.removeEventListener('pointerdown', ailleurs)
  }, [choisi])

  const choisir = (i: number) => {
    setFocus(i)
    setChoisi(i)
  }

  const clavier = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      setChoisi(null)
      setSurvol(null)
      return
    }
    const cibles: Record<string, number> = { ArrowLeft: f - 1, ArrowRight: f + 1, Home: 0, End: n - 1, PageUp: f - 7, PageDown: f + 7 }
    if (!(e.key in cibles)) return
    e.preventDefault()
    const i = Math.max(0, Math.min(n - 1, cibles[e.key]))
    choisir(i)
    boutons.current[i]?.focus()
  }

  return (
    <div ref={zone} className="relative" onPointerLeave={() => setSurvol(null)}>
      <div
        role="group"
        aria-label={`${nomService} : disponibilité des ${n} derniers jours`}
        aria-describedby={idAide}
        className="flex h-9 gap-[3px]"
        onKeyDown={clavier}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setChoisi(null)
        }}
      >
        {jours.map((j, i) => (
          <button
            key={j.date}
            ref={(el) => {
              boutons.current[i] = el
            }}
            type="button"
            tabIndex={i === f ? 0 : -1}
            aria-label={descriptionJour(j, maintenant)}
            onPointerEnter={() => setSurvol(i)}
            onFocus={() => choisir(i)}
            onClick={() => choisir(i)}
            className={cn('min-w-0 flex-1 rounded-[3px] hover:opacity-70 motion-safe:transition-opacity', BARRE[niveauDuJour(j)], index === i && 'opacity-70', FOCUS)}
          />
        ))}
      </div>
      <p id={idAide} className="sr-only">
        Flèches gauche et droite : jour précédent ou suivant.
      </p>
      {index !== null && <Infobulle jour={jours[index]} index={index} total={n} zone={zone} maintenant={maintenant} />}
    </div>
  )
}

function Infobulle({ jour, index, total, zone, maintenant }: { jour: Jour; index: number; total: number; zone: RefObject<HTMLDivElement | null>; maintenant: number }) {
  const boite = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<{ gauche: number; fleche: number } | null>(null)

  // sous la barre, centrée sur elle sans sortir de la rangée ; la flèche reste pointée sur la barre
  useLayoutEffect(() => {
    const largeurZone = zone.current?.getBoundingClientRect().width ?? 0
    const largeur = boite.current?.offsetWidth ?? 0
    const barre = (largeurZone - (total - 1) * ECART_BARRES) / total
    const centre = index * (barre + ECART_BARRES) + barre / 2
    const gauche = Math.min(Math.max(0, centre - largeur / 2), Math.max(0, largeurZone - largeur))
    setPlace({ gauche, fleche: centre - gauche })
  }, [index, total, zone])

  return (
    <div
      ref={boite}
      data-infobulle=""
      aria-hidden="true"
      className="pointer-events-none absolute top-full z-20 mt-2.5 w-72 max-w-full rounded-lg border bg-popover p-3 text-sm text-popover-foreground shadow-lg"
      style={{ left: place?.gauche ?? 0, visibility: place ? 'visible' : 'hidden' }}
    >
      <span className="absolute -top-[6px] size-2.5 rotate-45 border-t border-l bg-popover" style={{ left: (place?.fleche ?? 0) - 5 }} />
      <p className="font-medium">{formatDateLongue(jour.date)}</p>
      <p className="mt-0.5 text-muted-foreground">
        {jour.disponibilite === null ? (
          'Aucune donnée disponible'
        ) : (
          <>
            Disponibilité : <span className="font-medium text-foreground tabular-nums">{formatPourcentage(jour.disponibilite)}</span>
          </>
        )}
      </p>
      {jour.incidents.length > 0 ? (
        <ul className="mt-2.5 flex flex-col gap-2 border-t pt-2.5">
          {jour.incidents.map((i) => (
            <li key={i.id} className="flex gap-2">
              <IconeGravite gravite={i.gravite} className="mt-0.5" />
              <div className="min-w-0">
                <p className="leading-snug font-medium">{i.titre}</p>
                <p className="text-xs text-muted-foreground">{detailIncident(i, maintenant)}</p>
                <Messages incident={i} resume />
              </div>
            </li>
          ))}
        </ul>
      ) : jour.disponibilite !== null ? (
        <p className="mt-2.5 flex items-center gap-1.5 border-t pt-2.5 text-muted-foreground">
          <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-ok" />
          Aucun incident signalé
        </p>
      ) : null}
    </div>
  )
}

/** Sous les barres : « Il y a 90 jours », la disponibilité de la période, « Aujourd'hui », reliés par un filet. */
function Pied({ nb, disponibilite }: { nb: number; disponibilite: number | null }) {
  return (
    <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground @md:gap-3">
      <span className="shrink-0">Il y a {nb} jours</span>
      <span aria-hidden="true" className="h-px min-w-2 flex-1 bg-border" />
      <span className="shrink-0 tabular-nums">
        {disponibilite === null ? (
          'Aucune donnée'
        ) : (
          <>
            <span className="font-medium text-foreground">{formatPourcentage(disponibilite)}</span>
            <span className="@max-md:sr-only"> de disponibilité</span>
          </>
        )}
      </span>
      <span aria-hidden="true" className="h-px min-w-2 flex-1 bg-border" />
      <span className="shrink-0">Aujourd’hui</span>
    </div>
  )
}

function Legende() {
  return (
    <ul aria-label="Légende des barres" className="flex flex-wrap gap-x-4 gap-y-1.5 border-t pt-4 text-xs text-muted-foreground">
      {(['ok', 'mineur', 'majeur', 'maintenance', 'inconnu'] as const).map((n) => (
        <li key={n} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={cn('size-2.5 rounded-[3px]', BARRE[n])} />
          {LIBELLE_NIVEAU[n]}
        </li>
      ))}
    </ul>
  )
}

/* ---------- l'historique, les mois ---------- */

/** Les messages de l'équipe sur un incident (dans l'infobulle : le dernier, sur trois lignes au plus). */
function Messages({ incident, resume = false }: { incident: Incident; resume?: boolean }) {
  const messages = incident.messages ?? []
  if (!messages.length) return null
  return (
    <>
      {(resume ? messages.slice(-1) : messages).map((m) => (
        <p key={`${m.t}-${m.texte.slice(0, 12)}`} className={cn('mt-1 leading-snug', resume ? 'line-clamp-3 text-xs' : 'rounded-lg bg-muted px-3 py-2 text-sm')}>
          <span className="font-medium">{incident.gravite === 'maintenance' ? 'Message' : 'Message de l’équipe'}</span>
          {incident.gravite === 'maintenance' ? null : <span className="text-muted-foreground"> ({formatHeure(m.t)})</span>} : {m.texte}
        </p>
      ))}
    </>
  )
}

/** Ce qui se voit d'abord ; le reste vient d'un clic. */
const INCIDENTS_VISIBLES = 5

function Historique({ services, maintenant }: { services: readonly Service[]; maintenant: number }) {
  const liste = historiqueIncidents(services)
  const [tout, setTout] = useState(false)
  const reste = liste.length - INCIDENTS_VISIBLES
  const visibles = tout ? liste : liste.slice(0, INCIDENTS_VISIBLES)
  return (
    <Bloc titre="Historique des incidents" compte={liste.length}>
      {liste.length ? (
        <Timeline aria-label="Incidents, du plus récent au plus ancien" className="[--timeline-dot-size:1.75rem]">
          {visibles.map(({ service, date, incident }) => (
            <TimelineItem key={`${service}/${incident.id}`} className="pb-0">
              <TimelineDot className="border-0 bg-muted">
                <IconeGravite gravite={incident.gravite} />
              </TimelineDot>
              <TimelineConnector className="top-8 h-[calc(100%-0.75rem)] w-px" />
              <TimelineContent className="min-w-0">
                <TimelineHeader className="gap-0.5">
                  <TimelineTime dateTime={date}>{formatDateCourte(date)}</TimelineTime>
                  <TimelineTitle className="text-sm leading-snug">{incident.titre}</TimelineTitle>
                </TimelineHeader>
                <TimelineDescription className="mt-0.5 text-xs">
                  {service} · {detailIncident(incident, maintenant)}
                </TimelineDescription>
                <Messages incident={incident} />
              </TimelineContent>
            </TimelineItem>
          ))}
        </Timeline>
      ) : (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-ok" />
          Aucun incident sur la période.
        </p>
      )}
      {reste > 0 && (
        <Button variant="outline" size="sm" className="w-fit" aria-expanded={tout} onClick={() => setTout(!tout)}>
          {tout ? 'Voir moins' : reste === 1 ? 'Voir l’autre incident' : `Voir les ${reste} autres`}
        </Button>
      )}
    </Bloc>
  )
}

/** La disponibilité mois par mois (le mois en cours compris), « sous l'objectif » quand l'engagement n'est pas tenu :
    un service par ligne, pour suivre chacun d'un mois à l'autre. */
function RapportsMensuels({ rapports, objectif }: { rapports: readonly RapportMois[]; objectif?: number }) {
  if (!rapports.length) return null
  const services = [...new Map(rapports.flatMap((r) => r.services.map((s) => [s.id, s.nom] as const))).entries()]
  return (
    <BlocReplie titre="Disponibilité mois par mois">
      <Table className="tabular-nums [&_tr>*:first-child]:pl-0 [&_tr>*:last-child]:pr-0">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead scope="col" className="h-8 text-muted-foreground">
              Service
            </TableHead>
            {rapports.map((r) => (
              <TableHead key={r.mois} scope="col" className="h-8 text-right text-muted-foreground">
                <span className="max-sm:sr-only">{formatMois(r.mois)}</span>
                <span aria-hidden="true" className="sm:hidden">
                  {formatMoisCourt(r.mois)}
                </span>
                {r.enCours ? <span className="block text-xs font-normal">(en cours)</span> : null}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {services.map(([id, nom]) => (
            <TableRow key={id} className="hover:bg-transparent">
              <TableHead scope="row" className="h-auto min-w-28 py-2 align-top whitespace-normal sm:min-w-36">
                {nom}
              </TableHead>
              {rapports.map((r) => {
                const s = r.services.find((x) => x.id === id)
                const sous = s?.disponibilite != null && objectif !== undefined && s.disponibilite < objectif
                return (
                  <TableCell key={r.mois} className="text-right align-top">
                    <span className={cn(sous && 'font-medium text-alerte')}>{s?.disponibilite != null ? formatPourcentage(s.disponibilite) : '—'}</span>
                    {sous ? <span className="block text-xs text-alerte">sous l’objectif</span> : null}
                    {s?.incidents ? <span className="block text-xs text-muted-foreground">{s.incidents === 1 ? '1 incident' : `${s.incidents} incidents`}</span> : null}
                  </TableCell>
                )
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {objectif !== undefined && <p className="text-xs text-muted-foreground">Objectif : {String(objectif).replace('.', ',')}&nbsp;% de disponibilité par service et par mois.</p>}
    </BlocReplie>
  )
}

/* ---------- pas encore de données ---------- */

function EchecChargement({ erreur, onReessayer }: { erreur: string; onReessayer: () => void }) {
  return (
    <Banner variant="destructive" role="alert" className="items-start gap-3 rounded-xl border border-foreground/10 px-4 py-3.5">
      <BannerIcon className="mt-0.5 [&>svg]:size-5">
        <CircleX aria-hidden="true" />
      </BannerIcon>
      <BannerContent className="gap-2.5">
        <div>
          <BannerTitle className="text-base leading-snug">Impossible d’afficher l’état des services.</BannerTitle>
          <BannerDescription className="mt-0.5 text-sm">{erreur}</BannerDescription>
        </div>
        <Button variant="outline" size="sm" className="w-fit text-foreground" onClick={onReessayer}>
          Réessayer
        </Button>
      </BannerContent>
    </Banner>
  )
}

function Squelette() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-4 motion-reduce:*:animate-none">
      <Skeleton className="h-14 rounded-xl" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Skeleton className="h-24 rounded-xl max-sm:col-span-2" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
      </div>
      <Skeleton className="h-96 rounded-xl" />
    </div>
  )
}

/* ---------- petits outils ---------- */

/** L'heure, rafraîchie à intervalle régulier (seule la fraîcheur des mesures en dépend). */
function useHorloge(pasMs: number): number {
  const [t, setT] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setT(Date.now()), pasMs)
    return () => clearInterval(id)
  }, [pasMs])
  return t
}

/** Le message lu par les lecteurs d'écran quand l'état d'un service change (rien au premier chargement). */
function useAnnonce(donnees: ReponseStatut | null): string {
  const precedents = useRef<Map<string, EtatService> | null>(null)
  const [annonce, setAnnonce] = useState('')
  useEffect(() => {
    if (!donnees) return
    const actuels = new Map(donnees.services.map((s) => [s.id, etatActuel(s)] as const))
    const avant = precedents.current
    precedents.current = actuels
    if (!avant) return
    const changes = donnees.services.filter((s) => avant.has(s.id) && avant.get(s.id) !== actuels.get(s.id))
    if (changes.length) setAnnonce(changes.map((s) => `${s.nom} : ${LIBELLE_ETAT[actuels.get(s.id) ?? 'operationnel']}`).join('. '))
  }, [donnees])
  return annonce
}

const GRAVITES: Readonly<Record<Gravite, { Icone: LucideIcon; couleur: string }>> = {
  majeur: { Icone: CircleX, couleur: 'text-danger' },
  mineur: { Icone: TriangleAlert, couleur: 'text-alerte' },
  maintenance: { Icone: Wrench, couleur: 'text-info' },
}

function IconeGravite({ gravite, className }: { gravite: Gravite; className?: string }) {
  const { Icone, couleur } = GRAVITES[gravite]
  return <Icone aria-hidden="true" className={cn('size-4 shrink-0', couleur, className)} />
}
