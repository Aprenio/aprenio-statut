// Les vérifications de la sonde (essayées par verifications.test.mjs) :
// - une adresse : une réponse arrive à temps, sans erreur, avec le repère attendu ;
// - le parcours d'un utilisateur (service « Connexion », quand le compte d'essai existe : secrets SONDE_EMAIL et
//   SONDE_MOT_DE_PASSE) : se connecter, lire ses droits (public.mes_droits, une vraie lecture de la base au nom d'un
//   utilisateur connecté), se déconnecter. Le compte d'essai n'a aucun rôle : il ne voit rien et n'apparaît nulle part.
// Un échec est revérifié une fois, 5 secondes plus tard : un raté passager ne compte pas.
import { SUPABASE } from './services.mjs'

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

/** Le parcours d'un utilisateur : se connecter avec le compte d'essai, lire ses droits, se déconnecter. */
export async function verifierParcours(cle, compte) {
  const entetes = { apikey: cle, 'Content-Type': 'application/json', 'User-Agent': AGENT }
  const duree = chronometre()
  try {
    const connexion = await fetch(`${SUPABASE}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: entetes,
      body: JSON.stringify({ email: compte.email, password: compte.motDePasse }),
      signal: AbortSignal.timeout(DELAI_MS),
    })
    if (!connexion.ok) return { ok: false, ms: duree(), detail: `connexion refusée (erreur ${connexion.status})` }
    const { access_token: jeton } = await connexion.json()
    const avecJeton = { ...entetes, Authorization: `Bearer ${jeton}` }
    try {
      const lecture = await fetch(`${SUPABASE}/rest/v1/rpc/mes_droits`, { method: 'POST', headers: avecJeton, body: '{}', signal: AbortSignal.timeout(DELAI_MS) })
      await lecture.text()
      if (!lecture.ok) return { ok: false, ms: duree(), detail: `lecture impossible après la connexion (erreur ${lecture.status})` }
      return { ok: true, ms: duree(), detail: 'connexion et lecture réussies' }
    } finally {
      // la session du compte d'essai est fermée à chaque passage
      await fetch(`${SUPABASE}/auth/v1/logout`, { method: 'POST', headers: avecJeton, signal: AbortSignal.timeout(DELAI_MS) }).catch(() => {})
    }
  } catch (e) {
    return echecReseau(e, duree())
  }
}

/** Une mesure : le parcours pour la connexion quand le compte d'essai existe, sinon l'adresse ; un échec est revérifié. */
export async function mesurer(def, cle, compte, attente = 5000) {
  const essai = () => (def.parcours && compte ? verifierParcours(cle, compte) : verifier(def, cle))
  const premiere = await essai()
  if (premiere.ok) return premiere
  await new Promise((r) => setTimeout(r, attente))
  return essai()
}
