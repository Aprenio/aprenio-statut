// Les règles de la sonde : incidents ouverts et refermés tout seuls, disponibilité du jour, jours à l'heure de Paris,
// statut.json, oubli des mesures de plus de 90 jours. Lancer : node --test sonde/regles.test.mjs
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  alertesAEnvoyer,
  appliquerCommentaires,
  appliquerMesure,
  appliquerTicketsMaintenance,
  commentaireFermeture,
  construireRapports,
  construireStatut,
  construireTemps,
  dateParis,
  donneesVides,
  elaguer,
  instantParis,
  JOURS,
  lireFormulaire,
  maintenanceDuTicket,
  nettoyerMessage,
  rapportAEnvoyer,
  reunirServices,
  ticketOuverture,
  ticketRapport,
} from './regles.mjs'

const PLATEFORME = { id: 'plateforme', nom: 'Plateforme' }
const MIN = 60_000
const T0 = Date.parse('2026-12-04T09:00:00Z') // 10 h à Paris
const iso = (t) => new Date(t).toISOString()
const ok = (t, ms = 200) => ({ t, ok: true, ms, detail: 'réponse 200' })
const ko = (t) => ({ t, ok: false, ms: 10_000, detail: 'pas de réponse en 10 s' })

function passer(mesures, donnees = donneesVides()) {
  for (const m of mesures) appliquerMesure(donnees, PLATEFORME, m)
  return donnees
}

describe('les incidents', () => {
  it('un raté isolé n’ouvre pas d’incident mais compte dans la disponibilité du jour', () => {
    const d = passer([ok(T0), ko(T0 + 5 * MIN), ok(T0 + 10 * MIN), ok(T0 + 15 * MIN)])
    assert.equal(d.incidents.length, 0)
    const service = construireStatut(d, [PLATEFORME], T0 + 15 * MIN).services[0]
    assert.equal(service.jours.at(-1).disponibilite, 75)
    assert.equal(service.etat, 'operationnel')
  })

  it('deux échecs de suite : panne majeure depuis le premier, refermée à la première réponse', () => {
    let d = passer([ok(T0), ko(T0 + 5 * MIN), ko(T0 + 10 * MIN)])
    assert.deepEqual(
      d.incidents.map((i) => [i.titre, i.gravite, i.debut, i.fin]),
      [['Plateforme inaccessible', 'majeur', iso(T0 + 5 * MIN), null]],
    )
    assert.equal(construireStatut(d, [PLATEFORME], T0 + 10 * MIN).services[0].etat, 'panne')
    d = passer([ko(T0 + 15 * MIN), ok(T0 + 20 * MIN)], d)
    assert.equal(d.incidents.length, 1)
    assert.equal(d.incidents[0].fin, iso(T0 + 20 * MIN))
    assert.equal(construireStatut(d, [PLATEFORME], T0 + 20 * MIN).services[0].etat, 'operationnel')
  })

  it('deux réponses lentes : incident mineur ; une panne le remplace ; une réponse rapide referme tout', () => {
    let d = passer([ok(T0, 4000), ok(T0 + 5 * MIN, 5000)])
    assert.deepEqual(
      d.incidents.map((i) => [i.titre, i.gravite, i.debut]),
      [['Temps de réponse élevés', 'mineur', iso(T0)]],
    )
    assert.equal(construireStatut(d, [PLATEFORME], T0 + 5 * MIN).services[0].etat, 'degrade')
    d = passer([ko(T0 + 10 * MIN), ko(T0 + 15 * MIN)], d)
    assert.deepEqual(
      d.incidents.map((i) => [i.gravite, i.fin]),
      [
        ['mineur', iso(T0 + 10 * MIN)],
        ['majeur', null],
      ],
    )
    d = passer([ok(T0 + 20 * MIN, 150)], d)
    assert.equal(d.incidents.filter((i) => i.fin === null).length, 0)
    assert.deepEqual(d.services.plateforme.jours['2026-12-04'], { total: 5, ok: 3, lents: 2, ms: 9150 })
  })
})

describe('les alertes', () => {
  it('un ticket à ouvrir quand une panne commence, à fermer quand elle se termine, puis plus rien', () => {
    let d = passer([ok(T0), ko(T0 + 5 * MIN), ko(T0 + 10 * MIN)])
    assert.deepEqual(
      alertesAEnvoyer(d).ouvrir.map((i) => i.titre),
      ['Plateforme inaccessible'],
    )
    d.incidents[0].ticket = 12
    assert.deepEqual(alertesAEnvoyer(d), { ouvrir: [], fermer: [], maintenancesFinies: [] })
    d = passer([ok(T0 + 15 * MIN)], d)
    assert.deepEqual(
      alertesAEnvoyer(d).fermer.map((i) => i.ticket),
      [12],
    )
    d.incidents[0].ticketFerme = true
    assert.deepEqual(alertesAEnvoyer(d), { ouvrir: [], fermer: [], maintenancesFinies: [] })
  })

  it('les textes d’une panne, à l’heure de Paris', () => {
    const d = passer([ko(T0 + 5 * MIN), ko(T0 + 10 * MIN)])
    const t = ticketOuverture(d.incidents[0], 'Plateforme', d.services.plateforme.dernier)
    assert.equal(t.titre, 'Panne en cours : Plateforme inaccessible')
    assert.deepEqual(t.etiquettes, ['panne'])
    assert.match(t.corps, /^\*\*Plateforme inaccessible\*\* depuis 10:05 \(heure de Paris\), le vendredi 4 décembre 2026\./)
    assert.match(t.corps, /- Dernière vérification à 10:10 : pas de réponse en 10 s\./)
    assert.match(t.corps, /- Suivi en direct : https:\/\/statut\.aprenio\.fr/)
    passer([ok(T0 + 20 * MIN)], d)
    assert.equal(commentaireFermeture(d.incidents[0]), 'Rétabli à 10:20 (heure de Paris), après 15 min d’interruption.')
  })

  it('les textes des lenteurs', () => {
    const d = passer([ok(T0, 4000), ok(T0 + 5 * MIN, 4000)])
    const t = ticketOuverture(d.incidents[0], 'Plateforme', d.services.plateforme.dernier)
    assert.equal(t.titre, 'Lenteurs en cours : Plateforme')
    assert.deepEqual(t.etiquettes, ['lenteurs'])
    assert.match(t.corps, /^\*\*Plateforme : temps de réponse élevés\*\* depuis 10:00 /)
    passer([ok(T0 + 72 * MIN, 200)], d)
    assert.equal(commentaireFermeture(d.incidents[0]), 'Temps de réponse revenus à la normale à 11:12 (heure de Paris), après 1 h 12 min.')
  })
})

describe('le statut.json', () => {
  it('90 jours à l’heure de Paris, gris avant les premières mesures ; un service jamais mesuré n’apparaît pas', () => {
    const d = passer([ok(T0)])
    d.derniere = iso(T0)
    const statut = construireStatut(d, [PLATEFORME, { id: 'base', nom: 'Base de données' }], T0)
    assert.equal(statut.genereLe, iso(T0))
    assert.deepEqual(
      statut.services.map((s) => s.nom),
      ['Plateforme'],
    )
    const jours = statut.services[0].jours
    assert.equal(jours.length, JOURS)
    assert.deepEqual([jours[0].date, jours.at(-1).date], ['2026-09-06', '2026-12-04'])
    assert.deepEqual([jours.at(-2).disponibilite, jours.at(-1).disponibilite], [null, 100])
  })

  it('un incident qui passe minuit (heure de Paris) apparaît sur les deux jours', () => {
    const soir = Date.parse('2026-12-03T22:50:00Z') // 23 h 50 à Paris
    assert.deepEqual([dateParis(soir), dateParis(soir + 20 * MIN)], ['2026-12-03', '2026-12-04'])
    const d = passer([ko(soir), ko(soir + 5 * MIN), ko(soir + 10 * MIN), ko(soir + 15 * MIN), ok(soir + 20 * MIN)])
    const jours = construireStatut(d, [PLATEFORME], soir + 20 * MIN).services[0].jours
    assert.deepEqual(
      jours.slice(-2).map((j) => j.incidents.map((i) => i.gravite)),
      [['majeur'], ['majeur']],
    )
  })

  it('les mesures et les incidents de plus de 90 jours sont oubliés', () => {
    const vieux = T0 - 100 * 24 * 60 * MIN
    const d = passer([ko(vieux), ko(vieux + 5 * MIN), ok(vieux + 10 * MIN), ok(T0)])
    assert.equal(d.incidents.length, 1)
    elaguer(d, T0)
    assert.deepEqual(Object.keys(d.services.plateforme.jours), ['2026-12-04'])
    assert.equal(d.incidents.length, 0)
  })
})

const SERVICES_ESSAI = [PLATEFORME, { id: 'base', nom: 'Base de données' }]
const FORMULAIRE = (debut, fin, coches = ['Base de données'], message = 'Mise à jour : une heure sans la plateforme.') =>
  [
    '### Début', '', debut, '', '### Fin', '', fin, '', '### Services concernés', '',
    ...['Plateforme', 'Appli des apprenants', 'Connexion', 'Base de données'].map((n) => `- [${coches.includes(n) ? 'X' : ' '}] ${n}`),
    '', '### Message affiché', '', message || '_No response_',
  ].join('\n')
const ticket = (numero, corps, plus = {}) => ({ number: numero, title: 'Maintenance : Mise à jour de la base', body: corps, state: 'open', author_association: 'OWNER', user: { type: 'User' }, ...plus })

describe('les maintenances annoncées', () => {
  it('les dates à l’heure de Paris, en hiver comme en été', () => {
    assert.equal(iso(instantParis('10/12/2026 20:00')), '2026-12-10T19:00:00.000Z')
    assert.equal(iso(instantParis('10/07/2026 20h30')), '2026-07-10T18:30:00.000Z')
    assert.equal(iso(instantParis('10/12 à 8h', 2026)), '2026-12-10T07:00:00.000Z')
    assert.equal(instantParis('demain 20h', 2026), null)
    assert.equal(instantParis('31/02/2026 20:00'), null)
  })

  it('le formulaire se lit : une maintenance de la base, une heure', () => {
    assert.deepEqual(lireFormulaire(FORMULAIRE('10/12/2026 20:00', '10/12/2026 21:00')), {
      debut: '10/12/2026 20:00',
      fin: '10/12/2026 21:00',
      services: ['Base de données'],
      message: 'Mise à jour : une heure sans la plateforme.',
    })
    assert.deepEqual(maintenanceDuTicket(ticket(7, FORMULAIRE('10/12/2026 20:00', '10/12/2026 21:00')), SERVICES_ESSAI, T0).maintenance, {
      id: 'maintenance-7',
      ticket: 7,
      titre: 'Mise à jour de la base',
      debut: '2026-12-10T19:00:00.000Z',
      fin: '2026-12-10T20:00:00.000Z',
      services: ['base'],
      message: 'Mise à jour : une heure sans la plateforme.',
    })
    assert.match(maintenanceDuTicket(ticket(7, FORMULAIRE('10/12/2026 21:00', '10/12/2026 20:00')), SERVICES_ESSAI, T0).erreur, /après son début/)
  })

  it('un formulaire illisible reçoit une réponse, une seule fois ; le ticket d’un inconnu n’est pas lu', () => {
    const d = donneesVides()
    const mauvais = ticket(8, FORMULAIRE('jeudi soir', '10/12/2026 21:00'))
    const signales = appliquerTicketsMaintenance(d, [mauvais], SERVICES_ESSAI, T0)
    assert.deepEqual(signales.map((x) => x.numero), [8])
    assert.match(signales[0].texte, /Je n’ai pas compris le début de la maintenance \(« jeudi soir »\) : écrivez-la ainsi : 10\/12\/2026 20:00/)
    d.ticketsSignales.push(8)
    assert.equal(appliquerTicketsMaintenance(d, [mauvais], SERVICES_ESSAI, T0).length, 0)
    appliquerTicketsMaintenance(d, [ticket(9, FORMULAIRE('10/12/2026 20:00', '10/12/2026 21:00'), { author_association: 'NONE' })], SERVICES_ESSAI, T0)
    assert.equal(d.maintenances.length, 0)
  })

  it('pendant la maintenance, les vérifications ne comptent pas et n’ouvrent pas d’incident ; la page la montre', () => {
    const debut = T0 + 60 * MIN
    const d = donneesVides()
    d.maintenances.push({ id: 'maintenance-7', ticket: 7, titre: 'Mise à jour', debut: iso(debut), fin: iso(debut + 60 * MIN), services: ['plateforme'], message: 'Une heure.' })
    passer([ok(T0), ko(debut + 5 * MIN), ko(debut + 10 * MIN), ko(debut + 15 * MIN), ok(debut + 65 * MIN)], d)
    assert.equal(d.incidents.length, 0)
    assert.deepEqual(d.services.plateforme.jours['2026-12-04'], { total: 2, ok: 2, lents: 0, ms: 400 })
    const statut = construireStatut(d, [PLATEFORME], debut + 10 * MIN)
    assert.equal(statut.services[0].etat, 'maintenance')
    assert.deepEqual(
      statut.services[0].jours.at(-1).incidents.map((i) => [i.gravite, i.titre, i.messages?.[0]?.texte]),
      [['maintenance', 'Mise à jour', 'Une heure.']],
    )
    assert.deepEqual(statut.annonces.map((a) => [a.id, a.services]), [['maintenance-7', ['plateforme']]])
  })

  it('fermer le ticket avant le début annule la maintenance ; une maintenance finie a son ticket à fermer', () => {
    const d = donneesVides()
    appliquerTicketsMaintenance(d, [ticket(7, FORMULAIRE('10/12/2026 20:00', '10/12/2026 21:00'))], SERVICES_ESSAI, T0)
    assert.equal(d.maintenances.length, 1)
    appliquerTicketsMaintenance(d, [ticket(7, '', { state: 'closed', closed_at: iso(T0 + MIN) })], SERVICES_ESSAI, T0 + MIN)
    assert.equal(d.maintenances.length, 0)
    d.maintenances.push({ id: 'maintenance-9', ticket: 9, titre: 'Mise à jour', debut: iso(T0), fin: iso(T0 + 60 * MIN), services: [], message: '' })
    assert.equal(alertesAEnvoyer(d, T0 + 30 * MIN).maintenancesFinies.length, 0)
    assert.deepEqual(alertesAEnvoyer(d, T0 + 61 * MIN).maintenancesFinies.map((m) => m.ticket), [9])
  })
})

describe('les messages de l’équipe', () => {
  it('une réponse à l’e-mail d’alerte s’affiche avec l’incident, sans la citation ; ni un inconnu ni un robot', () => {
    const d = passer([ko(T0), ko(T0 + 5 * MIN)])
    d.incidents[0].ticket = 12
    appliquerCommentaires(d, [
      {
        id: 1,
        issue_url: 'https://api.github.com/repos/Aprenio/aprenio-statut/issues/12',
        created_at: iso(T0 + 10 * MIN),
        author_association: 'OWNER',
        user: { type: 'User' },
        body: 'Panne chez l’hébergeur,\nretour vers 14 h.\n\nLe ven. 4 déc. 2026 à 10:05, Sonde a écrit :\n> Plateforme inaccessible',
      },
      { id: 2, issue_url: '…/issues/12', created_at: iso(T0), author_association: 'NONE', user: { type: 'User' }, body: 'Publicité' },
      { id: 3, issue_url: '…/issues/12', created_at: iso(T0), author_association: 'MEMBER', user: { type: 'Bot' }, body: 'Rétabli' },
    ])
    assert.deepEqual(d.incidents[0].messages, [{ id: 1, t: iso(T0 + 10 * MIN), texte: 'Panne chez l’hébergeur, retour vers 14 h.' }])
    assert.deepEqual(construireStatut(d, [PLATEFORME], T0 + 10 * MIN).services[0].jours.at(-1).incidents[0].messages, [{ t: iso(T0 + 10 * MIN), texte: 'Panne chez l’hébergeur, retour vers 14 h.' }])
    assert.equal(nettoyerMessage('Bonjour\n> citation'), 'Bonjour')
  })
})

describe('la courbe des temps de réponse', () => {
  it('24 heures : chaque vérification (un échec sans durée) ; 7 jours : une médiane par heure et ses échecs', () => {
    const s = (t) => Math.round(t / 1000)
    const d = passer([ok(T0 - 26 * 60 * MIN, 900), ok(T0, 200), ok(T0 + 5 * MIN, 400), ko(T0 + 10 * MIN), ok(T0 + 15 * MIN, 300)])
    const temps = construireTemps(d, [PLATEFORME, { id: 'base', nom: 'Base de données' }], T0 + 15 * MIN)
    assert.deepEqual(temps.services.map((x) => x.nom), ['Plateforme'])
    assert.deepEqual(temps.services[0].jour, [
      [s(T0), 200],
      [s(T0 + 5 * MIN), 400],
      [s(T0 + 10 * MIN), null],
      [s(T0 + 15 * MIN), 300],
    ])
    assert.deepEqual(temps.services[0].semaine, [
      [s(T0 - 26 * 60 * MIN), 900, 0],
      [s(T0), 300, 1],
    ])
  })

  it('les mesures de plus de 7 jours sont oubliées ; pendant une maintenance, rien n’est gardé', () => {
    const d = passer([ok(T0 - 8 * 24 * 60 * MIN), ok(T0)])
    d.maintenances.push({ id: 'm', ticket: 1, titre: 'M', debut: iso(T0 + MIN), fin: iso(T0 + 60 * MIN), services: [], message: '' })
    passer([ok(T0 + 5 * MIN)], d)
    elaguer(d, T0 + 5 * MIN)
    assert.deepEqual(d.services.plateforme.mesures.map(([t]) => t), [Math.round(T0 / 1000)])
  })
})

describe('le rapport mensuel', () => {
  // une panne de 15 min le 4 décembre, puis des vérifications réussies
  const decembre = () => {
    const d = passer([ok(T0, 200), ko(T0 + 5 * MIN), ko(T0 + 10 * MIN), ok(T0 + 20 * MIN, 400)])
    d.incidents[0].messages = [{ id: 1, t: iso(T0 + 12 * MIN), texte: 'Panne chez l’hébergeur.' }]
    return d
  }

  it('les comptes du mois : vérifications, réussites, incidents et durée des pannes', () => {
    assert.deepEqual(decembre().mois['2026-12'].plateforme, { total: 4, ok: 2, lents: 0, ms: 600, incidents: 1, minutesPanne: 15, minutesLenteur: 0 })
  })

  it('le rapport du mois précédent, une seule fois ; pas de rapport sans mesures', () => {
    const d = decembre()
    const janvier = Date.parse('2027-01-01T00:05:00Z')
    assert.equal(rapportAEnvoyer(d, T0), null)
    assert.equal(rapportAEnvoyer(d, janvier), '2026-12')
    d.rapportsEnvoyes = ['2026-12']
    assert.equal(rapportAEnvoyer(d, janvier), null)
  })

  it('le ticket : un tableau par service, les incidents et les maintenances du mois', () => {
    const d = decembre()
    d.maintenances.push({ id: 'maintenance-7', ticket: 7, titre: 'Mise à jour de la base', debut: '2026-12-10T19:00:00.000Z', fin: '2026-12-10T20:00:00.000Z', services: ['plateforme'], message: '' })
    const r = ticketRapport(d, [PLATEFORME], '2026-12')
    assert.equal(r.titre, 'Rapport de disponibilité : décembre 2026')
    assert.deepEqual(r.etiquettes, ['rapport'])
    assert.match(r.corps, /Objectif : 99,9 % par service\./)
    assert.match(r.corps, /\| Plateforme \| 50,00 % \| \*\*non atteint\*\* \| 1 \| 15 min \| 300 ms \|/)
    assert.match(r.corps, /- 4 décembre, Plateforme : panne, 15 min \(10:05 – 10:20\)\. Message : « Panne chez l’hébergeur\. »/)
    assert.match(r.corps, /- 10 décembre \(20:00 – 21:00\) : Mise à jour de la base, Plateforme\./)
  })

  it('le tableau de la page : les mois, du plus récent au plus ancien, le mois en cours marqué', () => {
    const d = decembre()
    passer([ok(Date.parse('2026-11-20T10:00:00Z'))], d)
    assert.deepEqual(construireRapports(d, [PLATEFORME], T0), [
      { mois: '2026-12', enCours: true, services: [{ id: 'plateforme', nom: 'Plateforme', disponibilite: 50, incidents: 1, minutesPanne: 15 }] },
      { mois: '2026-11', enCours: false, services: [{ id: 'plateforme', nom: 'Plateforme', disponibilite: 100, incidents: 0, minutesPanne: 0 }] },
    ])
    assert.equal(construireStatut(d, [PLATEFORME], T0).objectif, 99.9)
  })
})

describe('les réglages d’un service', () => {
  const ENVOIS = { id: 'envois', nom: 'Envois des e-mails et des documents', description: 'E-mails, documents, notifications', titrePanne: 'Envois des e-mails et des documents à l’arrêt', lenteur: false, courbe: false }
  const BETA = { id: 'connexion-beta', nom: 'Connexion à la bêta', public: false }

  it('le titre de la panne ; un état n’a ni lenteurs ni courbe', () => {
    const d = donneesVides()
    for (const m of [ok(T0, 4000), ok(T0 + 5 * MIN, 4000), ko(T0 + 10 * MIN), ko(T0 + 15 * MIN)]) appliquerMesure(d, ENVOIS, m)
    assert.deepEqual(
      d.incidents.map((i) => [i.titre, i.gravite]),
      [['Envois des e-mails et des documents à l’arrêt', 'majeur']],
    )
    assert.equal(d.services.envois.jours['2026-12-04'].lents, 0)
    assert.equal(d.services.envois.mesures, undefined)
    assert.deepEqual(construireTemps(d, [ENVOIS], T0 + 15 * MIN).services, [])
    assert.match(ticketRapport(d, [ENVOIS], '2026-12').corps, /\| Envois des e-mails et des documents \| 50,00\u00a0% \| \*\*non atteint\*\* \| 1 \| aucune \| — \|/)
  })

  it('la ligne d’explication passe dans le statut.json ; un service absent de la page n’apparaît ni sur la page ni dans le rapport', () => {
    const d = donneesVides()
    appliquerMesure(d, ENVOIS, ok(T0))
    for (const m of [ko(T0), ko(T0 + 5 * MIN)]) appliquerMesure(d, BETA, m)
    assert.equal(alertesAEnvoyer(d).ouvrir.length, 1)
    const statut = construireStatut(d, [ENVOIS, BETA], T0 + 5 * MIN)
    assert.deepEqual(
      statut.services.map((x) => [x.id, x.description]),
      [['envois', 'E-mails, documents, notifications']],
    )
    assert.deepEqual(
      statut.rapports[0].services.map((x) => x.id),
      ['envois'],
    )
    const r = ticketRapport(d, [ENVOIS, BETA], '2026-12')
    assert.doesNotMatch(r.corps, /bêta/)
    assert.match(r.corps, /Aucun incident\./)
  })
})

describe('les services d’avant, réunis sous un seul', () => {
  const ANCIENS = ['plateforme', 'apprenants', 'connexion', 'base']
  const avant = () => {
    const d = donneesVides()
    // quatre passages pour les quatre services d'avant ; l'appli des apprenants rate le deuxième, la base est plus lente
    for (const [k, t] of [T0, T0 + 5 * MIN, T0 + 10 * MIN, T0 + 15 * MIN].entries())
      for (const id of ANCIENS) appliquerMesure(d, { id, nom: id }, id === 'apprenants' && k === 1 ? ko(t) : ok(t, id === 'base' ? 900 : 300))
    d.maintenances.push({ id: 'maintenance-7', ticket: 7, titre: 'M', debut: iso(T0 + 60 * MIN), fin: iso(T0 + 90 * MIN), services: ['base', 'apprenants'], message: '' })
    return d
  }

  it('jours, mois et courbe réunis : un passage échoue si l’une des parties échoue ; le plus lent des mêmes passages', () => {
    const d = avant()
    assert.equal(reunirServices(d, ANCIENS, 'ancienne', T0 + 20 * MIN), true)
    assert.deepEqual(Object.keys(d.services), ['ancienne'])
    assert.deepEqual(d.services.ancienne.jours['2026-12-04'], { total: 4, ok: 3, lents: 0, ms: 2700 })
    assert.deepEqual(d.mois['2026-12'], { ancienne: { total: 4, ok: 3, lents: 0, ms: 2700, incidents: 0, minutesPanne: 0, minutesLenteur: 0 } })
    assert.deepEqual(
      d.services.ancienne.mesures.map(([, ms, reussi]) => [ms, reussi]),
      [
        [900, 1],
        [10_000, 0],
        [900, 1],
        [900, 1],
      ],
    )
    assert.deepEqual(d.maintenances[0].services, ['ancienne'])
    assert.deepEqual(d.reunis, ['ancienne'])
  })

  it('une seule fois : ensuite, les anciens noms sont libres pour les nouveaux services', () => {
    const d = avant()
    reunirServices(d, ANCIENS, 'ancienne', T0 + 20 * MIN)
    appliquerMesure(d, PLATEFORME, ok(T0 + 20 * MIN))
    assert.equal(reunirServices(d, ANCIENS, 'ancienne', T0 + 25 * MIN), false)
    assert.deepEqual(Object.keys(d.services).sort(), ['ancienne', 'plateforme'])
    assert.equal(d.services.plateforme.jours['2026-12-04'].total, 1)
  })

  it('des mesures toutes neuves : rien à réunir, et les nouveaux services ne sont jamais pris pour des anciens', () => {
    const d = donneesVides()
    assert.equal(reunirServices(d, ANCIENS, 'ancienne', T0), false)
    appliquerMesure(d, PLATEFORME, ok(T0))
    assert.equal(reunirServices(d, ANCIENS, 'ancienne', T0 + 5 * MIN), false)
    assert.deepEqual(Object.keys(d.services), ['plateforme'])
  })

  it('les incidents passent au nouveau service ; un seul reste en cours', () => {
    const d = donneesVides()
    for (const t of [T0, T0 + 5 * MIN]) for (const id of ['apprenants', 'base']) appliquerMesure(d, { id, nom: id }, ko(t))
    assert.equal(d.incidents.filter((i) => i.fin === null).length, 2)
    reunirServices(d, ANCIENS, 'ancienne', T0 + 6 * MIN)
    assert.deepEqual(
      d.incidents.map((i) => [i.service, i.fin]),
      [
        ['ancienne', null],
        ['ancienne', iso(T0 + 6 * MIN)],
      ],
    )
    appliquerMesure(d, { id: 'ancienne', nom: 'Ancienne plateforme' }, ok(T0 + 10 * MIN))
    assert.equal(d.incidents.filter((i) => i.fin === null).length, 0)
  })
})
