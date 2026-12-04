// Les vérifications de la sonde, avec un réseau simulé : une adresse (réponse, erreur, page inattendue), le parcours
// d'un utilisateur (connexion, lecture, déconnexion toujours faite), la revérification d'un échec.
// Lancer : node --test sonde/verifications.test.mjs
import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { mesurer, verifier, verifierParcours } from './verifications.mjs'

const fetchReel = globalThis.fetch
afterEach(() => {
  globalThis.fetch = fetchReel
})

/** Un réseau simulé : chaque appel reçoit la réponse suivante de la liste ; les appels sont notés. */
function reseau(reponses) {
  const appels = []
  globalThis.fetch = async (url, init = {}) => {
    appels.push({ url: String(url), methode: init.method ?? 'GET', entetes: init.headers ?? {}, corps: init.body })
    const r = reponses[Math.min(appels.length - 1, reponses.length - 1)]
    if (r instanceof Error) throw r
    return new Response(r.statut === 204 ? null : (r.corps ?? ''), { status: r.statut ?? 200 })
  }
  return appels
}

const PAGE = { id: 'plateforme', nom: 'Plateforme', url: 'https://aprenio.fr/', contient: '<div id="root"' }
const CONNEXION = { id: 'connexion', nom: 'Connexion', url: 'https://x.supabase.co/auth/v1/health', cle: true, parcours: true }
const COMPTE = { email: 'sonde@exemple.fr', motDePasse: 'secret' }

describe('une adresse', () => {
  it('une réponse avec le repère attendu ; une erreur ; une autre page', async () => {
    reseau([{ corps: '<div id="root"></div>' }])
    assert.equal((await verifier(PAGE, null)).ok, true)
    reseau([{ statut: 503 }])
    assert.deepEqual({ ...(await verifier(PAGE, null)), ms: 0 }, { ok: false, ms: 0, detail: 'erreur 503' })
    reseau([{ corps: '<h1>Site en travaux</h1>' }])
    assert.equal((await verifier(PAGE, null)).detail, 'page inattendue')
    reseau([Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } })])
    assert.equal((await verifier(PAGE, null)).detail, 'injoignable (adresse introuvable)')
  })

  it('la clé publique : en-tête apikey, et Authorization pour une ancienne clé', async () => {
    const appels = reseau([{ corps: '{}' }])
    await verifier(CONNEXION, 'eyJancienne')
    assert.equal(appels[0].entetes.apikey, 'eyJancienne')
    assert.equal(appels[0].entetes.Authorization, 'Bearer eyJancienne')
    const appels2 = reseau([{ corps: '{}' }])
    await verifier(CONNEXION, 'sb_publishable_x')
    assert.equal(appels2[0].entetes.Authorization, undefined)
  })
})

describe('le parcours d’un utilisateur', () => {
  it('se connecter, lire ses droits, se déconnecter', async () => {
    const appels = reseau([{ corps: JSON.stringify({ access_token: 'jeton' }) }, { corps: 'null' }, { statut: 204 }])
    const m = await verifierParcours('cle', COMPTE)
    assert.equal(m.ok, true)
    assert.equal(m.detail, 'connexion et lecture réussies')
    assert.deepEqual(
      appels.map((a) => [a.methode, a.url.replace(/^https:\/\/[^/]+/, '')]),
      [
        ['POST', '/auth/v1/token?grant_type=password'],
        ['POST', '/rest/v1/rpc/mes_droits'],
        ['POST', '/auth/v1/logout'],
      ],
    )
    assert.deepEqual(JSON.parse(appels[0].corps), { email: 'sonde@exemple.fr', password: 'secret' })
    assert.equal(appels[1].entetes.Authorization, 'Bearer jeton')
  })

  it('une connexion refusée ; une lecture refusée (et la déconnexion est quand même faite)', async () => {
    reseau([{ statut: 400 }])
    assert.equal((await verifierParcours('cle', COMPTE)).detail, 'connexion refusée (erreur 400)')
    const appels = reseau([{ corps: JSON.stringify({ access_token: 'jeton' }) }, { statut: 500 }, { statut: 204 }])
    assert.equal((await verifierParcours('cle', COMPTE)).detail, 'lecture impossible après la connexion (erreur 500)')
    assert.equal(appels.at(-1).url.endsWith('/auth/v1/logout'), true)
  })

  it('sans compte d’essai, la connexion garde la vérification simple ; un échec est revérifié une fois', async () => {
    const appels = reseau([{ statut: 503 }, { corps: '{}' }])
    const m = await mesurer(CONNEXION, 'cle', null, 0)
    assert.equal(m.ok, true)
    assert.deepEqual(
      appels.map((a) => a.url),
      ['https://x.supabase.co/auth/v1/health', 'https://x.supabase.co/auth/v1/health'],
    )
  })
})
