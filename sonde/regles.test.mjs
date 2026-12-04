// Les règles de la sonde : incidents ouverts et refermés tout seuls, disponibilité du jour, jours à l'heure de Paris,
// statut.json, oubli des mesures de plus de 90 jours. Lancer : node --test sonde/regles.test.mjs
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { alertesAEnvoyer, appliquerMesure, commentaireFermeture, construireStatut, dateParis, donneesVides, elaguer, JOURS, ticketOuverture } from './regles.mjs'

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
    assert.deepEqual(alertesAEnvoyer(d), { ouvrir: [], fermer: [] })
    d = passer([ok(T0 + 15 * MIN)], d)
    assert.deepEqual(
      alertesAEnvoyer(d).fermer.map((i) => i.ticket),
      [12],
    )
    d.incidents[0].ticketFerme = true
    assert.deepEqual(alertesAEnvoyer(d), { ouvrir: [], fermer: [] })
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
