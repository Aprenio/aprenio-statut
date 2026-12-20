// La sonde, lancée toutes les 5 minutes par .github/workflows/sonde.yml : vérifie chaque service (verifications.mjs),
// met à jour les mesures (donnees.json, gardé dans la branche « donnees ») et écrit le statut.json et le temps.json
// que lit la page.
// Usage : node sonde/sonde.mjs <donnees.json> <statut.json>
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { appliquerMesure, construireStatut, construireTemps, donneesVides, elaguer, reunirServices } from './regles.mjs'
import { PLATEFORME, REUNIONS, SERVICES } from './services.mjs'
import { mesurer, santePartagee } from './verifications.mjs'

const [fichierDonnees = 'donnees/donnees.json', fichierStatut = 'site/statut.json'] = process.argv.slice(2)
const cle = process.env.SUPABASE_CLE_PUBLIQUE?.trim() || null
// le compte d'essai de la bêta (jamais un compte de la production) : sans lui, pas de parcours complet
const email = process.env.SONDE_BETA_EMAIL?.trim()
const compte = email && process.env.SONDE_BETA_MOT_DE_PASSE ? { email, motDePasse: process.env.SONDE_BETA_MOT_DE_PASSE } : null

const maintenant = Date.now()
let donnees
try {
  donnees = JSON.parse(await readFile(fichierDonnees, 'utf8'))
} catch {
  console.log('Aucune mesure précédente : premier passage.')
  donnees = donneesVides()
}

// une fois pour toutes : les mesures des services d'avant passent à leur nouveau service (services.mjs, REUNIONS)
for (const { anciens, nouveau } of REUNIONS)
  if (reunirServices(donnees, anciens, nouveau, maintenant)) console.log(`Mesures de ${anciens.join(', ')} réunies sous « ${nouveau} ».`)

const actifs = SERVICES.filter((def) => !def.parcours || compte)
if (!cle) console.log('Secret SUPABASE_CLE_PUBLIQUE absent : la connexion et la base de l’ancienne plateforme ne sont pas vérifiées.')
console.log(compte ? 'Bêta : parcours complet avec le compte d’essai.' : 'Bêta : pas de compte d’essai, pas de parcours complet.')

const contexte = { cle, compte, sante: santePartagee(PLATEFORME) }
const mesures = await Promise.all(actifs.map(async (def) => ({ def, mesure: await mesurer(def, contexte) })))
for (const { def, mesure } of mesures) {
  if (!mesure) {
    console.log(`${def.nom} : pas mesuré à ce passage (l’état de santé n’en dit rien).`)
    continue
  }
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
