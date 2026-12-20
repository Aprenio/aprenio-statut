// La liste des services (services.mjs) : chaque service a une seule façon d'être vérifié, le formulaire « Maintenance
// prévue » propose exactement les services de la page, le parcours avec un compte d'essai ne passe que par la bêta, et
// le dépôt étant public, la liste ne nomme aucun organisme client. Lancer : node --test sonde/services.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { estPublic } from './regles.mjs'
import { BETA, REUNIONS, SERVICES } from './services.mjs'

const formulaire = readFileSync(new URL('../.github/ISSUE_TEMPLATE/maintenance.yml', import.meta.url), 'utf8')

describe('les services', () => {
  it('des identifiants uniques, un nom, et une seule façon d’être vérifié', () => {
    assert.equal(new Set(SERVICES.map((s) => s.id)).size, SERVICES.length)
    for (const s of SERVICES) {
      assert.ok(s.nom, s.id)
      const facons = [s.url, s.parties, s.sante, s.parcours].filter((x) => x !== undefined)
      assert.equal(facons.length, 1, `${s.id} : une seule vérification`)
      if (estPublic(s)) assert.ok(s.description, `${s.id} : une ligne d’explication sur la page`)
    }
  })

  it('le formulaire « Maintenance prévue » propose exactement les services de la page, dans l’ordre', () => {
    const coches = [...formulaire.matchAll(/^\s+- label: (.+)$/gm)].map((m) => m[1].trim())
    assert.deepEqual(
      coches,
      SERVICES.filter(estPublic).map((s) => s.nom),
    )
  })

  it('le parcours avec un compte d’essai ne passe que par la bêta, et n’apparaît pas sur la page', () => {
    const parcours = SERVICES.filter((s) => s.parcours)
    assert.ok(parcours.length > 0)
    for (const s of parcours) {
      assert.equal(s.parcours, BETA)
      assert.equal(estPublic(s), false)
    }
  })

  it('les mesures des services d’avant sont rangées à part : ni sous un service de la page, ni affichées', () => {
    for (const { anciens, nouveau } of REUNIONS) {
      // « Ancienne plateforme » n'est plus sur la page (Kevin, 21/12/2026)
      assert.ok(!SERVICES.some((s) => s.id === nouveau))
      assert.ok(!anciens.includes(nouveau))
    }
  })

  it('aucun organisme client nommé (le dépôt est public)', () => {
    const texte = JSON.stringify(SERVICES)
    assert.doesNotMatch(texte, /gustave/i)
    assert.doesNotMatch(texte, /\/o\//)
  })
})
