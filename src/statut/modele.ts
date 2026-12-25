/* =====================================================================
   ÉTAT DES SERVICES — le modèle : la forme de la réponse de GET /api/status, les calculs (couleur d'un jour,
   disponibilité de la période, état actuel, résumé, historique) et les formats français (pourcentages, durées,
   dates, heures). Fonctions pures, aucune dépendance.
   ===================================================================== */

/** État actuel d'un service (à droite de son nom). */
export type EtatService = 'operationnel' | 'degrade' | 'panne' | 'maintenance'
/** Gravité d'un incident : mineur (lenteurs, erreurs partielles), majeur (service interrompu), ou maintenance annoncée. */
export type Gravite = 'mineur' | 'majeur' | 'maintenance'
/** Couleur de la barre d'un jour : vert, orange, rouge, bleu (maintenance), ou gris quand il n'y a aucune donnée. */
export type NiveauJour = 'ok' | 'mineur' | 'majeur' | 'maintenance' | 'inconnu'

/** Un message de l'équipe : l'explication d'un incident (réponse à l'alerte) ou le message d'une maintenance. */
export interface MessageEquipe {
  /** ISO 8601 */
  t: string
  texte: string
}

export interface Incident {
  id: string
  titre: string
  gravite: Gravite
  /** début, ISO 8601 */
  debut: string
  /** fin, ISO 8601 ; null tant que l'incident est en cours */
  fin: string | null
  /** les messages de l'équipe */
  messages?: MessageEquipe[]
}

export interface Jour {
  /** AAAA-MM-JJ */
  date: string
  /** disponibilité du jour, de 0 à 100 % ; null = aucune donnée */
  disponibilite: number | null
  /** les incidents survenus ce jour-là */
  incidents: Incident[]
}

export interface Service {
  id: string
  nom: string
  /** ce que fait le service, en une ligne compréhensible par tous (sous son nom) */
  description?: string
  /** état actuel donné par le serveur ; s'il manque, il se déduit des incidents en cours */
  etat?: EtatService
  /** du plus ancien au plus récent */
  jours: Jour[]
}

/** Une maintenance annoncée, en cours ou à venir. */
export interface Annonce {
  id: string
  titre: string
  /** ISO 8601 */
  debut: string
  /** ISO 8601 */
  fin: string
  /** les services concernés (vide : tous) */
  services: string[]
  message: string
}

/** La disponibilité d'un mois (tableau « mois par mois », rapport mensuel). */
export interface RapportMois {
  /** AAAA-MM */
  mois: string
  enCours: boolean
  services: { id: string; nom: string; disponibilite: number | null; incidents: number; minutesPanne: number }[]
}

/** La réponse de GET /api/status. */
export interface ReponseStatut {
  /** quand le serveur a calculé ces données, ISO 8601 */
  genereLe: string
  services: Service[]
  /** les maintenances en cours ou à venir */
  annonces?: Annonce[]
  /** l'engagement de disponibilité par service et par mois, en % */
  objectif?: number
  /** les mois, du plus récent au plus ancien */
  rapports?: RapportMois[]
}

/** Jours affichés quand la place le permet (de J-89 à aujourd'hui). */
export const NB_JOURS = 90
/** Écart entre deux barres, en pixels (la classe gap-[3px] des barres). */
export const ECART_BARRES = 3
/** Largeur minimale d'une barre, en pixels : en dessous, on affiche moins de jours. */
const BARRE_MIN = 3
/** Rafraîchissement automatique : toutes les 30 secondes. */
export const INTERVALLE_MS = 30_000

export const LIBELLE_ETAT: Readonly<Record<EtatService, string>> = {
  operationnel: 'Opérationnel',
  degrade: 'Performance dégradée',
  panne: 'Panne majeure',
  maintenance: 'Maintenance en cours',
}
export const LIBELLE_NIVEAU: Readonly<Record<NiveauJour, string>> = {
  ok: 'Opérationnel',
  mineur: 'Incident mineur',
  majeur: 'Panne majeure',
  maintenance: 'Maintenance',
  inconnu: 'Aucune donnée',
}
export const LIBELLE_GRAVITE: Readonly<Record<Gravite, string>> = { mineur: 'Incident mineur', majeur: 'Panne majeure', maintenance: 'Maintenance' }

/* ---------- dates AAAA-MM-JJ ---------- */

/** La date d'un instant, à l'heure locale. */
export function dateLocale(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Décale une date de quelques jours (calcul en UTC : aucun piège au changement d'heure). */
export function decalerDate(date: string, jours: number): string {
  const [a, m, j] = date.split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, j + jours)).toISOString().slice(0, 10)
}

/* ---------- calculs ---------- */

/** Couleur d'un jour : l'incident le plus grave, puis une maintenance ; sinon vert, ou gris s'il n'y a aucune donnée. */
export function niveauDuJour(jour: Jour): NiveauJour {
  for (const g of ['majeur', 'mineur', 'maintenance'] as const) if (jour.incidents.some((i) => i.gravite === g)) return g
  return jour.disponibilite === null ? 'inconnu' : 'ok'
}

/** Les `n` derniers jours jusqu'à aujourd'hui, un par date ; un jour absent des données devient gris. */
export function fenetreDeJours(jours: readonly Jour[], n: number, aujourdhui: string): Jour[] {
  const parDate = new Map(jours.map((j) => [j.date, j]))
  return Array.from({ length: n }, (_, k) => {
    const date = decalerDate(aujourdhui, k - (n - 1))
    return parDate.get(date) ?? { date, disponibilite: null, incidents: [] }
  })
}

/** Disponibilité moyenne des jours mesurés de la période (null s'il n'y en a aucun). */
export function disponibiliteGlobale(jours: readonly Jour[]): number | null {
  const mesures = jours.flatMap((j) => (j.disponibilite === null ? [] : [j.disponibilite]))
  return mesures.length ? mesures.reduce((a, b) => a + b, 0) / mesures.length : null
}

/** Durée d'un incident en minutes (jusqu'à maintenant s'il est en cours). */
export function dureeMinutes(incident: Incident, maintenant: number): number {
  const fin = incident.fin === null ? maintenant : Date.parse(incident.fin)
  return Math.max(0, (fin - Date.parse(incident.debut)) / 60_000)
}

/** État actuel : celui du serveur, sinon déduit des incidents en cours (majeur : panne ; mineur : dégradé). */
export function etatActuel(service: Service): EtatService {
  if (service.etat) return service.etat
  const enCours = service.jours.flatMap((j) => j.incidents).filter((i) => i.fin === null)
  if (enCours.some((i) => i.gravite === 'majeur')) return 'panne'
  return enCours.some((i) => i.gravite === 'mineur') ? 'degrade' : 'operationnel'
}

const GRAVITE_ETAT: Readonly<Record<EtatService, number>> = { operationnel: 0, maintenance: 1, degrade: 2, panne: 3 }

/** Le résumé en tête de carte : l'état le plus grave et les services concernés. */
export function resumeGlobal(services: readonly Service[]): { etat: EtatService; texte: string } {
  const etats = services.map((s) => ({ nom: s.nom, etat: etatActuel(s) }))
  const pire = etats.reduce<EtatService>((p, e) => (GRAVITE_ETAT[e.etat] > GRAVITE_ETAT[p] ? e.etat : p), 'operationnel')
  const noms = etats
    .filter((e) => e.etat === pire)
    .map((e) => e.nom)
    .join(', ')
  if (pire === 'panne') return { etat: pire, texte: `Panne en cours : ${noms}` }
  if (pire === 'degrade') return { etat: pire, texte: `Perturbation en cours : ${noms}` }
  if (pire === 'maintenance') return { etat: pire, texte: `Maintenance en cours : ${noms}` }
  return { etat: pire, texte: services.length > 1 ? 'Tous les services sont opérationnels' : 'Le service est opérationnel' }
}

export interface LigneHistorique {
  service: string
  date: string
  incident: Incident
}

/** Les incidents de la période, du plus récent au plus ancien (un incident sur deux jours n'apparaît qu'une fois). */
export function historiqueIncidents(services: readonly Service[]): LigneHistorique[] {
  const vus = new Set<string>()
  const liste: LigneHistorique[] = []
  for (const s of services)
    for (const j of s.jours)
      for (const incident of j.incidents) {
        const cle = `${s.id}/${incident.id}`
        if (vus.has(cle)) continue
        vus.add(cle)
        liste.push({ service: s.nom, date: j.date, incident })
      }
  return liste.sort((a, b) => Date.parse(b.incident.debut) - Date.parse(a.incident.debut))
}

/** Les incidents qui durent encore, les plus graves d'abord (une maintenance a sa propre annonce). */
export function incidentsEnCours(services: readonly Service[]): LigneHistorique[] {
  const liste = historiqueIncidents(services).filter((l) => l.incident.fin === null && l.incident.gravite !== 'maintenance')
  return [...liste.filter((l) => l.incident.gravite === 'majeur'), ...liste.filter((l) => l.incident.gravite === 'mineur')]
}

/** Les chiffres en tête de page, maintenances annoncées à part. */
export interface ChiffresPeriode {
  /** la disponibilité moyenne des services, sur leurs jours mesurés ; null sans aucune mesure */
  disponibilite: number | null
  /** le premier jour mesuré (AAAA-MM-JJ) quand le suivi est plus court que la période affichée ; null : toute la période */
  depuis: string | null
  incidents: number
  /** le dernier incident terminé */
  dernier: LigneHistorique | null
}

export function chiffresPeriode(services: readonly Service[]): ChiffresPeriode {
  const moyennes = services.flatMap((s) => disponibiliteGlobale(s.jours) ?? [])
  const jours = services.flatMap((s) => s.jours)
  const premier = jours.reduce<string | null>((p, j) => (j.disponibilite !== null && (p === null || j.date < p) ? j.date : p), null)
  const debut = jours.reduce<string | null>((p, j) => (p === null || j.date < p ? j.date : p), null)
  const incidents = historiqueIncidents(services).filter((l) => l.incident.gravite !== 'maintenance')
  const finis = incidents.filter((l) => l.incident.fin !== null).sort((a, b) => Date.parse(b.incident.fin ?? '') - Date.parse(a.incident.fin ?? ''))
  return {
    disponibilite: moyennes.length ? moyennes.reduce((a, b) => a + b, 0) / moyennes.length : null,
    depuis: premier === debut ? null : premier,
    incidents: incidents.length,
    dernier: finis[0] ?? null,
  }
}

/** Combien de jours tiennent dans la largeur de la rangée : 90, sinon 60, sinon 30 (barres de 3 px au moins). */
export function nbJoursPourLargeur(largeur: number): number {
  for (const n of [NB_JOURS, 60]) if (largeur >= n * BARRE_MIN + (n - 1) * ECART_BARRES) return n
  return 30
}

/* ---------- formats français ---------- */

const ESPACE = ' '
const DEUX_DECIMALES = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const DATE_LONGUE = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const DATE_COURTE = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' })
const HEURE = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })

const majuscule = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)

/** « 99,98 % » : tronqué, jamais arrondi vers le haut (99,999 donne 99,99 et pas 100) ; « 100 % » tout rond. */
export function formatPourcentage(v: number): string {
  if (v >= 100) return `100${ESPACE}%`
  const tronque = Math.floor(Math.max(0, v) * 100 + 1e-6) / 100
  return `${DEUX_DECIMALES.format(tronque)}${ESPACE}%`
}

/** « 47 min », « 1 h 12 min », « 2 h » ; sous la minute : « moins d’une minute ». */
export function formatDuree(minutes: number): string {
  const m = Math.round(minutes)
  if (m < 1) return 'moins d’une minute'
  const h = Math.floor(m / 60)
  const reste = m % 60
  if (!h) return `${m}${ESPACE}min`
  return reste ? `${h}${ESPACE}h${ESPACE}${reste}${ESPACE}min` : `${h}${ESPACE}h`
}

/** « 47 min », « 5 h », « 1 jour », « 12 jours » : depuis combien de temps, en gros. */
export function formatAnciennete(minutes: number): string {
  if (minutes < 60) return formatDuree(minutes)
  const heures = Math.floor(minutes / 60)
  if (heures < 24) return `${heures}${ESPACE}h`
  const jours = Math.floor(heures / 24)
  return `${jours}${ESPACE}jour${jours > 1 ? 's' : ''}`
}

/** « Jeudi 3 décembre 2026 » (la date seule : aucun décalage de fuseau). */
export function formatDateLongue(date: string): string {
  return majuscule(DATE_LONGUE.format(new Date(`${date}T00:00:00Z`)))
}

const NOM_MOIS = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/** « Décembre 2026 » (mois AAAA-MM). */
export function formatMois(mois: string): string {
  return majuscule(NOM_MOIS.format(new Date(`${mois}-15T12:00:00Z`)))
}

const MOIS_COURT = new Intl.DateTimeFormat('fr-FR', { month: 'short', timeZone: 'UTC' })

/** « Déc. » : l'en-tête d'une colonne sur téléphone (douze mois au plus : l'année ne manque pas). */
export function formatMoisCourt(mois: string): string {
  return majuscule(MOIS_COURT.format(new Date(`${mois}-15T12:00:00Z`)))
}

/** « 3 décembre ». */
export function formatDateCourte(date: string): string {
  return DATE_COURTE.format(new Date(`${date}T00:00:00Z`))
}

/** « 14:05 », à l'heure locale. */
export function formatHeure(instant: string | number): string {
  return HEURE.format(new Date(instant))
}

const JOUR_SEMAINE = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })

/** « jeudi 10 décembre de 20:00 à 21:00 », ou « du jeudi 10 décembre 23:00 au vendredi 11 décembre 01:00 ». */
export function formatPeriode(debut: string, fin: string): string {
  const [jd, jf] = [JOUR_SEMAINE.format(new Date(debut)), JOUR_SEMAINE.format(new Date(fin))]
  return jd === jf ? `${jd} de ${formatHeure(debut)} à ${formatHeure(fin)}` : `du ${jd} ${formatHeure(debut)} au ${jf} ${formatHeure(fin)}`
}

/** « Panne majeure · 47 min, de 02:17 à 03:04 » ou « Incident mineur · en cours depuis 23 min ». */
export function detailIncident(incident: Incident, maintenant: number): string {
  const duree = formatDuree(dureeMinutes(incident, maintenant))
  const gravite = LIBELLE_GRAVITE[incident.gravite]
  if (incident.fin === null) return `${gravite} · en cours depuis ${duree}`
  return `${gravite} · ${duree}, de ${formatHeure(incident.debut)} à ${formatHeure(incident.fin)}`
}

/** Tout ce que dit l'infobulle d'un jour, en une phrase : c'est ce que lit un lecteur d'écran sur chaque barre. */
export function descriptionJour(jour: Jour, maintenant: number): string {
  const date = formatDateLongue(jour.date)
  if (jour.disponibilite === null && !jour.incidents.length) return `${date} : aucune donnée disponible.`
  const dispo = jour.disponibilite === null ? 'disponibilité inconnue' : `disponibilité ${formatPourcentage(jour.disponibilite)}`
  if (!jour.incidents.length) return `${date} : ${dispo}, aucun incident signalé.`
  const nombre = jour.incidents.length > 1 ? `${jour.incidents.length} incidents` : '1 incident'
  const liste = jour.incidents
    .map((i) => {
      const message = i.messages?.at(-1)?.texte
      return `${i.titre} (${detailIncident(i, maintenant)}${message ? ` ; message de l’équipe : ${message}` : ''})`
    })
    .join(' ; ')
  return `${date} : ${dispo}. ${nombre} : ${liste}.`
}

/** « à l’instant », « il y a 12 s », « il y a 3 min », « il y a 2 h ». */
export function depuis(instant: number, maintenant: number): string {
  const s = Math.max(0, Math.round((maintenant - instant) / 1000))
  if (s < 5) return 'à l’instant'
  if (s < 60) return `il y a ${s}${ESPACE}s`
  if (s < 3600) return `il y a ${Math.floor(s / 60)}${ESPACE}min`
  return `il y a ${Math.floor(s / 3600)}${ESPACE}h`
}
