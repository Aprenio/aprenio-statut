/* =====================================================================
   ÉTAT DES SERVICES — le branchement sur le serveur : GET /api/status. La réponse est vérifiée et remise en forme
   ici, et seulement ici : pour un serveur qui répond sous une autre forme, on n'adapte que `lireReponse`.
   ===================================================================== */
import type { EtatService, Gravite, Incident, Jour, ReponseStatut, Service } from './modele'

/** Ce qui fournit les données : reçoit un signal d'annulation, rend une réponse vérifiée. */
export type Chargeur = (signal: AbortSignal) => Promise<ReponseStatut>

/** Une erreur dont le message (en français) peut s'afficher tel quel. */
export class ErreurStatut extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ErreurStatut'
  }
}

/** GET /api/status (ou une autre adresse, éventuellement recalculée à chaque lecture), sans cache. */
export function chargeurApi(url: string | (() => string) = '/api/status', init: RequestInit = {}): Chargeur {
  return async (signal) => {
    const headers = new Headers(init.headers)
    if (!headers.has('Accept')) headers.set('Accept', 'application/json')
    let reponse: Response
    try {
      reponse = await fetch(typeof url === 'function' ? url() : url, { ...init, headers, signal, cache: 'no-store' })
    } catch (e) {
      if (signal.aborted) throw e
      throw new ErreurStatut('Le serveur ne répond pas.')
    }
    if (!reponse.ok) throw new ErreurStatut(`Le serveur a répondu ${reponse.status}.`)
    let brut: unknown
    try {
      brut = await reponse.json()
    } catch {
      throw new ErreurStatut('La réponse du serveur est illisible.')
    }
    return lireReponse(brut)
  }
}

const ETATS: readonly unknown[] = ['operationnel', 'degrade', 'panne']
const GRAVITES: readonly unknown[] = ['mineur', 'majeur']
const DATE = /^\d{4}-\d{2}-\d{2}$/

const objet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const texte = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''
const instant = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v))

function lireIncident(v: unknown): Incident | null {
  if (!objet(v)) return null
  const { id, titre, gravite, debut } = v
  const fin = v.fin === null || v.fin === undefined ? null : instant(v.fin) ? v.fin : undefined
  if (!texte(id) || !texte(titre) || !GRAVITES.includes(gravite) || !instant(debut) || fin === undefined) return null
  return { id, titre, gravite: gravite as Gravite, debut, fin }
}

function lireJour(v: unknown): Jour | null {
  if (!objet(v) || typeof v.date !== 'string' || !DATE.test(v.date)) return null
  const d = v.disponibilite
  const disponibilite = typeof d === 'number' && Number.isFinite(d) ? Math.min(100, Math.max(0, d)) : null
  const incidents = Array.isArray(v.incidents) ? v.incidents.map(lireIncident).filter((i): i is Incident => i !== null) : []
  return { date: v.date, disponibilite, incidents }
}

function lireService(v: unknown): Service | null {
  if (!objet(v)) return null
  const { id, nom, etat } = v
  if (!texte(id) || !texte(nom) || !Array.isArray(v.jours)) return null
  const jours = v.jours
    .map(lireJour)
    .filter((j): j is Jour => j !== null)
    .sort((a, b) => a.date.localeCompare(b.date))
  return ETATS.includes(etat) ? { id, nom, etat: etat as EtatService, jours } : { id, nom, jours }
}

/**
 * Vérifie une réponse brute et la remet en forme : un jour ou un incident illisible est écarté (le jour devient
 * gris), une disponibilité hors de 0-100 est ramenée dans les bornes, une réponse inutilisable lève une ErreurStatut.
 */
export function lireReponse(brut: unknown): ReponseStatut {
  if (!objet(brut) || !Array.isArray(brut.services)) throw new ErreurStatut('La réponse du serveur ne contient pas la liste des services.')
  const services = brut.services.map(lireService).filter((s): s is Service => s !== null)
  if (!services.length) throw new ErreurStatut('Aucun service lisible dans la réponse du serveur.')
  return { genereLe: instant(brut.genereLe) ? brut.genereLe : new Date().toISOString(), services }
}
