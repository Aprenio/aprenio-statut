// Les règles de la sonde (fonctions pures, essayées par regles.test.mjs) : les compteurs du jour (heure de Paris),
// l'ouverture et la fermeture automatiques des incidents, et le statut.json que lit la page.
// - Panne majeure : deux échecs de suite (pas de réponse, une erreur ou une page inattendue) ; elle commence au
//   premier échec et se termine à la première réponse.
// - Incident mineur : deux réponses lentes de suite (plus de 3 secondes) ; il se termine à la première réponse
//   rapide, ou laisse la place à une panne majeure.
// - Disponibilité d'un jour : la part des vérifications réussies.

export const SEUIL_LENT_MS = 3000
export const ECHECS_AVANT_PANNE = 2
export const LENTS_AVANT_INCIDENT = 2
export const JOURS = 90

const PARIS = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' })

/** La date (AAAA-MM-JJ) d'un instant, à l'heure de Paris. */
export const dateParis = (ms) => PARIS.format(new Date(ms))

/** Décale une date AAAA-MM-JJ de quelques jours (calcul en UTC : aucun piège au changement d'heure). */
export function decalerDate(date, jours) {
  const [a, m, j] = date.split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, j + jours)).toISOString().slice(0, 10)
}

/** Les données d'un premier passage. */
export const donneesVides = () => ({ version: 1, derniere: null, services: {}, incidents: [] })

/**
 * Ajoute la mesure d'un service et ouvre ou ferme ses incidents. `def` : { id, nom } ;
 * `mesure` : { t (instant en ms), ok, ms (durée de la réponse), detail }. Modifie `donnees`.
 */
export function appliquerMesure(donnees, def, mesure) {
  const s = (donnees.services[def.id] ??= { echecsDeSuite: 0, premierEchec: null, lentsDeSuite: 0, premierLent: null, jours: {} })
  const jour = (s.jours[dateParis(mesure.t)] ??= { total: 0, ok: 0, lents: 0, ms: 0 })
  const instant = new Date(mesure.t).toISOString()
  s.dernier = { t: instant, ok: mesure.ok, ms: mesure.ms, detail: mesure.detail }
  const ouvert = () => donnees.incidents.find((i) => i.service === def.id && i.fin === null)
  const ouvrir = (gravite, debut) =>
    donnees.incidents.push({
      id: `${def.id}-${debut}`,
      service: def.id,
      titre: gravite === 'majeur' ? `${def.nom} inaccessible` : 'Temps de réponse élevés',
      gravite,
      debut,
      fin: null,
    })
  jour.total++

  if (!mesure.ok) {
    s.echecsDeSuite++
    s.lentsDeSuite = 0
    s.premierLent = null
    if (s.echecsDeSuite === 1) s.premierEchec = instant
    if (s.echecsDeSuite >= ECHECS_AVANT_PANNE) {
      const i = ouvert()
      if (i?.gravite === 'mineur') i.fin = s.premierEchec // les lenteurs ont tourné à la panne
      if (i?.gravite !== 'majeur') ouvrir('majeur', s.premierEchec)
    }
    return
  }

  jour.ok++
  jour.ms += mesure.ms
  s.echecsDeSuite = 0
  s.premierEchec = null
  const lent = mesure.ms > SEUIL_LENT_MS
  if (lent) {
    jour.lents++
    s.lentsDeSuite++
    if (s.lentsDeSuite === 1) s.premierLent = instant
  } else {
    s.lentsDeSuite = 0
    s.premierLent = null
  }
  const i = ouvert()
  if (i && (i.gravite === 'majeur' || !lent)) i.fin = instant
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

/** Les tickets à ouvrir (incident en cours sans ticket) et à fermer (incident terminé dont le ticket est ouvert). */
export function alertesAEnvoyer(donnees) {
  return {
    ouvrir: donnees.incidents.filter((i) => i.fin === null && !i.ticket),
    fermer: donnees.incidents.filter((i) => i.fin !== null && i.ticket && !i.ticketFerme),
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

/** Oublie ce qui est sorti des 90 jours (les incidents en cours restent). */
export function elaguer(donnees, maintenant) {
  const limite = decalerDate(dateParis(maintenant), -JOURS)
  for (const s of Object.values(donnees.services)) for (const date of Object.keys(s.jours)) if (date < limite) delete s.jours[date]
  donnees.incidents = donnees.incidents.filter((i) => i.fin === null || dateParis(Date.parse(i.fin)) >= limite)
}

/** Le statut.json que lit la page : les 90 derniers jours (heure de Paris) des services déjà mesurés. */
export function construireStatut(donnees, services, maintenant) {
  const aujourdhui = dateParis(maintenant)
  const dates = Array.from({ length: JOURS }, (_, k) => decalerDate(aujourdhui, k - (JOURS - 1)))
  return {
    genereLe: donnees.derniere ?? new Date(maintenant).toISOString(),
    services: services
      .filter((def) => Object.keys(donnees.services[def.id]?.jours ?? {}).length > 0)
      .map((def) => {
        const s = donnees.services[def.id]
        const incidents = donnees.incidents.filter((i) => i.service === def.id)
        const ouvert = incidents.find((i) => i.fin === null)
        return {
          id: def.id,
          nom: def.nom,
          etat: !ouvert ? 'operationnel' : ouvert.gravite === 'majeur' ? 'panne' : 'degrade',
          jours: dates.map((date) => {
            const j = s.jours[date]
            return {
              date,
              disponibilite: j?.total ? Math.round((j.ok / j.total) * 100_000) / 1000 : null,
              incidents: incidents
                .filter((i) => dateParis(Date.parse(i.debut)) <= date && date <= dateParis(i.fin === null ? maintenant : Date.parse(i.fin)))
                .map(({ id, titre, gravite, debut, fin }) => ({ id, titre, gravite, debut, fin })),
            }
          }),
        }
      }),
  }
}
