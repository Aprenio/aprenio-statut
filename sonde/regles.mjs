// Les règles de la sonde (fonctions pures, essayées par regles.test.mjs) : les compteurs du jour et du mois (heure de
// Paris), l'ouverture et la fermeture automatiques des incidents, les alertes, les maintenances et les messages de
// l'équipe (tickets du dépôt), le rapport mensuel, et le statut.json que lit la page.
// - Panne majeure : deux échecs de suite (pas de réponse, une erreur ou une page inattendue) ; elle commence au
//   premier échec et se termine à la première réponse.
// - Incident mineur : deux réponses lentes de suite (plus de 3 secondes) ; il se termine à la première réponse
//   rapide, ou laisse la place à une panne majeure.
// - Disponibilité d'un jour : la part des vérifications réussies. Pendant une maintenance annoncée, les vérifications
//   des services concernés ne comptent pas et n'ouvrent pas d'incident.

import { OBJECTIF_DISPONIBILITE as OBJECTIF } from './services.mjs'

export const SEUIL_LENT_MS = 3000
export const ECHECS_AVANT_PANNE = 2
export const LENTS_AVANT_INCIDENT = 2
export const JOURS = 90
/** Les mesures gardées une à une pour la courbe des temps de réponse : 7 jours. */
export const JOURS_COURBE = 7

const PARIS = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' })

/** La date (AAAA-MM-JJ) d'un instant, à l'heure de Paris. */
export const dateParis = (ms) => PARIS.format(new Date(ms))

/** Décale une date AAAA-MM-JJ de quelques jours (calcul en UTC : aucun piège au changement d'heure). */
export function decalerDate(date, jours) {
  const [a, m, j] = date.split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, j + jours)).toISOString().slice(0, 10)
}

/** Les données d'un premier passage. */
export const donneesVides = () => ({ version: 1, derniere: null, services: {}, incidents: [], maintenances: [] })

/** Une maintenance concerne-t-elle ce service ? (aucun service coché : tous) */
const concerne = (m, idService) => !m.services.length || m.services.includes(idService)

/** Le service est-il dans une maintenance annoncée à cet instant ? */
export function enMaintenance(donnees, idService, t) {
  return (donnees.maintenances ?? []).some((m) => concerne(m, idService) && Date.parse(m.debut) <= t && t < Date.parse(m.fin))
}

/** Le service s'affiche-t-il sur la page et dans le rapport mensuel ? (public: false : seulement les alertes) */
export const estPublic = (def) => def.public !== false

/**
 * Ajoute la mesure d'un service et ouvre ou ferme ses incidents. `def` : { id, nom, titrePanne?, lenteur?, courbe? }
 * (services.mjs) ; `mesure` : { t (instant en ms), ok, ms (durée de la réponse), detail }. Modifie `donnees`.
 */
export function appliquerMesure(donnees, def, mesure) {
  const s = (donnees.services[def.id] ??= { echecsDeSuite: 0, premierEchec: null, lentsDeSuite: 0, premierLent: null, jours: {} })
  const instant = new Date(mesure.t).toISOString()
  s.dernier = { t: instant, ok: mesure.ok, ms: mesure.ms, detail: mesure.detail }
  // maintenance annoncée : la vérification ne compte pas et n'ouvre pas d'incident
  if (enMaintenance(donnees, def.id, mesure.t)) return
  // la courbe des temps de réponse : [instant en secondes, durée en ms, 1 réussie | 0 échec]
  if (def.courbe !== false) (s.mesures ??= []).push([Math.round(mesure.t / 1000), mesure.ms, mesure.ok ? 1 : 0])
  const jour = (s.jours[dateParis(mesure.t)] ??= { total: 0, ok: 0, lents: 0, ms: 0 })
  const mois = compteMois(donnees, def.id, mesure.t)
  const ouvert = () => donnees.incidents.find((i) => i.service === def.id && i.fin === null)
  const ouvrir = (gravite, debut) => {
    donnees.incidents.push({
      id: `${def.id}-${debut}`,
      service: def.id,
      titre: gravite === 'majeur' ? (def.titrePanne ?? `${def.nom} inaccessible`) : 'Temps de réponse élevés',
      gravite,
      debut,
      fin: null,
    })
    compteMois(donnees, def.id, Date.parse(debut)).incidents++
  }
  // un incident terminé : sa durée compte dans le mois où il a commencé
  const clore = (i, fin) => {
    i.fin = fin
    const c = compteMois(donnees, def.id, Date.parse(i.debut))
    const minutes = (Date.parse(fin) - Date.parse(i.debut)) / 60_000
    if (i.gravite === 'majeur') c.minutesPanne += minutes
    else c.minutesLenteur += minutes
  }
  jour.total++
  mois.total++

  if (!mesure.ok) {
    s.echecsDeSuite++
    s.lentsDeSuite = 0
    s.premierLent = null
    if (s.echecsDeSuite === 1) s.premierEchec = instant
    if (s.echecsDeSuite >= ECHECS_AVANT_PANNE) {
      const i = ouvert()
      if (i?.gravite === 'mineur') clore(i, s.premierEchec) // les lenteurs ont tourné à la panne
      if (i?.gravite !== 'majeur') ouvrir('majeur', s.premierEchec)
    }
    return
  }

  jour.ok++
  jour.ms += mesure.ms
  mois.ok++
  mois.ms += mesure.ms
  s.echecsDeSuite = 0
  s.premierEchec = null
  // lenteur: false : un état (le programme des envois vit-il ?), pas un temps de réponse
  const lent = def.lenteur !== false && mesure.ms > SEUIL_LENT_MS
  if (lent) {
    jour.lents++
    mois.lents++
    s.lentsDeSuite++
    if (s.lentsDeSuite === 1) s.premierLent = instant
  } else {
    s.lentsDeSuite = 0
    s.premierLent = null
  }
  const i = ouvert()
  if (i && (i.gravite === 'majeur' || !lent)) clore(i, instant)
  if (lent && !ouvert() && s.lentsDeSuite >= LENTS_AVANT_INCIDENT) ouvrir('mineur', s.premierLent)
}

/* ---------- alertes : un ticket GitHub par incident (GitHub envoie l'e-mail aux personnes assignées) ---------- */

export const ADRESSE_PAGE = 'https://statut.aprenio.fr'
const HEURE_PARIS = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' })
const JOUR_PARIS = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

/** « 14:05 », à l'heure de Paris. */
export const heureParis = (iso) => HEURE_PARIS.format(new Date(iso))
/** « vendredi 4 décembre 2026 », à l'heure de Paris. */
export const jourParis = (iso) => JOUR_PARIS.format(new Date(iso))

/** « 47 min », « 1 h 12 min », « 2 h ». */
export function dureeTexte(minutes) {
  const m = Math.max(1, Math.round(minutes))
  const h = Math.floor(m / 60)
  if (!h) return `${m} min`
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`
}

/**
 * Les tickets à ouvrir (incident en cours sans ticket), à fermer (incident terminé dont le ticket est ouvert) et les
 * maintenances terminées dont le ticket est encore ouvert.
 */
export function alertesAEnvoyer(donnees, maintenant = Date.now()) {
  return {
    ouvrir: donnees.incidents.filter((i) => i.fin === null && !i.ticket),
    fermer: donnees.incidents.filter((i) => i.fin !== null && i.ticket && !i.ticketFerme),
    maintenancesFinies: (donnees.maintenances ?? []).filter((m) => !m.terminee && Date.parse(m.fin) <= maintenant),
  }
}

/** Le ticket qui annonce un incident : titre, texte, étiquette. `dernier` : la dernière mesure du service. */
export function ticketOuverture(incident, nomService, dernier) {
  const majeur = incident.gravite === 'majeur'
  const lignes = [
    `**${majeur ? incident.titre : `${nomService} : temps de réponse élevés`}** depuis ${heureParis(incident.debut)} (heure de Paris), le ${jourParis(incident.debut)}.`,
    '',
    ...(dernier ? [`- Dernière vérification à ${heureParis(dernier.t)} : ${dernier.detail}.`] : []),
    `- Suivi en direct : ${ADRESSE_PAGE}`,
    '',
    'Pour afficher une explication sur la page (« Panne chez l’hébergeur, retour prévu vers 14 h »), répondez simplement à cet e-mail : votre réponse s’affichera avec l’incident.',
    '',
    'Ce ticket se fermera tout seul quand le service répondra de nouveau normalement.',
  ]
  return { titre: majeur ? `Panne en cours : ${incident.titre}` : `Lenteurs en cours : ${nomService}`, corps: lignes.join('\n'), etiquettes: [majeur ? 'panne' : 'lenteurs'] }
}

/** Le commentaire qui annonce la fin d'un incident, juste avant la fermeture de son ticket. */
export function commentaireFermeture(incident) {
  const duree = dureeTexte((Date.parse(incident.fin) - Date.parse(incident.debut)) / 60_000)
  return incident.gravite === 'majeur'
    ? `Rétabli à ${heureParis(incident.fin)} (heure de Paris), après ${duree} d’interruption.`
    : `Temps de réponse revenus à la normale à ${heureParis(incident.fin)} (heure de Paris), après ${duree}.`
}

/* ---------- maintenances annoncées et messages de l'équipe (tickets du dépôt) ---------- */

/** Écrit par l'équipe (propriétaire, membre ou collaborateur du dépôt), pas par n'importe qui : le dépôt est public. */
export const auteurSur = (x) => ['OWNER', 'MEMBER', 'COLLABORATOR'].includes(x?.author_association) && x?.user?.type !== 'Bot'

const PARTIES_PARIS = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

function partiesParis(ms) {
  const p = Object.fromEntries(PARTIES_PARIS.formatToParts(new Date(ms)).map((x) => [x.type, x.value]))
  return { annee: +p.year, mois: +p.month, jour: +p.day, heure: +p.hour, minute: +p.minute }
}

/** « 10/12/2026 20:00 » (aussi « 10/12 20h », « 10/12/26 à 20h30 »), heure de Paris, en instant (ms) ; null sinon. */
export function instantParis(texte, anneeParDefaut) {
  const m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\s*(?:à\s*)?(\d{1,2})\s*(?:[:hH]\s*(\d{2})?)?$/.exec(String(texte ?? '').trim())
  if (!m) return null
  const [jour, mois, heure, minute] = [+m[1], +m[2], +m[4], +(m[5] ?? 0)]
  const annee = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : anneeParDefaut
  if (mois < 1 || mois > 12 || jour < 1 || jour > 31 || heure > 23 || minute > 59) return null
  // l'heure de Paris a 1 h (hiver) ou 2 h (été) d'avance : on garde l'instant qui donne exactement cette heure-là
  for (const decalage of [1, 2]) {
    const t = Date.UTC(annee, mois - 1, jour, heure - decalage, minute)
    const p = partiesParis(t)
    if (p.annee === annee && p.mois === mois && p.jour === jour && p.heure === heure && p.minute === minute) return t
  }
  return null
}

/** Les réponses du formulaire « Maintenance prévue » (GitHub les écrit dans le ticket en sections « ### Question »). */
export function lireFormulaire(corps) {
  const sections = {}
  let courante = null
  for (const ligne of String(corps ?? '')
    .replace(/\r/g, '')
    .split('\n')) {
    const titre = /^###\s+(.+?)\s*$/.exec(ligne)
    if (titre) sections[(courante = titre[1])] = []
    else if (courante) sections[courante].push(ligne)
  }
  const texte = (nom) => {
    const t = (sections[nom] ?? []).join('\n').trim()
    return t === '_No response_' ? '' : t
  }
  const coches = (sections['Services concernés'] ?? []).flatMap((l) => {
    const m = /^\s*-\s*\[[xX]\]\s*(.+?)\s*$/.exec(l)
    return m ? [m[1]] : []
  })
  return { debut: texte('Début'), fin: texte('Fin'), services: coches, message: texte('Message affiché') }
}

/**
 * La maintenance d'un ticket « Maintenance prévue » : { maintenance } si le formulaire se lit, sinon { erreur } (la
 * réponse à écrire sur le ticket). `services` : ceux de la sonde ({ id, nom }).
 */
export function maintenanceDuTicket(ticket, services, maintenant) {
  const f = lireFormulaire(ticket.body)
  const annee = Number(dateParis(maintenant).slice(0, 4))
  const debut = instantParis(f.debut, annee)
  const fin = instantParis(f.fin, annee)
  const exemple = 'écrivez-la ainsi : 10/12/2026 20:00 (heure de Paris)'
  if (debut === null) return { erreur: `Je n’ai pas compris le début de la maintenance (« ${f.debut || 'vide'} ») : ${exemple}.` }
  if (fin === null) return { erreur: `Je n’ai pas compris la fin de la maintenance (« ${f.fin || 'vide'} ») : ${exemple}.` }
  if (fin <= debut) return { erreur: 'La fin de la maintenance doit venir après son début.' }
  if (fin - debut > 7 * 86_400_000) return { erreur: 'Une maintenance dure au plus 7 jours : vérifiez les dates.' }
  const titre =
    String(ticket.title ?? '')
      .replace(/^\s*maintenance(\s+prévue)?\s*:?\s*/i, '')
      .trim() || 'Maintenance prévue'
  return {
    maintenance: {
      id: `maintenance-${ticket.number}`,
      ticket: ticket.number,
      titre,
      debut: new Date(debut).toISOString(),
      fin: new Date(fin).toISOString(),
      services: f.services.flatMap((nom) => services.filter((s) => s.nom === nom).map((s) => s.id)),
      message: f.message.replace(/\s+/g, ' ').slice(0, 500),
    },
  }
}

/**
 * Met à jour les maintenances d'après les tickets « maintenance » (ouverts, et fermés depuis peu : annulée si fermée
 * avant son début, finie plus tôt si fermée pendant). Rend les formulaires illisibles à signaler (une fois chacun).
 */
export function appliquerTicketsMaintenance(donnees, tickets, services, maintenant) {
  donnees.maintenances ??= []
  donnees.ticketsSignales ??= []
  const aSignaler = []
  for (const t of tickets) {
    if (!auteurSur(t)) continue
    const existante = donnees.maintenances.find((m) => m.ticket === t.number)
    if (t.state === 'closed') {
      if (!existante || existante.terminee) continue
      const ferme = Date.parse(t.closed_at)
      if (ferme < Date.parse(existante.debut)) donnees.maintenances = donnees.maintenances.filter((m) => m !== existante)
      else Object.assign(existante, { terminee: true, ...(ferme < Date.parse(existante.fin) ? { fin: new Date(ferme).toISOString() } : {}) })
      continue
    }
    const lu = maintenanceDuTicket(t, services, maintenant)
    if (lu.erreur) {
      if (!donnees.ticketsSignales.includes(t.number)) aSignaler.push({ numero: t.number, texte: lu.erreur })
      continue
    }
    if (existante) Object.assign(existante, lu.maintenance)
    else donnees.maintenances.push(lu.maintenance)
  }
  return aSignaler
}

/** Le texte d'un commentaire, sans les citations d'une réponse par e-mail, sur une ligne de 500 caractères au plus. */
export function nettoyerMessage(corps) {
  const lignes = String(corps ?? '')
    .replace(/\r/g, '')
    .split('\n')
  const citation = lignes.findIndex((l) => /^(>|Le .+ a écrit\s*:|On .+ wrote:)/.test(l.trim()))
  return (citation >= 0 ? lignes.slice(0, citation) : lignes)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500)
}

/** Les messages de l'équipe : un commentaire sur le ticket d'un incident s'ajoute à l'incident (ou le met à jour). */
export function appliquerCommentaires(donnees, commentaires) {
  for (const c of commentaires) {
    if (!auteurSur(c)) continue
    const numero = Number(String(c.issue_url ?? '').split('/').pop())
    const incident = donnees.incidents.find((i) => i.ticket === numero)
    if (!incident) continue
    const texte = nettoyerMessage(c.body)
    incident.messages ??= []
    const existant = incident.messages.find((m) => m.id === c.id)
    if (!texte) incident.messages = incident.messages.filter((m) => m !== existant)
    else if (existant) existant.texte = texte
    else incident.messages.push({ id: c.id, t: c.created_at, texte })
  }
}

/* ---------- les services d'avant, réunis sous un seul (une fois pour toutes) ---------- */

/** Réunit les comptes de plusieurs services mesurés aux mêmes passages : une vérification échoue si l'une d'elles échoue. */
function reunirComptes(liste, sommes = []) {
  const total = Math.max(...liste.map((c) => c.total))
  // les échecs des parties, comptés comme s'ils tombaient à des passages différents (jamais moins d'échecs qu'en vrai)
  const echecs = Math.min(total, liste.reduce((n, c) => n + (c.total - c.ok), 0))
  const ok = total - echecs
  // le temps d'un passage réussi : celui de la partie la plus lente en moyenne
  const moyenne = Math.max(...liste.map((c) => (c.ok ? c.ms / c.ok : 0)))
  const reuni = { total, ok, lents: Math.max(...liste.map((c) => c.lents)), ms: Math.round(moyenne * ok) }
  for (const cle of sommes) reuni[cle] = liste.reduce((n, c) => n + (c[cle] ?? 0), 0)
  return reuni
}

/**
 * Réunit les mesures de services d'avant (`anciens`, leurs identifiants) sous un nouveau service, une seule fois
 * (noté dans `donnees.reunis`) : jours et mois (un passage échoue si l'une des parties échoue), courbe (le plus lent des
 * mêmes passages), incidents et maintenances. Les anciens identifiants sont ensuite libres. Rend vrai si la réunion a
 * eu lieu. Modifie `donnees`.
 */
export function reunirServices(donnees, anciens, nouveau, maintenant = Date.now()) {
  donnees.reunis ??= []
  if (donnees.reunis.includes(nouveau)) return false
  const presents = anciens.filter((id) => donnees.services[id])
  if (!presents.length) {
    // rien à réunir (des mesures toutes neuves) : c'est noté aussi, sinon les nouveaux services qui reprennent ces
    // noms (« plateforme », « connexion ») seraient pris pour des anciens au passage suivant
    donnees.reunis.push(nouveau)
    return false
  }
  const parties = presents.map((id) => donnees.services[id])

  const jours = {}
  for (const date of new Set(parties.flatMap((p) => Object.keys(p.jours ?? {})))) jours[date] = reunirComptes(parties.flatMap((p) => p.jours?.[date] ?? []))
  const parInstant = new Map()
  for (const [t, ms, ok] of parties.flatMap((p) => p.mesures ?? [])) {
    const avant = parInstant.get(t)
    parInstant.set(t, avant ? [t, Math.max(avant[1], ms), avant[2] && ok ? 1 : 0] : [t, ms, ok])
  }
  const dernier = parties.map((p) => p.dernier).filter(Boolean).sort((a, b) => Date.parse(b.t) - Date.parse(a.t))[0]
  donnees.services[nouveau] = {
    echecsDeSuite: 0,
    premierEchec: null,
    lentsDeSuite: 0,
    premierLent: null,
    jours,
    mesures: [...parInstant.values()].sort((a, b) => a[0] - b[0]),
    ...(dernier ? { dernier } : {}),
  }
  for (const id of presents) delete donnees.services[id]

  for (const comptes of Object.values(donnees.mois ?? {})) {
    const liste = anciens.flatMap((id) => comptes[id] ?? [])
    if (!liste.length) continue
    for (const id of anciens) delete comptes[id]
    comptes[nouveau] = reunirComptes(liste, ['incidents', 'minutesPanne', 'minutesLenteur'])
  }

  // les incidents passent au nouveau service ; un seul peut rester en cours (le plus ancien), les autres s'arrêtent ici
  let enCours = null
  for (const i of [...donnees.incidents].sort((a, b) => Date.parse(a.debut) - Date.parse(b.debut))) {
    if (!anciens.includes(i.service)) continue
    i.service = nouveau
    if (i.fin !== null) continue
    if (enCours) i.fin = new Date(maintenant).toISOString()
    else enCours = i
  }
  for (const m of donnees.maintenances ?? []) if (m.services.some((id) => anciens.includes(id))) m.services = [...new Set(m.services.map((id) => (anciens.includes(id) ? nouveau : id)))]

  donnees.reunis.push(nouveau)
  return true
}

/* ---------- 90 jours ---------- */

/** Oublie ce qui est sorti des 90 jours (les incidents en cours et les maintenances à venir restent). */
export function elaguer(donnees, maintenant) {
  const limite = decalerDate(dateParis(maintenant), -JOURS)
  for (const s of Object.values(donnees.services)) for (const date of Object.keys(s.jours)) if (date < limite) delete s.jours[date]
  const limiteCourbe = Math.round(maintenant / 1000) - JOURS_COURBE * 86_400
  for (const s of Object.values(donnees.services)) if (s.mesures) s.mesures = s.mesures.filter(([t]) => t >= limiteCourbe)
  donnees.incidents = donnees.incidents.filter((i) => i.fin === null || dateParis(Date.parse(i.fin)) >= limite)
  donnees.maintenances = (donnees.maintenances ?? []).filter((m) => dateParis(Date.parse(m.fin)) >= limite)
  // les comptes du mois : 24 mois
  const limiteMois = decalerMois(moisParis(maintenant), -24)
  for (const cle of Object.keys(donnees.mois ?? {})) if (cle < limiteMois) delete donnees.mois[cle]
}

/**
 * Le statut.json que lit la page : les 90 derniers jours (heure de Paris) des services publics déjà mesurés, avec leur
 * ligne d'explication, et les annonces.
 */
export function construireStatut(donnees, services, maintenant) {
  const aujourdhui = dateParis(maintenant)
  const dates = Array.from({ length: JOURS }, (_, k) => decalerDate(aujourdhui, k - (JOURS - 1)))
  const maintenances = [...(donnees.maintenances ?? [])].sort((a, b) => Date.parse(a.debut) - Date.parse(b.debut))
  const touche = (debut, fin, date) => dateParis(Date.parse(debut)) <= date && date <= dateParis(fin === null ? maintenant : Date.parse(fin))
  const messages = (liste) => (liste?.length ? { messages: liste.map(({ t, texte }) => ({ t, texte })) } : {})
  return {
    genereLe: donnees.derniere ?? new Date(maintenant).toISOString(),
    services: services
      .filter((def) => estPublic(def) && Object.keys(donnees.services[def.id]?.jours ?? {}).length > 0)
      .map((def) => {
        const s = donnees.services[def.id]
        const incidents = donnees.incidents.filter((i) => i.service === def.id)
        const ouvert = incidents.find((i) => i.fin === null)
        const siennes = maintenances.filter((m) => concerne(m, def.id) && Date.parse(m.debut) <= maintenant)
        const enMaintenanceMaintenant = siennes.some((m) => maintenant < Date.parse(m.fin))
        return {
          id: def.id,
          nom: def.nom,
          ...(def.description ? { description: def.description } : {}),
          etat: enMaintenanceMaintenant ? 'maintenance' : !ouvert ? 'operationnel' : ouvert.gravite === 'majeur' ? 'panne' : 'degrade',
          jours: dates.map((date) => {
            const j = s.jours[date]
            return {
              date,
              disponibilite: j?.total ? Math.round((j.ok / j.total) * 100_000) / 1000 : null,
              incidents: [
                ...incidents.filter((i) => touche(i.debut, i.fin, date)).map((i) => ({ id: i.id, titre: i.titre, gravite: i.gravite, debut: i.debut, fin: i.fin, ...messages(i.messages) })),
                ...siennes
                  .filter((m) => touche(m.debut, m.fin, date))
                  .map((m) => ({ id: m.id, titre: m.titre, gravite: 'maintenance', debut: m.debut, fin: m.fin, ...messages(m.message ? [{ t: m.debut, texte: m.message }] : []) })),
              ],
            }
          }),
        }
      }),
    annonces: maintenances.filter((m) => Date.parse(m.fin) > maintenant).map(({ id, titre, debut, fin, services: ids, message }) => ({ id, titre, debut, fin, services: ids, message })),
    objectif: OBJECTIF,
    rapports: construireRapports(donnees, services, maintenant),
  }
}

/* ---------- la courbe des temps de réponse ---------- */

const mediane = (valeurs) => {
  const v = [...valeurs].sort((a, b) => a - b)
  const m = v.length >> 1
  return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2)
}

/**
 * Le temps.json de la page : par service, les 24 dernières heures (chaque vérification : [instant en s, ms ou null
 * pour un échec]) et les 7 derniers jours (une médiane par heure : [heure en s, ms ou null, nombre d'échecs]).
 */
export function construireTemps(donnees, services, maintenant) {
  const depuis = Math.round(maintenant / 1000) - 86_400
  return {
    genereLe: donnees.derniere ?? new Date(maintenant).toISOString(),
    services: services
      .filter((def) => estPublic(def) && donnees.services[def.id]?.mesures?.length)
      .map((def) => {
        const mesures = donnees.services[def.id].mesures
        const heures = new Map()
        for (const [t, ms, ok] of mesures) {
          const h = Math.floor(t / 3600) * 3600
          const e = heures.get(h) ?? { ms: [], echecs: 0 }
          if (ok) e.ms.push(ms)
          else e.echecs++
          heures.set(h, e)
        }
        return {
          id: def.id,
          nom: def.nom,
          jour: mesures.filter(([t]) => t >= depuis).map(([t, ms, ok]) => [t, ok ? ms : null]),
          semaine: [...heures.entries()].sort((a, b) => a[0] - b[0]).map(([h, e]) => [h, e.ms.length ? mediane(e.ms) : null, e.echecs]),
        }
      }),
  }
}

/* ---------- le rapport mensuel ---------- */

/** Le mois (AAAA-MM) d'un instant, à l'heure de Paris. */
export const moisParis = (ms) => dateParis(ms).slice(0, 7)

/** Décale un mois AAAA-MM. */
export function decalerMois(cle, n) {
  const [a, m] = cle.split('-').map(Number)
  return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7)
}

const NOM_MOIS = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
/** « décembre 2026 ». */
export const libelleMois = (cle) => NOM_MOIS.format(new Date(`${cle}-15T12:00:00Z`))

/** Les comptes d'un service pour le mois d'un instant (créés au besoin). */
export function compteMois(donnees, idService, ms) {
  const mois = ((donnees.mois ??= {})[moisParis(ms)] ??= {})
  return (mois[idService] ??= { total: 0, ok: 0, lents: 0, ms: 0, incidents: 0, minutesPanne: 0, minutesLenteur: 0 })
}

/** « 99,98 % » : tronqué, jamais arrondi vers le haut. */
export function pourcent(v) {
  if (v >= 100) return '100\u00a0%'
  return `${(Math.floor(Math.max(0, v) * 100 + 1e-6) / 100).toFixed(2).replace('.', ',')}\u00a0%`
}

/** La disponibilité d'un service sur un mois (null sans mesure). */
const disponibiliteMois = (c) => (c?.total ? (c.ok / c.total) * 100 : null)

/** Les mois du tableau de la page, du plus récent au plus ancien (12 au plus), le mois en cours compris. */
export function construireRapports(donnees, services, maintenant) {
  const courant = moisParis(maintenant)
  return Object.keys(donnees.mois ?? {})
    .sort()
    .reverse()
    .slice(0, 12)
    .map((cle) => ({
      mois: cle,
      enCours: cle === courant,
      services: services
        .filter((s) => estPublic(s) && donnees.mois[cle][s.id])
        .map((s) => {
          const c = donnees.mois[cle][s.id]
          const d = disponibiliteMois(c)
          return { id: s.id, nom: s.nom, disponibilite: d === null ? null : Math.round(d * 1000) / 1000, incidents: c.incidents, minutesPanne: Math.round(c.minutesPanne) }
        }),
    }))
}

/** Le mois dont le rapport est à envoyer : le mois précédent, une seule fois ; null sinon. */
export function rapportAEnvoyer(donnees, maintenant) {
  const precedent = decalerMois(moisParis(maintenant), -1)
  return donnees.mois?.[precedent] && !(donnees.rapportsEnvoyes ?? []).includes(precedent) ? precedent : null
}

const JOUR_MOIS_PARIS = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long' })

/** Le ticket du rapport mensuel : un tableau par service, puis les incidents et les maintenances du mois. */
export function ticketRapport(donnees, services, mois) {
  const comptes = donnees.mois?.[mois] ?? {}
  const lignes = services
    .filter((s) => estPublic(s) && comptes[s.id])
    .map((s) => {
      const c = comptes[s.id]
      const d = disponibiliteMois(c)
      const atteint = d !== null && d >= OBJECTIF
      // un état (lenteur: false) n'a pas de temps de réponse à montrer
      const moyenne = c.ok && s.lenteur !== false ? `${Math.round(c.ms / c.ok)}\u00a0ms` : '—'
      return `| ${s.nom} | ${d === null ? '—' : pourcent(d)} | ${d === null ? '—' : atteint ? 'atteint' : '**non atteint**'} | ${c.incidents} | ${c.minutesPanne >= 1 ? dureeTexte(c.minutesPanne) : 'aucune'} | ${moyenne} |`
    })
  const nom = (id) => services.find((s) => s.id === id)?.nom ?? id
  const duMois = (debut) => moisParis(Date.parse(debut)) === mois
  // les incidents des services absents de la page (la bêta) restent dans leurs propres tickets
  const publics = new Set(services.filter(estPublic).map((s) => s.id))
  const incidents = donnees.incidents
    .filter((i) => duMois(i.debut) && publics.has(i.service))
    .sort((a, b) => Date.parse(a.debut) - Date.parse(b.debut))
    .map((i) => {
      const message = i.messages?.at(-1)?.texte
      const duree = i.fin ? `${dureeTexte((Date.parse(i.fin) - Date.parse(i.debut)) / 60_000)} (${heureParis(i.debut)} – ${heureParis(i.fin)})` : `en cours depuis ${heureParis(i.debut)}`
      return `- ${JOUR_MOIS_PARIS.format(new Date(i.debut))}, ${nom(i.service)} : ${i.gravite === 'majeur' ? 'panne' : 'lenteurs'}, ${duree}.${message ? ` Message : « ${message} »` : ''}`
    })
  const maintenances = (donnees.maintenances ?? [])
    .filter((m) => duMois(m.debut))
    .map((m) => `- ${JOUR_MOIS_PARIS.format(new Date(m.debut))} (${heureParis(m.debut)} – ${heureParis(m.fin)}) : ${m.titre}${m.services.length ? `, ${m.services.map(nom).join(', ')}` : ''}.`)
  const corps = [
    `Disponibilité de **${libelleMois(mois)}** (heure de Paris), mesurée toutes les 5 minutes environ. Objectif : ${String(OBJECTIF).replace('.', ',')} % par service.`,
    '',
    '| Service | Disponibilité | Objectif | Incidents | Interruptions | Temps de réponse moyen |',
    '|---|---|---|---|---|---|',
    ...lignes,
    '',
    '**Incidents du mois**',
    '',
    ...(incidents.length ? incidents : ['Aucun incident.']),
    '',
    '**Maintenances du mois**',
    '',
    ...(maintenances.length ? maintenances : ['Aucune maintenance.']),
    '',
    `Le détail jour par jour : ${ADRESSE_PAGE}`,
  ]
  return { titre: `Rapport de disponibilité : ${libelleMois(mois)}`, corps: corps.join('\n'), etiquettes: ['rapport'] }
}
