/* =====================================================================
   ÉTAT DES SERVICES — données de démonstration : 90 jours réalistes pour trois services, avec trois incidents passés
   (dont une coupure de la base de données qui a aussi rendu l'application inaccessible, expliquée par un message de
   l'équipe), une maintenance passée, une maintenance prévue dans trois jours, et un incident en cours sur l'API, qui
   se résout tout seul deux minutes après l'ouverture de la page, pour voir la mise à jour en direct.
   Déterministes : mêmes instants, mêmes données. Une panne majeure compte pour toute sa durée dans la disponibilité,
   un incident mineur (lenteurs) pour 30 % de la sienne.
   ===================================================================== */
import type { Chargeur } from './api'
import { NB_JOURS, dateLocale, decalerDate, dureeMinutes, type Annonce, type Gravite, type Incident, type Jour, type ReponseStatut } from './modele'

/** Part de la durée d'un incident mineur comptée comme indisponibilité. */
export const POIDS_MINEUR = 0.3
const MINUTE = 60_000
const MINUTES_PAR_JOUR = 24 * 60

const SERVICES = [
  { id: 'api', nom: 'API', suiviDepuis: NB_JOURS },
  { id: 'web', nom: 'Application Web', suiviDepuis: NB_JOURS },
  // surveillée depuis 85 jours seulement : les 5 premiers jours sont gris
  { id: 'base', nom: 'Base de données', suiviDepuis: 85 },
] as const

interface IncidentPasse {
  service: string
  id: string
  /** il y a combien de jours */
  ilYA: number
  /** heure de début, HH:MM */
  heure: string
  /** durée en minutes */
  duree: number
  gravite: Gravite
  titre: string
  /** le message de l'équipe, 20 minutes après le début */
  message?: string
}

const INCIDENTS_PASSES: readonly IncidentPasse[] = [
  { service: 'api', id: 'api-latence', ilYA: 71, heure: '14:05', duree: 38, gravite: 'mineur', titre: 'Latence élevée sur l’API' },
  {
    service: 'base',
    id: 'base-coupure',
    ilYA: 43,
    heure: '02:17',
    duree: 47,
    gravite: 'majeur',
    titre: 'Base de données indisponible après un redémarrage imprévu',
    message: 'Redémarrage imprévu chez notre hébergeur : aucune donnée n’a été perdue.',
  },
  { service: 'web', id: 'web-coupure', ilYA: 43, heure: '02:19', duree: 44, gravite: 'majeur', titre: 'Application inaccessible pendant la coupure de la base de données' },
  { service: 'web', id: 'web-lenteurs', ilYA: 12, heure: '09:40', duree: 85, gravite: 'mineur', titre: 'Lenteurs au chargement des pages' },
]

/** Une maintenance passée (la base et l'application, il y a 20 jours) et une maintenance prévue dans 3 jours. */
const MAINTENANCE_PASSEE = {
  id: 'maintenance-base',
  services: ['base', 'web'],
  ilYA: 20,
  heure: '22:00',
  duree: 40,
  titre: 'Mise à jour de la base de données',
  message: 'L’application et la base sont indisponibles pendant la mise à jour.',
}
const MAINTENANCE_PREVUE = { id: 'maintenance-web', services: ['web'], dans: 3, heure: '20:00', duree: 60, titre: 'Mise à jour de l’application', message: 'L’application web sera indisponible pendant une heure.' }

/** L'incident en cours : commencé 23 minutes avant l'ouverture de la page, résolu 2 minutes après. */
const EN_COURS = { service: 'api', id: 'api-temps-de-reponse', avant: 23, apres: 2, gravite: 'mineur' as Gravite, titre: 'Temps de réponse élevés' }

/** L'instant local d'une date AAAA-MM-JJ à HH:MM. */
function instantLocal(date: string, heure: string): number {
  const [a, m, j] = date.split('-').map(Number)
  const [h, min] = heure.split(':').map(Number)
  return new Date(a, m - 1, j, h, min).getTime()
}

/** Disponibilité d'un jour selon ses incidents (une maintenance annoncée ne compte pas), arrondie au millième. */
function disponibilite(incidents: readonly Incident[], maintenant: number): number {
  const poids = { majeur: 1, mineur: POIDS_MINEUR, maintenance: 0 } as const
  const perdues = incidents.reduce((total, i) => total + dureeMinutes(i, maintenant) * poids[i.gravite], 0)
  return Math.round((100 - (perdues / MINUTES_PAR_JOUR) * 100) * 1000) / 1000
}

/** La réponse qu'enverrait GET /api/status à l'instant `maintenant`, la page ayant été ouverte à `ouverture`. */
export function genererDemo(maintenant: number, ouverture: number = maintenant): ReponseStatut {
  const aujourdhui = dateLocale(maintenant)
  const debutEnCours = Math.max(instantLocal(aujourdhui, '00:01'), ouverture - EN_COURS.avant * MINUTE)
  const finEnCours = ouverture + EN_COURS.apres * MINUTE
  const enCours: Incident = {
    id: EN_COURS.id,
    titre: EN_COURS.titre,
    gravite: EN_COURS.gravite,
    debut: new Date(debutEnCours).toISOString(),
    fin: maintenant >= finEnCours ? new Date(finEnCours).toISOString() : null,
  }

  return {
    genereLe: new Date(maintenant).toISOString(),
    services: SERVICES.map((s) => ({
      id: s.id,
      nom: s.nom,
      jours: Array.from({ length: NB_JOURS }, (_, k): Jour => {
        const ilYA = NB_JOURS - 1 - k
        const date = decalerDate(aujourdhui, -ilYA)
        if (ilYA >= s.suiviDepuis) return { date, disponibilite: null, incidents: [] }
        const incidents: Incident[] = INCIDENTS_PASSES.filter((i) => i.service === s.id && i.ilYA === ilYA).map((i) => {
          const debut = instantLocal(date, i.heure)
          return {
            id: i.id,
            titre: i.titre,
            gravite: i.gravite,
            debut: new Date(debut).toISOString(),
            fin: new Date(debut + i.duree * MINUTE).toISOString(),
            ...(i.message ? { messages: [{ t: new Date(debut + 20 * MINUTE).toISOString(), texte: i.message }] } : {}),
          }
        })
        if (ilYA === MAINTENANCE_PASSEE.ilYA && MAINTENANCE_PASSEE.services.includes(s.id)) {
          const debut = instantLocal(date, MAINTENANCE_PASSEE.heure)
          incidents.push({
            id: MAINTENANCE_PASSEE.id,
            titre: MAINTENANCE_PASSEE.titre,
            gravite: 'maintenance',
            debut: new Date(debut).toISOString(),
            fin: new Date(debut + MAINTENANCE_PASSEE.duree * MINUTE).toISOString(),
            messages: [{ t: new Date(debut).toISOString(), texte: MAINTENANCE_PASSEE.message }],
          })
        }
        if (ilYA === 0 && s.id === EN_COURS.service) incidents.push(enCours)
        return { date, disponibilite: disponibilite(incidents, maintenant), incidents }
      }),
    })),
    annonces: [annoncePrevue(aujourdhui)],
  }
}

/** La maintenance prévue dans 3 jours, de 20:00 à 21:00. */
function annoncePrevue(aujourdhui: string): Annonce {
  const debut = instantLocal(decalerDate(aujourdhui, MAINTENANCE_PREVUE.dans), MAINTENANCE_PREVUE.heure)
  return {
    id: MAINTENANCE_PREVUE.id,
    titre: MAINTENANCE_PREVUE.titre,
    debut: new Date(debut).toISOString(),
    fin: new Date(debut + MAINTENANCE_PREVUE.duree * MINUTE).toISOString(),
    services: MAINTENANCE_PREVUE.services,
    message: MAINTENANCE_PREVUE.message,
  }
}

/** Remplace GET /api/status pendant la démonstration (avec un petit délai, comme un vrai réseau). */
export function chargeurDemo(ouverture: number = Date.now(), delaiMs = 400): Chargeur {
  return (signal) =>
    new Promise((resoudre, rejeter) => {
      const minuteur = setTimeout(() => resoudre(genererDemo(Date.now(), ouverture)), delaiMs)
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(minuteur)
          rejeter(new DOMException('Demande annulée', 'AbortError'))
        },
        { once: true },
      )
    })
}
