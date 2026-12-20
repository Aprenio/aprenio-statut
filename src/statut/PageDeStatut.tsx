/* =====================================================================
   ÉTAT DES SERVICES : une carte qui montre l'état actuel de chaque service et sa disponibilité jour par jour sur
   90 jours (une barre par jour, de J-89 à aujourd'hui ; 60 ou 30 jours quand la rangée est étroite). Infobulle au
   survol, au toucher ou au clavier : la date, la disponibilité du jour et ses incidents (titre et durée). Sous les
   barres : « Il y a 90 jours », la disponibilité de la période, « Aujourd'hui ». Les données se mettent à jour toutes
   les 30 secondes sans recharger la page (useStatut) ; elles viennent d'un « chargeur » : chargeurApi() pour
   GET /api/status, chargeurDemo() pour des données fictives.
   Accessibilité : une seule tabulation par rangée de barres (flèches, Origine, Fin, Page précédente et suivante),
   chaque barre se lit en entier, les changements d'état sont annoncés, l'historique des incidents existe en texte,
   les états ont une icône et un texte en couleur contrastée (AA), les animations respectent « réduire les animations ».
   Couleurs : jetons de la plateforme Aprenio (surface, bord, texte, doux, ok, alerte, danger…) + barre-ok,
   barre-mineur, barre-majeur, barre-vide (voir src/index.css).
   ===================================================================== */
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import type { Chargeur } from './api'
import {
  ECART_BARRES,
  INTERVALLE_MS,
  LIBELLE_ETAT,
  LIBELLE_NIVEAU,
  NB_JOURS,
  dateLocale,
  depuis,
  descriptionJour,
  detailIncident,
  disponibiliteGlobale,
  etatActuel,
  fenetreDeJours,
  formatDateCourte,
  formatDateLongue,
  formatHeure,
  formatMois,
  formatPeriode,
  formatPourcentage,
  historiqueIncidents,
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
const TEXTE_ETAT: Readonly<Record<EtatService, string>> = { operationnel: 'text-ok', degrade: 'text-alerte', panne: 'text-danger', maintenance: 'text-info' }
const FOND_ETAT: Readonly<Record<EtatService, string>> = { operationnel: 'bg-ok-doux', degrade: 'bg-alerte-doux', panne: 'bg-danger-doux', maintenance: 'bg-info-doux' }
const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

export interface PropsPageDeStatut {
  /** d'où viennent les données : chargeurApi() pour GET /api/status, chargeurDemo() pour essayer */
  charger: Chargeur
  titre?: string
  /** 1 quand la carte est le contenu principal de la page : son titre devient le h1 */
  niveauTitre?: 1 | 2
  /** rafraîchissement automatique, en millisecondes (30 secondes par défaut) */
  intervalleMs?: number
}

export function PageDeStatut({ charger, titre = 'État des services', niveauTitre = 2, intervalleMs = INTERVALLE_MS }: PropsPageDeStatut) {
  const { donnees, misAJourLe, erreur, chargement, actualiser } = useStatut(charger, intervalleMs)
  const idTitre = useId()
  const annonce = useAnnonce(donnees)
  const Titre = niveauTitre === 1 ? 'h1' : 'h2'
  const maintenant = misAJourLe ?? Date.now()

  return (
    <section aria-labelledby={idTitre} className="rounded-xl border border-bord bg-surface text-texte">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 pt-4 sm:px-6 sm:pt-5">
        <Titre id={idTitre} className="text-lg font-semibold tracking-tight text-balance">
          {titre}
        </Titre>
        <IndicateurMiseAJour verifieLe={donnees ? Date.parse(donnees.genereLe) : null} erreur={erreur} chargement={chargement} intervalleMs={intervalleMs} onActualiser={actualiser} />
      </div>

      {donnees ? (
        <>
          <Resume services={donnees.services} />
          <Annonces annonces={donnees.annonces ?? []} services={donnees.services} />
          <ul aria-label="Services" className="mt-2 divide-y divide-bord">
            {donnees.services.map((s) => (
              <LigneService key={s.id} service={s} maintenant={maintenant} niveauTitre={niveauTitre} />
            ))}
          </ul>
          <div className="flex flex-col gap-4 border-t border-bord px-4 py-4 sm:px-6">
            <Legende />
            <Historique services={donnees.services} maintenant={maintenant} />
            <RapportsMensuels rapports={donnees.rapports ?? []} objectif={donnees.objectif} />
          </div>
        </>
      ) : erreur ? (
        <EchecChargement erreur={erreur} onReessayer={actualiser} />
      ) : (
        <Squelette />
      )}

      <p className="sr-only" aria-live="polite">
        {annonce}
      </p>
    </section>
  )
}

/* ---------- un service ---------- */

function LigneService({ service, maintenant, niveauTitre }: { service: Service; maintenant: number; niveauTitre: 1 | 2 }) {
  const [rangee, nb] = useNbJours()
  const jours = fenetreDeJours(service.jours, nb, dateLocale(maintenant))
  const etat = etatActuel(service)
  const TitreService = niveauTitre === 1 ? 'h2' : 'h3'
  return (
    <li className="px-4 py-4 sm:px-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {/* les noms peuvent être longs (« Envois des e-mails et des documents ») : ils passent à la ligne sur téléphone */}
          <TitreService className="font-medium text-pretty">{service.nom}</TitreService>
          {service.description ? <p className="mt-0.5 text-xs text-pretty text-doux">{service.description}</p> : null}
        </div>
        <span className={`mt-0.5 inline-flex shrink-0 items-center gap-1.5 text-sm font-medium ${TEXTE_ETAT[etat]}`}>
          <IconeEtat etat={etat} />
          {LIBELLE_ETAT[etat]}
        </span>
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
            className={`min-w-0 flex-1 cursor-pointer rounded-[2px] ${BARRE[niveauDuJour(j)]} hover:opacity-70 motion-safe:transition-opacity ${index === i ? 'opacity-70' : ''} ${FOCUS}`}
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
      className="pointer-events-none absolute top-full z-20 mt-2.5 w-72 max-w-full rounded-lg border border-bord bg-surface p-3 text-sm shadow-flottante"
      style={{ left: place?.gauche ?? 0, visibility: place ? 'visible' : 'hidden' }}
    >
      <span className="absolute -top-[6px] size-2.5 rotate-45 border-t border-l border-bord bg-surface" style={{ left: (place?.fleche ?? 0) - 5 }} />
      <p className="font-semibold">{formatDateLongue(jour.date)}</p>
      <p className="mt-0.5 text-doux">
        {jour.disponibilite === null ? (
          'Aucune donnée disponible'
        ) : (
          <>
            Disponibilité : <span className="font-medium text-texte tabular-nums">{formatPourcentage(jour.disponibilite)}</span>
          </>
        )}
      </p>
      {jour.incidents.length > 0 ? (
        <ul className="mt-2.5 flex flex-col gap-2 border-t border-bord pt-2.5">
          {jour.incidents.map((i) => (
            <li key={i.id} className="flex gap-2">
              <IconeGravite gravite={i.gravite} className="mt-0.5" />
              <div className="min-w-0">
                <p className="leading-snug font-medium">{i.titre}</p>
                <p className="text-xs text-doux">{detailIncident(i, maintenant)}</p>
                <Messages incident={i} resume />
              </div>
            </li>
          ))}
        </ul>
      ) : jour.disponibilite !== null ? (
        <p className="mt-2.5 flex items-center gap-1.5 border-t border-bord pt-2.5 text-doux">
          <IconeEtat etat="operationnel" className="text-ok" />
          Aucun incident signalé
        </p>
      ) : null}
    </div>
  )
}

/** Sous les barres : « Il y a 90 jours », la disponibilité de la période, « Aujourd'hui », reliés par un filet. */
function Pied({ nb, disponibilite }: { nb: number; disponibilite: number | null }) {
  return (
    <div className="mt-2 flex items-center gap-2 text-xs text-doux @md:gap-3">
      <span className="shrink-0">Il y a {nb} jours</span>
      <span aria-hidden="true" className="h-px min-w-2 flex-1 bg-bord" />
      <span className="shrink-0 tabular-nums">
        {disponibilite === null ? (
          'Aucune donnée'
        ) : (
          <>
            <span className="font-medium text-texte">{formatPourcentage(disponibilite)}</span>
            <span className="@max-md:sr-only"> de disponibilité</span>
          </>
        )}
      </span>
      <span aria-hidden="true" className="h-px min-w-2 flex-1 bg-bord" />
      <span className="shrink-0">Aujourd’hui</span>
    </div>
  )
}

/* ---------- en-tête, résumé, légende, historique ---------- */

/** Au-delà, la dernière vérification est trop ancienne : le point passe à l'orange. */
const VERIFICATION_ANCIENNE_MS = 20 * 60_000

/** L'heure de la dernière vérification des services (genereLe des données), pas celle de la lecture de la page. */
function IndicateurMiseAJour({ verifieLe, erreur, chargement, intervalleMs, onActualiser }: { verifieLe: number | null; erreur: string | null; chargement: boolean; intervalleMs: number; onActualiser: () => void }) {
  const maintenant = useHorloge(1000)
  const alerte = erreur !== null || (verifieLe !== null && maintenant - verifieLe > VERIFICATION_ANCIENNE_MS)
  return (
    <div className="flex items-center gap-1.5 text-xs text-doux">
      <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${alerte ? 'bg-barre-mineur' : 'bg-barre-ok'} ${chargement ? 'motion-safe:animate-pulse' : ''}`} />
      {verifieLe === null ? (
        <span>{erreur ? 'Échec du chargement' : 'Chargement…'}</span>
      ) : erreur ? (
        <span>Mise à jour impossible, nouvel essai dans {Math.round(intervalleMs / 1000)}&nbsp;s</span>
      ) : (
        <span>
          Vérifié{' '}
          <time dateTime={new Date(verifieLe).toISOString()} title={`Dernière vérification à ${new Date(verifieLe).toLocaleTimeString('fr-FR')}`}>
            {depuis(verifieLe, maintenant)}
          </time>
        </span>
      )}
      <button type="button" onClick={onActualiser} aria-label="Actualiser maintenant" title="Actualiser maintenant" className={`-my-1 grid size-7 cursor-pointer place-items-center rounded-md hover:bg-surface-2 hover:text-texte ${FOCUS}`}>
        <Icone taille="size-3.5">
          <path d="M21 12a9 9 0 1 1-2.64-6.36" />
          <path d="M21 3v6h-6" />
        </Icone>
      </button>
    </div>
  )
}

function Resume({ services }: { services: readonly Service[] }) {
  const { etat, texte } = resumeGlobal(services)
  return (
    <p className={`mx-4 mt-4 flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium sm:mx-6 ${FOND_ETAT[etat]}`}>
      <IconeEtat etat={etat} className={TEXTE_ETAT[etat]} />
      {texte}
    </p>
  )
}

/** Les maintenances en cours ou prévues, sous le résumé : la période, les services, le message de l'équipe. */
function Annonces({ annonces, services }: { annonces: readonly Annonce[]; services: readonly Service[] }) {
  if (!annonces.length) return null
  return (
    <ul aria-label="Maintenances annoncées" className="mx-4 mt-2 flex flex-col gap-2 sm:mx-6">
      {annonces.map((a) => {
        const noms = a.services.map((id) => services.find((s) => s.id === id)?.nom).filter(Boolean)
        const enCours = Date.parse(a.debut) <= Date.now()
        return (
          <li key={a.id} className="flex gap-2 rounded-lg bg-info-doux px-3 py-2.5 text-sm">
            <IconeEtat etat="maintenance" className="mt-0.5 text-info" />
            <div className="min-w-0">
              <p className="font-medium">
                {enCours ? `Maintenance en cours jusqu’à ${formatHeure(a.fin)}` : `Maintenance prévue ${formatPeriode(a.debut, a.fin)}`}
                {noms.length ? <span className="font-normal text-doux"> · {noms.join(', ')}</span> : null}
              </p>
              <p className="text-doux">{a.message || a.titre}</p>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/** Les messages de l'équipe sur un incident (dans l'infobulle : le dernier, sur trois lignes au plus). */
function Messages({ incident, resume = false }: { incident: Incident; resume?: boolean }) {
  const messages = incident.messages ?? []
  if (!messages.length) return null
  return (
    <>
      {(resume ? messages.slice(-1) : messages).map((m) => (
        <p key={`${m.t}-${m.texte.slice(0, 12)}`} className={`mt-1 text-xs leading-snug ${resume ? 'line-clamp-3' : ''}`}>
          <span className="font-medium">{incident.gravite === 'maintenance' ? 'Message' : 'Message de l’équipe'}</span>
          {incident.gravite === 'maintenance' ? null : <span className="text-doux"> ({formatHeure(m.t)})</span>} : {m.texte}
        </p>
      ))}
    </>
  )
}

function Legende() {
  return (
    <ul aria-label="Légende des barres" className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-doux">
      {(['ok', 'mineur', 'majeur', 'maintenance', 'inconnu'] as const).map((n) => (
        <li key={n} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={`size-2.5 rounded-[2px] ${BARRE[n]}`} />
          {LIBELLE_NIVEAU[n]}
        </li>
      ))}
    </ul>
  )
}

function Historique({ services, maintenant }: { services: readonly Service[]; maintenant: number }) {
  const liste = historiqueIncidents(services)
  return (
    <details className="group">
      <summary className={`flex w-fit cursor-pointer list-none items-center gap-1.5 rounded text-sm font-medium text-doux hover:text-texte [&::-webkit-details-marker]:hidden ${FOCUS}`}>
        <Icone taille="size-3.5" className="group-open:rotate-90 motion-safe:transition-transform">
          <path d="m9 18 6-6-6-6" />
        </Icone>
        Historique des incidents ({liste.length})
      </summary>
      {liste.length ? (
        <ul className="mt-3 flex flex-col gap-3">
          {liste.map(({ service, date, incident }) => (
            <li key={`${service}/${incident.id}`} className="flex gap-2.5 text-sm">
              <IconeGravite gravite={incident.gravite} className="mt-0.5" />
              <div className="min-w-0">
                <p className="leading-snug font-medium">{incident.titre}</p>
                <p className="text-xs text-doux">
                  {service} · <time dateTime={date}>{formatDateCourte(date)}</time> · {detailIncident(incident, maintenant)}
                </p>
                <Messages incident={incident} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-doux">Aucun incident sur la période.</p>
      )}
    </details>
  )
}

/** La disponibilité mois par mois (le mois en cours compris), « sous l'objectif » quand l'engagement n'est pas tenu. */
function RapportsMensuels({ rapports, objectif }: { rapports: readonly RapportMois[]; objectif?: number }) {
  if (!rapports.length) return null
  const colonnes = [...new Map(rapports.flatMap((r) => r.services.map((s) => [s.id, s.nom] as const))).entries()]
  return (
    <details className="group">
      <summary className={`flex w-fit cursor-pointer list-none items-center gap-1.5 rounded text-sm font-medium text-doux hover:text-texte [&::-webkit-details-marker]:hidden ${FOCUS}`}>
        <Icone taille="size-3.5" className="group-open:rotate-90 motion-safe:transition-transform">
          <path d="m9 18 6-6-6-6" />
        </Icone>
        Disponibilité mois par mois
      </summary>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-xs tabular-nums">
          <thead>
            <tr className="text-doux">
              <th scope="col" className="py-1 pr-3 font-medium">
                Mois
              </th>
              {colonnes.map(([id, nom]) => (
                <th key={id} scope="col" className="py-1 pr-3 font-medium">
                  {nom}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-bord">
            {rapports.map((r) => (
              <tr key={r.mois}>
                <th scope="row" className="py-1.5 pr-3 font-normal whitespace-nowrap">
                  {formatMois(r.mois)}
                  {r.enCours ? <span className="text-doux"> (en cours)</span> : null}
                </th>
                {colonnes.map(([id]) => {
                  const s = r.services.find((x) => x.id === id)
                  const sous = s?.disponibilite != null && objectif !== undefined && s.disponibilite < objectif
                  return (
                    <td key={id} className="py-1.5 pr-3 whitespace-nowrap">
                      {s?.disponibilite != null ? formatPourcentage(s.disponibilite) : '—'}
                      {sous ? <span className="text-alerte"> · sous l’objectif</span> : null}
                      {s?.incidents ? <span className="text-doux"> · {s.incidents === 1 ? '1 incident' : `${s.incidents} incidents`}</span> : null}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {objectif !== undefined && <p className="mt-2 text-xs text-doux">Objectif : {String(objectif).replace('.', ',')}&nbsp;% de disponibilité par service et par mois.</p>}
      </div>
    </details>
  )
}

function EchecChargement({ erreur, onReessayer }: { erreur: string; onReessayer: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 px-4 py-6 sm:px-6">
      <p className="text-sm">
        Impossible d’afficher l’état des services. <span className="text-doux">{erreur}</span>
      </p>
      <button type="button" onClick={onReessayer} className={`cursor-pointer rounded-md border border-bord px-3 py-1.5 text-sm font-medium hover:bg-surface-2 ${FOCUS}`}>
        Réessayer
      </button>
    </div>
  )
}

function Squelette() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-6 px-4 py-6 sm:px-6">
      {[0, 1, 2].map((k) => (
        <div key={k} className="flex flex-col gap-3">
          <div className="h-4 w-36 rounded bg-surface-2" />
          <div className="h-9 rounded bg-surface-2 motion-safe:animate-pulse" />
        </div>
      ))}
    </div>
  )
}

/* ---------- petits outils ---------- */

/** L'heure, rafraîchie à intervalle régulier (seul l'indicateur de mise à jour en dépend). */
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

function Icone({ children, taille = 'size-4', className = '' }: { children: ReactNode; taille?: string; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={`${taille} shrink-0 ${className}`}>
      {children}
    </svg>
  )
}

function IconeEtat({ etat, className }: { etat: EtatService; className?: string }) {
  if (etat === 'operationnel')
    return (
      <Icone className={className}>
        <circle cx="12" cy="12" r="9" />
        <path d="m8.5 12 2.5 2.5 4.5-5" />
      </Icone>
    )
  if (etat === 'maintenance')
    return (
      <Icone className={className}>
        <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
      </Icone>
    )
  if (etat === 'degrade')
    return (
      <Icone className={className}>
        <path d="M10.3 4.2 2.6 17.5a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z" />
        <path d="M12 9.5v4" />
        <path d="M12 17h.01" />
      </Icone>
    )
  return (
    <Icone className={className}>
      <circle cx="12" cy="12" r="9" />
      <path d="m15 9-6 6" />
      <path d="m9 9 6 6" />
    </Icone>
  )
}

const ICONE_GRAVITE: Readonly<Record<Gravite, { etat: EtatService; couleur: string }>> = {
  majeur: { etat: 'panne', couleur: 'text-danger' },
  mineur: { etat: 'degrade', couleur: 'text-alerte' },
  maintenance: { etat: 'maintenance', couleur: 'text-info' },
}

function IconeGravite({ gravite, className = '' }: { gravite: Gravite; className?: string }) {
  const { etat, couleur } = ICONE_GRAVITE[gravite]
  return <IconeEtat etat={etat} className={`${couleur} ${className}`} />
}
