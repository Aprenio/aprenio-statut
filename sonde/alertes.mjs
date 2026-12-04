// Les alertes : un ticket s'ouvre dans le dépôt à chaque nouvel incident et se ferme quand il se termine. GitHub
// envoie l'e-mail aux personnes assignées : la variable ALERTER du dépôt (identifiants GitHub séparés par des
// virgules), sinon Jamsta. Le numéro du ticket est noté dans les mesures (donnees.json). Une maintenance annoncée
// terminée : son ticket reçoit « Maintenance terminée » et se ferme. Le 1er du mois : le rapport du mois précédent.
// Usage : node sonde/alertes.mjs <donnees.json>                  (après la sonde)
//         node sonde/alertes.mjs <donnees.json> --essai          (un ticket d'essai, ouvert puis fermé aussitôt)
//         node sonde/alertes.mjs <donnees.json> --rapport-essai  (le rapport du mois en cours, pour voir à quoi il ressemble)
import { readFile, writeFile } from 'node:fs/promises'
import { clientGithub } from './github.mjs'
import { alertesAEnvoyer, commentaireFermeture, heureParis, moisParis, rapportAEnvoyer, ticketOuverture, ticketRapport } from './regles.mjs'
import { SERVICES } from './services.mjs'

const [fichier, option] = process.argv.slice(2)
const github = clientGithub()
const alerter = (process.env.ALERTER || 'Jamsta')
  .split(',')
  .map((x) => x.trim())
  .filter(Boolean)

if (!github) {
  console.log('Pas de jeton GitHub : aucune alerte envoyée.')
  process.exit(0)
}

async function ouvrirTicket({ titre, corps, etiquettes }) {
  const ticket = await github('POST', '/issues', { title: titre, body: corps, labels: etiquettes, assignees: alerter })
  return ticket.number
}

async function fermerTicket(numero, commentaire) {
  await github('POST', `/issues/${numero}/comments`, { body: commentaire })
  await github('PATCH', `/issues/${numero}`, { state: 'closed', state_reason: 'completed' })
}

if (option === '--essai') {
  const numero = await ouvrirTicket({
    titre: 'Essai de l’alerte : aucune panne',
    corps: 'Ceci est un essai : voici à quoi ressemblera une alerte quand un service tombera en panne. Rien à faire, le ticket se ferme tout seul.',
    etiquettes: ['essai'],
  })
  await fermerTicket(numero, 'Fin de l’essai.')
  console.log(`Ticket d’essai n° ${numero} ouvert puis fermé (assigné à ${alerter.join(', ')}).`)
  process.exit(0)
}

const donnees = JSON.parse(await readFile(fichier, 'utf8'))

if (option === '--rapport-essai') {
  const { titre, corps, etiquettes } = ticketRapport(donnees, SERVICES, moisParis(Date.now()))
  const numero = await ouvrirTicket({ titre: `${titre} (en cours, essai)`, corps, etiquettes: [...etiquettes, 'essai'] })
  console.log(`Rapport d’essai : ticket n° ${numero}.`)
  process.exit(0)
}

const { ouvrir, fermer, maintenancesFinies } = alertesAEnvoyer(donnees)
let modifie = false
for (const incident of ouvrir) {
  const nom = SERVICES.find((s) => s.id === incident.service)?.nom ?? incident.service
  try {
    incident.ticket = await ouvrirTicket(ticketOuverture(incident, nom, donnees.services[incident.service]?.dernier))
    modifie = true
    console.log(`Alerte envoyée : ticket n° ${incident.ticket} (${incident.titre}).`)
  } catch (e) {
    console.log(`Alerte non envoyée (${incident.titre}), nouvel essai au prochain passage : ${e.message}`)
  }
}
for (const incident of fermer) {
  try {
    await fermerTicket(incident.ticket, commentaireFermeture(incident))
    incident.ticketFerme = true
    modifie = true
    console.log(`Ticket n° ${incident.ticket} fermé (${incident.titre}).`)
  } catch (e) {
    console.log(`Ticket n° ${incident.ticket} non fermé, nouvel essai au prochain passage : ${e.message}`)
  }
}
for (const m of maintenancesFinies) {
  try {
    await fermerTicket(m.ticket, `Maintenance terminée à ${heureParis(m.fin)} (heure de Paris).`)
    m.terminee = true
    modifie = true
    console.log(`Maintenance terminée : ticket n° ${m.ticket} fermé (${m.titre}).`)
  } catch (e) {
    console.log(`Ticket de maintenance n° ${m.ticket} non fermé, nouvel essai au prochain passage : ${e.message}`)
  }
}
const mois = rapportAEnvoyer(donnees, Date.now())
if (mois) {
  try {
    const numero = await ouvrirTicket(ticketRapport(donnees, SERVICES, mois))
    ;(donnees.rapportsEnvoyes ??= []).push(mois)
    modifie = true
    console.log(`Rapport de ${mois} envoyé : ticket n° ${numero}.`)
  } catch (e) {
    console.log(`Rapport de ${mois} non envoyé, nouvel essai au prochain passage : ${e.message}`)
  }
}
if (modifie) await writeFile(fichier, `${JSON.stringify(donnees, null, 1)}\n`)
if (!ouvrir.length && !fermer.length && !maintenancesFinies.length && !mois) console.log('Aucune alerte à envoyer.')
