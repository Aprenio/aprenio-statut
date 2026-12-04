// Les annonces de l'équipe, lues dans les tickets du dépôt avant chaque passage de la sonde :
// - les tickets « Maintenance prévue » (formulaire) : la maintenance s'affiche sur la page et dans les applis ;
//   pendant ce temps, la sonde ne compte pas les vérifications et n'ouvre pas d'incident pour les services concernés.
//   Un formulaire illisible reçoit une réponse (une fois) ; fermer le ticket annule la maintenance.
// - les commentaires des tickets d'incident (répondre à l'e-mail d'alerte en écrit un) : le message s'affiche avec
//   l'incident.
// Seule l'équipe (propriétaires, membres, collaborateurs) est lue : le dépôt est public.
// Usage : node sonde/annonces.mjs <donnees.json>
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { clientGithub } from './github.mjs'
import { appliquerCommentaires, appliquerTicketsMaintenance, donneesVides } from './regles.mjs'
import { SERVICES } from './services.mjs'

const [fichier = 'donnees/donnees.json'] = process.argv.slice(2)
const github = clientGithub()
if (!github) {
  console.log('Pas de jeton GitHub : annonces non lues.')
  process.exit(0)
}

const maintenant = Date.now()
let donnees
try {
  donnees = JSON.parse(await readFile(fichier, 'utf8'))
} catch {
  donnees = donneesVides()
}

try {
  const depuis30Jours = new Date(maintenant - 30 * 86_400_000).toISOString()
  const tickets = (await github('GET', `/issues?labels=maintenance&state=all&since=${depuis30Jours}&per_page=50`)).filter((t) => !t.pull_request)
  const aSignaler = appliquerTicketsMaintenance(donnees, tickets, SERVICES, maintenant)
  for (const { numero, texte } of aSignaler) {
    await github('POST', `/issues/${numero}/comments`, { body: `${texte} Modifiez le ticket (« Edit ») : la page se mettra à jour toute seule.` })
    donnees.ticketsSignales.push(numero)
    console.log(`Ticket n° ${numero} : formulaire illisible, réponse envoyée.`)
  }

  const depuis = donnees.commentairesLusLe ?? new Date(maintenant - 7 * 86_400_000).toISOString()
  const commentaires = await github('GET', `/issues/comments?since=${encodeURIComponent(depuis)}&per_page=100&sort=updated&direction=asc`)
  appliquerCommentaires(donnees, commentaires)
  if (commentaires.length) donnees.commentairesLusLe = commentaires.at(-1).updated_at

  const aVenir = (donnees.maintenances ?? []).filter((m) => Date.parse(m.fin) > maintenant)
  console.log(aVenir.length ? `Maintenances annoncées : ${aVenir.map((m) => m.titre).join(', ')}` : 'Aucune maintenance annoncée.')
} catch (e) {
  console.log(`Annonces non lues à ce passage : ${e.message}`)
}

await mkdir(dirname(fichier), { recursive: true })
await writeFile(fichier, `${JSON.stringify(donnees, null, 1)}\n`)
