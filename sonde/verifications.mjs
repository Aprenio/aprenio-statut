// Les vérifications de la sonde (essayées par verifications.test.mjs), selon le service (services.mjs) :
// - une adresse : une réponse arrive à temps, sans erreur, avec le repère attendu ;
// - plusieurs adresses (parties) : toutes doivent répondre ; le temps compté est celui de la plus lente ;
// - l'état de santé de la plateforme (GET /api/health, public, sans détails) : lu une seule fois par passage et partagé
//   entre les services qui en dépendent (la plateforme, les envois, les fichiers) ;
// - le parcours d'un utilisateur, sur la bêta seulement, quand le compte d'essai existe (secrets SONDE_BETA_EMAIL et
//   SONDE_BETA_MOT_DE_PASSE) : se connecter, lire sa session, se déconnecter. Le compte d'essai n'a aucun rôle : il ne
//   voit rien, n'apparaît nulle part et n'a pas de double vérification.
// Un échec est revérifié une fois, 5 secondes plus tard : un raté passager ne compte pas. Une mesure « null » : rien à
// mesurer à ce passage (l'état de santé ne dit rien de ce service), le jour n'en tient pas compte.

export const DELAI_MS = 10_000
const AGENT = 'Sonde de statut Aprenio (github.com/Aprenio/aprenio-statut)'

/** Les causes d'échec réseau, en clair (elles apparaissent dans les tickets d'alerte). */
const CAUSES = {
  ENOTFOUND: 'adresse introuvable',
  EAI_AGAIN: 'adresse introuvable',
  ECONNREFUSED: 'connexion refusée',
  ECONNRESET: 'connexion coupée',
  ETIMEDOUT: 'délai dépassé',
  UND_ERR_CONNECT_TIMEOUT: 'délai de connexion dépassé',
  UND_ERR_SOCKET: 'connexion coupée',
  CERT_HAS_EXPIRED: 'certificat expiré',
  ERR_TLS_CERT_ALTNAME_INVALID: 'certificat invalide',
}

function chronometre() {
  const debut = performance.now()
  return () => Math.round(performance.now() - debut)
}

function echecReseau(e, ms) {
  const code = e?.cause?.code
  return { ok: false, ms, detail: e?.name === 'TimeoutError' ? `pas de réponse en ${DELAI_MS / 1000} s` : `injoignable (${CAUSES[code] ?? code ?? 'erreur réseau'})` }
}

/** Une adresse : une réponse arrive à temps, sans erreur, avec le repère attendu (`cle` : la clé publique de Supabase). */
export async function verifier(def, cle) {
  const entetes = { 'User-Agent': AGENT }
  if (def.cle) {
    entetes.apikey = cle
    if (cle.startsWith('eyJ')) entetes.Authorization = `Bearer ${cle}` // ancienne clé « anon »
  }
  const duree = chronometre()
  try {
    const reponse = await fetch(def.url, { headers: entetes, signal: AbortSignal.timeout(DELAI_MS), redirect: 'follow' })
    const texte = await reponse.text()
    if (!reponse.ok) return { ok: false, ms: duree(), detail: `erreur ${reponse.status}` }
    if (def.contient && !texte.includes(def.contient)) return { ok: false, ms: duree(), detail: 'page inattendue' }
    return { ok: true, ms: duree(), detail: `réponse ${reponse.status}` }
  } catch (e) {
    return echecReseau(e, duree())
  }
}

/** Plusieurs adresses, vérifiées ensemble : toutes doivent répondre ; sans la clé, les parties qui en ont besoin attendent. */
export async function verifierParties(parties, cle) {
  const actives = parties.filter((p) => !p.cle || cle)
  const resultats = await Promise.all(actives.map(async (p) => ({ p, m: await verifier(p, cle) })))
  const ms = Math.max(0, ...resultats.map(({ m }) => m.ms))
  const echecs = resultats.filter(({ m }) => !m.ok)
  if (echecs.length) return { ok: false, ms, detail: echecs.map(({ p, m }) => `${p.nom} : ${m.detail}`).join(' ; ') }
  return { ok: true, ms, detail: `${resultats.length === 1 ? 'réponse' : `${resultats.length} réponses`} sans erreur` }
}

/* ---------- l'état de santé de la plateforme (/api/health) ---------- */

/**
 * GET <adresse>/api/health : { ok (réponse 200), ms, statut (code HTTP, null sans réponse), corps (le JSON, null s'il
 * est illisible), detail }. 503 quand la base de données ou Redis est en panne : le corps dit alors lesquels.
 */
export async function lireSante(adresse) {
  const duree = chronometre()
  try {
    const reponse = await fetch(`${adresse}/api/health`, { headers: { 'User-Agent': AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(DELAI_MS) })
    const texte = await reponse.text()
    const ms = duree()
    let corps = null
    try {
      corps = JSON.parse(texte)
    } catch {
      // une page d'erreur à la place de l'état de santé
    }
    if (!corps || typeof corps !== 'object' || Array.isArray(corps)) return { ok: false, ms, statut: reponse.status, corps: null, detail: reponse.ok ? 'réponse illisible' : `erreur ${reponse.status}` }
    return { ok: reponse.ok, ms, statut: reponse.status, corps, detail: `réponse ${reponse.status}` }
  } catch (e) {
    return { ...echecReseau(e, duree()), statut: null, corps: null }
  }
}

/**
 * L'état de santé lu une seule fois par tour (tour 0, puis tour 1 pour revérifier un échec), partagé entre les services
 * qui en dépendent : une seule demande au serveur pour la plateforme, les envois et les fichiers.
 */
export function santePartagee(adresse, lire = lireSante) {
  const tours = new Map()
  return (tour = 0) => {
    if (!tours.has(tour)) tours.set(tour, lire(adresse))
    return tours.get(tour)
  }
}

/** L'état d'une pièce dans le résumé public (« ok », « panne », « non_configure ») ; aussi la forme détaillée { etat }. */
function etatPiece(corps, piece) {
  const v = corps?.services?.[piece]
  return typeof v === 'string' ? v : v && typeof v === 'object' && typeof v.etat === 'string' ? v.etat : null
}

const NOM_PIECE = { base: 'base de données', redis: 'Redis' }
const PANNE_PIECE = {
  worker: 'le programme des envois ne donne plus signe de vie',
  stockage: 'l’espace des fichiers ne répond pas',
}

/**
 * Ce que l'état de santé dit d'un service (`partie`, services.mjs) :
 * - « plateforme » : le serveur répond 200 (la base de données et Redis sont joignables), sinon les pièces en panne ;
 * - une autre pièce (« worker », « stockage ») : son état ; null quand on ne sait rien (le serveur ne répond pas : c'est
 *   la panne de la plateforme, pas la sienne) ou qu'elle n'est pas configurée sur ce serveur.
 */
export function etatDepuisSante(partie, sante) {
  if (partie === 'plateforme') {
    if (!sante.corps) return { ok: false, ms: sante.ms, detail: sante.detail }
    if (sante.statut === 200 && sante.corps.etat !== 'panne') return { ok: true, ms: sante.ms, detail: sante.corps.etat === 'degrade' ? 'réponse 200, une partie en panne' : 'réponse 200' }
    const enPanne = Object.keys(NOM_PIECE).filter((p) => etatPiece(sante.corps, p) === 'panne')
    return { ok: false, ms: sante.ms, detail: enPanne.length ? `${enPanne.map((p) => NOM_PIECE[p]).join(' et ')} en panne` : `erreur ${sante.statut}` }
  }
  const etat = sante.corps ? etatPiece(sante.corps, partie) : null
  if (etat === 'ok') return { ok: true, ms: sante.ms, detail: 'en service' }
  if (etat === 'panne') return { ok: false, ms: sante.ms, detail: PANNE_PIECE[partie] ?? 'en panne' }
  return null
}

/* ---------- le parcours d'un utilisateur (bêta) ---------- */

/** Les cookies reçus (Set-Cookie), à renvoyer tels quels : « nom=valeur; nom2=valeur2 ». */
function cookiesRecus(reponse) {
  const lignes = typeof reponse.headers.getSetCookie === 'function' ? reponse.headers.getSetCookie() : []
  return lignes
    .map((l) => l.split(';')[0].trim())
    .filter((c) => c.includes('='))
    .join('; ')
}

/**
 * Le parcours d'un utilisateur sur la plateforme à l'`adresse` (Better Auth) : se connecter avec le compte d'essai, lire
 * sa session (une vraie lecture au nom de l'utilisateur connecté), se déconnecter (toujours, même après un échec).
 */
export async function verifierParcours(adresse, compte) {
  const entetes = { 'User-Agent': AGENT, Origin: adresse, 'Content-Type': 'application/json' }
  const duree = chronometre()
  try {
    const connexion = await fetch(`${adresse}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: entetes,
      body: JSON.stringify({ email: compte.email, password: compte.motDePasse }),
      redirect: 'manual',
      signal: AbortSignal.timeout(DELAI_MS),
    })
    const reponse = await connexion.json().catch(() => null)
    if (!connexion.ok) return { ok: false, ms: duree(), detail: `connexion refusée (erreur ${connexion.status})` }
    if (reponse?.twoFactorRedirect) return { ok: false, ms: duree(), detail: 'le compte d’essai demande un code : il ne doit avoir aucun rôle' }
    const cookies = cookiesRecus(connexion)
    if (!cookies) return { ok: false, ms: duree(), detail: 'connexion acceptée, mais sans session' }
    const avecSession = { ...entetes, Cookie: cookies }
    try {
      const lecture = await fetch(`${adresse}/api/auth/get-session`, { headers: avecSession, redirect: 'manual', signal: AbortSignal.timeout(DELAI_MS) })
      const session = await lecture.json().catch(() => null)
      if (!lecture.ok || !session?.user) return { ok: false, ms: duree(), detail: `session introuvable après la connexion (réponse ${lecture.status})` }
      return { ok: true, ms: duree(), detail: 'connexion et session réussies' }
    } finally {
      // la session du compte d'essai est fermée à chaque passage
      await fetch(`${adresse}/api/auth/sign-out`, { method: 'POST', headers: avecSession, body: '{}', redirect: 'manual', signal: AbortSignal.timeout(DELAI_MS) }).catch(() => {})
    }
  } catch (e) {
    return echecReseau(e, duree())
  }
}

/* ---------- une mesure ---------- */

/** Un essai du service, selon sa vérification ; `tour` : 0, puis 1 pour revérifier un échec. */
async function essayer(def, contexte, tour) {
  if (def.sante) return etatDepuisSante(def.sante, await contexte.sante(tour))
  if (def.parcours) return contexte.compte ? verifierParcours(def.parcours, contexte.compte) : null
  if (def.parties) return verifierParties(def.parties, contexte.cle)
  return verifier(def, contexte.cle)
}

/**
 * Une mesure : { ok, ms, detail }, ou null quand il n'y a rien à mesurer à ce passage ; un échec est revérifié une fois.
 * `contexte` : { cle (clé publique de Supabase ou null), compte (compte d'essai de la bêta ou null), sante (santePartagee) }.
 */
export async function mesurer(def, contexte, attente = 5000) {
  const premiere = await essayer(def, contexte, 0)
  if (!premiere || premiere.ok) return premiere
  await new Promise((r) => setTimeout(r, attente))
  return essayer(def, contexte, 1)
}
