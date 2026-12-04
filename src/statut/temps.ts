/* =====================================================================
   TEMPS DE RÉPONSE (Kevin, 04/12/2026, amélioration 4 de la page d'état) : la forme de temps.json (écrit par la sonde
   à chaque passage), sa lecture, et les calculs de la courbe : l'échelle commune à tous les services, la médiane, le
   plus lent, les échecs, les valeurs par heure (24 heures) ou par jour (7 jours) du tableau.
   ===================================================================== */
import { dateLocale } from './modele'

/** 24 heures : chaque vérification, [instant en secondes, durée en ms ou null pour un échec]. */
export type PointMesure = [t: number, ms: number | null]
/** 7 jours : une médiane par heure, [heure en secondes, durée en ms ou null, nombre d'échecs]. */
export type PointHeure = [t: number, ms: number | null, echecs: number]

export interface TempsService {
  id: string
  nom: string
  jour: PointMesure[]
  semaine: PointHeure[]
}

export interface Temps {
  genereLe: string
  services: TempsService[]
}

export type Periode = 'jour' | 'semaine'

/** Un point de la courbe, quelle que soit la période. */
export interface Point {
  t: number
  ms: number | null
  echecs: number
}

/** La durée couverte par chaque période, en secondes. */
export const DUREE_PERIODE: Readonly<Record<Periode, number>> = { jour: 86_400, semaine: 7 * 86_400 }
/** Au-delà de cet écart entre deux points, la courbe s'interrompt (la sonde n'est pas passée). */
export const TROU_PERIODE: Readonly<Record<Periode, number>> = { jour: 20 * 60, semaine: 3 * 3600 }
/** Le seuil de lenteur de la sonde : au-delà, une réponse est lente. */
export const SEUIL_LENT_MS = 3000

const nombre = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const objet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Lit temps.json ; les points illisibles sont écartés, un fichier illisible donne une liste vide. */
export function lireTemps(brut: unknown): Temps {
  if (!objet(brut) || !Array.isArray(brut.services)) return { genereLe: new Date().toISOString(), services: [] }
  const services = brut.services.flatMap((s): TempsService[] => {
    if (!objet(s) || typeof s.id !== 'string' || typeof s.nom !== 'string') return []
    const jour = (Array.isArray(s.jour) ? s.jour : []).flatMap((p): PointMesure[] => (Array.isArray(p) && nombre(p[0]) && (p[1] === null || nombre(p[1])) ? [[p[0], p[1]]] : []))
    const semaine = (Array.isArray(s.semaine) ? s.semaine : []).flatMap((p): PointHeure[] =>
      Array.isArray(p) && nombre(p[0]) && (p[1] === null || nombre(p[1])) ? [[p[0], p[1], nombre(p[2]) ? p[2] : 0]] : [],
    )
    return [{ id: s.id, nom: s.nom, jour, semaine }]
  })
  return { genereLe: typeof brut.genereLe === 'string' && !Number.isNaN(Date.parse(brut.genereLe)) ? brut.genereLe : new Date().toISOString(), services }
}

/** Les points d'un service pour une période, dans l'ordre du temps. */
export function pointsDe(s: TempsService, periode: Periode): Point[] {
  const points = periode === 'jour' ? s.jour.map(([t, ms]) => ({ t, ms, echecs: ms === null ? 1 : 0 })) : s.semaine.map(([t, ms, echecs]) => ({ t, ms, echecs }))
  return points.sort((a, b) => a.t - b.t)
}

export function mediane(valeurs: readonly number[]): number | null {
  if (!valeurs.length) return null
  const v = [...valeurs].sort((a, b) => a - b)
  const m = v.length >> 1
  return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2)
}

const PALIERS = [100, 200, 250, 500, 1000, 1500, 2000, 2500, 5000, 10_000]

/**
 * Le haut de l'échelle, commun à tous les services (pour les comparer d'un coup d'œil) : le palier rond juste
 * au-dessus de la plus haute valeur, 10 s au plus (au-delà, la sonde compte un échec). Une lenteur se voit à sa vraie
 * hauteur.
 */
export function echelleCommune(points: readonly Point[]): number {
  const haut = points.reduce((max, p) => (p.ms !== null && p.ms > max ? p.ms : max), 0)
  return PALIERS.find((p) => p >= haut) ?? PALIERS[PALIERS.length - 1]
}

/** « 312 ms », « 1,2 s », « 10 s ». */
export function formatMs(ms: number): string {
  if (Math.round(ms) < 1000) return `${Math.round(ms)} ms`
  const s = Math.round(ms / 100) / 10
  return `${String(s).replace('.', ',')} s`
}

/** Médiane, plus lent (et quand), nombre d'échecs d'une série. */
export function resumeTemps(points: readonly Point[]): { mediane: number | null; plusLent: Point | null; echecs: number } {
  const reussis = points.filter((p) => p.ms !== null)
  const plusLent = reussis.reduce<Point | null>((max, p) => (max === null || (p.ms ?? 0) > (max.ms ?? 0) ? p : max), null)
  return { mediane: mediane(reussis.map((p) => p.ms ?? 0)), plusLent, echecs: points.reduce((n, p) => n + p.echecs, 0) }
}

/** Le tableau des valeurs : la médiane par heure (24 heures) ou par jour (7 jours), du plus récent au plus ancien. */
export function valeursRegroupees(points: readonly Point[], periode: Periode): { cle: string; t: number; ms: number | null; echecs: number }[] {
  const groupes = new Map<string, { t: number; ms: number[]; echecs: number }>()
  for (const p of points) {
    const cle = periode === 'jour' ? `${dateLocale(p.t * 1000)} ${new Date(p.t * 1000).getHours()}` : dateLocale(p.t * 1000)
    const g = groupes.get(cle) ?? { t: p.t, ms: [], echecs: 0 }
    if (p.ms !== null) g.ms.push(p.ms)
    g.echecs += p.echecs
    groupes.set(cle, g)
  }
  return [...groupes.entries()].map(([cle, g]) => ({ cle, t: g.t, ms: mediane(g.ms), echecs: g.echecs })).sort((a, b) => b.t - a.t)
}

/** Lit temps.json à son adresse (recalculée à chaque lecture pour passer outre les caches). */
export function chargeurTemps(url: string | (() => string)): (signal: AbortSignal) => Promise<Temps> {
  return async (signal) => {
    const r = await fetch(typeof url === 'function' ? url() : url, { signal, cache: 'no-store', headers: { Accept: 'application/json' } })
    if (!r.ok) throw new Error(`Le serveur a répondu ${r.status}.`)
    return lireTemps(await r.json())
  }
}
