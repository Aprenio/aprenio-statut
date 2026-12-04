// La sonde, lancée toutes les 5 minutes par .github/workflows/sonde.yml : vérifie chaque service (verifications.mjs),
// met à jour les mesures (donnees.json, gardé dans la branche « donnees ») et écrit le statut.json et le temps.json
// que lit la page.
// Usage : node sonde/sonde.mjs <donnees.json> <statut.json>
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { appliquerMesure, construireStatut, construireTemps, donneesVides, elaguer } from './regles.mjs'
import { SERVICES } from './services.mjs'
import { mesurer } from './verifications.mjs'

const [fichierDonnees = 'donnees/donnees.json', fichierStatut = 'site/statut.json'] = process.argv.slice(2)
const cle = process.env.SUPABASE_CLE_PUBLIQUE?.trim() || null
const email = process.env.SONDE_EMAIL?.trim()
const compte = email && process.env.SONDE_MOT_DE_PASSE ? { email, motDePasse: process.env.SONDE_MOT_DE_PASSE } : null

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
else console.log(compte ? 'Connexion : parcours complet avec le compte d’essai.' : 'Connexion : vérification simple (pas de compte d’essai).')

const mesures = await Promise.all(actifs.map(async (def) => ({ def, mesure: await mesurer(def, cle, compte) })))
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
