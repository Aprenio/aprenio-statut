// La sonde, lancée toutes les 5 minutes par .github/workflows/sonde.yml : vérifie chaque service, met à jour les
// mesures (donnees.json, gardé dans la branche « donnees ») et écrit le statut.json que lit la page.
// Usage : node sonde/sonde.mjs <donnees.json> <statut.json>
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { appliquerMesure, construireStatut, construireTemps, donneesVides, elaguer } from './regles.mjs'
import { SERVICES } from './services.mjs'

const [fichierDonnees = 'donnees/donnees.json', fichierStatut = 'site/statut.json'] = process.argv.slice(2)
const cle = process.env.SUPABASE_CLE_PUBLIQUE?.trim() || null
const DELAI_MS = 10_000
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

/** Une vérification : une réponse arrive à temps, sans erreur, avec le repère attendu. */
async function verifier(def) {
  const entetes = { 'User-Agent': 'Sonde de statut Aprenio (github.com/Aprenio/aprenio-statut)' }
  if (def.cle) {
    entetes.apikey = cle
    if (cle.startsWith('eyJ')) entetes.Authorization = `Bearer ${cle}` // ancienne clé « anon »
  }
  const debut = performance.now()
  const duree = () => Math.round(performance.now() - debut)
  try {
    const reponse = await fetch(def.url, { headers: entetes, signal: AbortSignal.timeout(DELAI_MS), redirect: 'follow' })
    const texte = await reponse.text()
    if (!reponse.ok) return { ok: false, ms: duree(), detail: `erreur ${reponse.status}` }
    if (def.contient && !texte.includes(def.contient)) return { ok: false, ms: duree(), detail: 'page inattendue' }
    return { ok: true, ms: duree(), detail: `réponse ${reponse.status}` }
  } catch (e) {
    const code = e?.cause?.code
    const detail = e?.name === 'TimeoutError' ? `pas de réponse en ${DELAI_MS / 1000} s` : `injoignable (${CAUSES[code] ?? code ?? 'erreur réseau'})`
    return { ok: false, ms: duree(), detail }
  }
}

/** Un échec est revérifié une fois, 5 secondes plus tard : un raté passager ne compte pas. */
async function mesurer(def) {
  const premiere = await verifier(def)
  if (premiere.ok) return premiere
  await new Promise((r) => setTimeout(r, 5000))
  return verifier(def)
}

const maintenant = Date.now()
let donnees
try {
  donnees = JSON.parse(await readFile(fichierDonnees, 'utf8'))
} catch {
  console.log('Aucune mesure précédente : premier passage.')
  donnees = donneesVides()
}

const actifs = SERVICES.filter((def) => !def.cle || cle)
if (actifs.length < SERVICES.length) console.log('Secret SUPABASE_CLE_PUBLIQUE absent : la connexion et la base de données ne sont pas vérifiées.')

const mesures = await Promise.all(actifs.map(async (def) => ({ def, mesure: await mesurer(def) })))
for (const { def, mesure } of mesures) {
  appliquerMesure(donnees, def, { t: maintenant, ...mesure })
  console.log(`${def.nom} : ${mesure.ok ? 'OK' : 'ÉCHEC'} · ${mesure.ms} ms · ${mesure.detail}`)
}
donnees.derniere = new Date(maintenant).toISOString()
elaguer(donnees, maintenant)

await mkdir(dirname(fichierDonnees), { recursive: true })
await writeFile(fichierDonnees, `${JSON.stringify(donnees, null, 1)}\n`)
await mkdir(dirname(fichierStatut), { recursive: true })
await writeFile(fichierStatut, JSON.stringify(construireStatut(donnees, SERVICES, maintenant)))
// la courbe des temps de réponse, à côté de statut.json
await writeFile(join(dirname(fichierStatut), 'temps.json'), JSON.stringify(construireTemps(donnees, SERVICES, maintenant)))
const ouverts = donnees.incidents.filter((i) => i.fin === null)
console.log(ouverts.length ? `Incidents en cours : ${ouverts.map((i) => i.titre).join(', ')}` : 'Aucun incident en cours.')
