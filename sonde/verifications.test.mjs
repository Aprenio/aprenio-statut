// Les vérifications de la sonde, avec un réseau simulé : une adresse (réponse, erreur, page inattendue), plusieurs
// adresses ensemble, l'état de santé de la plateforme (lu une fois, partagé), le parcours d'un utilisateur sur la bêta
// (connexion, session, déconnexion toujours faite), la revérification d'un échec.
// Lancer : node --test sonde/verifications.test.mjs
import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { etatDepuisSante, lireSante, mesurer, santePartagee, verifier, verifierParcours, verifierParties } from './verifications.mjs'

const fetchReel = globalThis.fetch
afterEach(() => {
  globalThis.fetch = fetchReel
})

/**
 * Un réseau simulé : chaque appel reçoit la réponse suivante de la liste (ou, pour une fonction, celle qu'elle rend
 * selon l'adresse) ; les appels sont notés.
 */
function reseau(reponses) {
  const appels = []
  globalThis.fetch = async (url, init = {}) => {
    appels.push({ url: String(url), methode: init.method ?? 'GET', entetes: init.headers ?? {}, corps: init.body })
    const r = typeof reponses === 'function' ? reponses(String(url)) : reponses[Math.min(appels.length - 1, reponses.length - 1)]
    if (r instanceof Error) throw r
    const entetes = new Headers()
    for (const c of r.cookies ?? []) entetes.append('Set-Cookie', c)
    return new Response(r.statut === 204 ? null : (r.corps ?? ''), { status: r.statut ?? 200, headers: entetes })
  }
  return appels
}

const PAGE = { id: 'connexion', nom: 'Connexion', url: 'https://app.aprenio.fr/connexion', contient: 'name="motDePasse"' }
const BASE_ANCIENNE = { nom: 'base de données', url: 'https://x.supabase.co/rest/v1/rpc/sonde_base', cle: true }
const COMPTE = { email: 'sonde@exemple.fr', motDePasse: 'secret' }
const SANTE_OK = { etat: 'ok', horodatage: '2026-12-21T10:00:00Z', services: { base: 'ok', redis: 'ok', worker: 'ok', stockage: 'ok', signatures: 'non_configure' } }

describe('une adresse', () => {
  it('une réponse avec le repère attendu ; une erreur ; une autre page', async () => {
    reseau([{ corps: '<input name="motDePasse" type="password">' }])
    assert.equal((await verifier(PAGE, null)).ok, true)
    reseau([{ statut: 503 }])
    assert.deepEqual({ ...(await verifier(PAGE, null)), ms: 0 }, { ok: false, ms: 0, detail: 'erreur 503' })
    reseau([{ corps: '<h1>Site en travaux</h1>' }])
    assert.equal((await verifier(PAGE, null)).detail, 'page inattendue')
    reseau([Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } })])
    assert.equal((await verifier(PAGE, null)).detail, 'injoignable (adresse introuvable)')
  })

  it('la clé publique de l’ancienne plateforme : en-tête apikey, et Authorization pour une ancienne clé', async () => {
    const appels = reseau([{ corps: '{}' }])
    await verifier(BASE_ANCIENNE, 'eyJancienne')
    assert.equal(appels[0].entetes.apikey, 'eyJancienne')
    assert.equal(appels[0].entetes.Authorization, 'Bearer eyJancienne')
    const appels2 = reseau([{ corps: '{}' }])
    await verifier(BASE_ANCIENNE, 'sb_publishable_x')
    assert.equal(appels2[0].entetes.Authorization, undefined)
  })
})

describe('plusieurs adresses ensemble', () => {
  const PARTIES = [
    { nom: 'pages', url: 'https://aprenio.fr/', contient: '<div id="root"' },
    { nom: 'appli des apprenants', url: 'https://apprenants.aprenio.fr/', contient: '<div id="espace"' },
    BASE_ANCIENNE,
  ]

  it('toutes répondent ; sans la clé, la partie qui en a besoin n’est pas demandée', async () => {
    const appels = reseau((url) => ({ corps: url.includes('apprenants') ? '<div id="espace"></div>' : '<div id="root"></div>' }))
    const m = await verifierParties(PARTIES, null)
    assert.equal(m.ok, true)
    assert.equal(m.detail, '2 réponses sans erreur')
    assert.deepEqual(
      appels.map((a) => a.url),
      ['https://aprenio.fr/', 'https://apprenants.aprenio.fr/'],
    )
  })

  it('une partie en panne : l’échec dit laquelle', async () => {
    reseau((url) => (url.includes('apprenants') ? { statut: 503 } : url.includes('supabase') ? { corps: 'null' } : { corps: '<div id="root"></div>' }))
    const m = await verifierParties(PARTIES, 'cle')
    assert.equal(m.ok, false)
    assert.equal(m.detail, 'appli des apprenants : erreur 503')
  })
})

describe('l’état de santé de la plateforme', () => {
  const sante = (corps, statut = 200, ms = 120) => ({ ok: statut === 200, ms, statut, corps, detail: `réponse ${statut}` })

  it('la plateforme : 200 tant que la base et Redis répondent ; 503 dit lesquels sont en panne', () => {
    assert.deepEqual(etatDepuisSante('plateforme', sante(SANTE_OK)), { ok: true, ms: 120, detail: 'réponse 200' })
    const degrade = { ...SANTE_OK, etat: 'degrade', services: { ...SANTE_OK.services, worker: 'panne' } }
    assert.equal(etatDepuisSante('plateforme', sante(degrade)).ok, true)
    const panne = { ...SANTE_OK, etat: 'panne', services: { ...SANTE_OK.services, base: 'panne' } }
    assert.deepEqual(etatDepuisSante('plateforme', sante(panne, 503)), { ok: false, ms: 120, detail: 'base de données en panne' })
    assert.deepEqual(etatDepuisSante('plateforme', { ok: false, ms: 10_000, statut: null, corps: null, detail: 'pas de réponse en 10 s' }), {
      ok: false,
      ms: 10_000,
      detail: 'pas de réponse en 10 s',
    })
  })

  it('les envois et les fichiers : leur état ; rien quand le serveur ne répond pas ou que la pièce n’est pas configurée', () => {
    assert.deepEqual(etatDepuisSante('worker', sante(SANTE_OK)), { ok: true, ms: 120, detail: 'en service' })
    const muet = { ...SANTE_OK, etat: 'degrade', services: { ...SANTE_OK.services, worker: 'panne' } }
    assert.deepEqual(etatDepuisSante('worker', sante(muet)), { ok: false, ms: 120, detail: 'le programme des envois ne donne plus signe de vie' })
    assert.equal(etatDepuisSante('stockage', sante({ ...SANTE_OK, services: { ...SANTE_OK.services, stockage: { etat: 'panne', latenceMs: 3000 } } })).ok, false)
    assert.equal(etatDepuisSante('worker', { ok: false, ms: 10_000, statut: null, corps: null, detail: 'injoignable' }), null)
    assert.equal(etatDepuisSante('signatures', sante(SANTE_OK)), null)
  })

  it('la lecture : le résumé public ; une page d’erreur à la place du JSON', async () => {
    const appels = reseau([{ corps: JSON.stringify(SANTE_OK) }])
    const s = await lireSante('https://app.aprenio.fr')
    assert.equal(appels[0].url, 'https://app.aprenio.fr/api/health')
    assert.equal(appels[0].entetes.Authorization, undefined)
    assert.deepEqual([s.ok, s.statut, s.corps.services.worker], [true, 200, 'ok'])
    reseau([{ statut: 502, corps: '<html>Bad Gateway</html>' }])
    assert.deepEqual({ ...(await lireSante('https://app.aprenio.fr')), ms: 0 }, { ok: false, ms: 0, statut: 502, corps: null, detail: 'erreur 502' })
  })

  it('lue une seule fois par tour, pour tous les services qui en dépendent', async () => {
    let lectures = 0
    const sante = santePartagee('https://app.aprenio.fr', async () => {
      lectures++
      return { ok: true, ms: 1, statut: 200, corps: SANTE_OK, detail: 'réponse 200' }
    })
    const contexte = { cle: null, compte: null, sante }
    const resultats = await Promise.all([{ sante: 'plateforme' }, { sante: 'worker' }, { sante: 'stockage' }].map((def) => mesurer(def, contexte, 0)))
    assert.deepEqual(
      resultats.map((m) => m.ok),
      [true, true, true],
    )
    assert.equal(lectures, 1)
    await sante(1)
    assert.equal(lectures, 2)
  })
})

describe('le parcours d’un utilisateur (bêta)', () => {
  const BETA = 'https://staging.aprenio.fr'
  const SESSION = ['__Secure-aprenio.session_token=jeton.signe; Path=/; HttpOnly; Secure; SameSite=Lax', 'aprenio.session_data=abc; Path=/']

  it('se connecter, lire sa session, se déconnecter', async () => {
    const appels = reseau([{ corps: JSON.stringify({ redirect: false, token: 'x', user: { id: 'u' } }), cookies: SESSION }, { corps: JSON.stringify({ user: { id: 'u' }, session: {} }) }, { corps: '{"success":true}' }])
    const m = await verifierParcours(BETA, COMPTE)
    assert.equal(m.ok, true)
    assert.equal(m.detail, 'connexion et session réussies')
    assert.deepEqual(
      appels.map((a) => [a.methode, a.url.replace(BETA, '')]),
      [
        ['POST', '/api/auth/sign-in/email'],
        ['GET', '/api/auth/get-session'],
        ['POST', '/api/auth/sign-out'],
      ],
    )
    assert.deepEqual(JSON.parse(appels[0].corps), { email: 'sonde@exemple.fr', password: 'secret' })
    assert.equal(appels[0].entetes.Origin, BETA)
    assert.equal(appels[1].entetes.Cookie, '__Secure-aprenio.session_token=jeton.signe; aprenio.session_data=abc')
    assert.equal(appels[2].entetes.Cookie, appels[1].entetes.Cookie)
  })

  it('un mot de passe refusé ; un compte qui demande un code ; une session introuvable (et la déconnexion est quand même faite)', async () => {
    reseau([{ statut: 401, corps: '{"code":"INVALID_EMAIL_OR_PASSWORD"}' }])
    assert.equal((await verifierParcours(BETA, COMPTE)).detail, 'connexion refusée (erreur 401)')
    reseau([{ corps: JSON.stringify({ twoFactorRedirect: true, twoFactorMethods: ['otp'] }) }])
    assert.equal((await verifierParcours(BETA, COMPTE)).detail, 'le compte d’essai demande un code : il ne doit avoir aucun rôle')
    const appels = reseau([{ corps: '{}', cookies: SESSION }, { corps: 'null' }, { corps: '{}' }])
    assert.equal((await verifierParcours(BETA, COMPTE)).detail, 'session introuvable après la connexion (réponse 200)')
    assert.equal(appels.at(-1).url, `${BETA}/api/auth/sign-out`)
  })

  it('sans compte d’essai, pas de parcours (rien à mesurer)', async () => {
    const appels = reseau([{ corps: '{}' }])
    assert.equal(await mesurer({ parcours: BETA }, { cle: null, compte: null, sante: santePartagee(BETA) }, 0), null)
    assert.equal(appels.length, 0)
  })
})

describe('une mesure', () => {
  it('un échec est revérifié une fois ; l’état de santé est relu au second tour', async () => {
    const appels = reseau([{ statut: 503 }, { corps: 'name="motDePasse"' }])
    const m = await mesurer(PAGE, { cle: null, compte: null, sante: santePartagee('https://app.aprenio.fr') }, 0)
    assert.equal(m.ok, true)
    assert.equal(appels.length, 2)

    const panne = { ...SANTE_OK, etat: 'degrade', services: { ...SANTE_OK.services, worker: 'panne' } }
    const appelsSante = reseau([{ corps: JSON.stringify(panne) }, { corps: JSON.stringify(SANTE_OK) }])
    const envois = await mesurer({ sante: 'worker' }, { cle: null, compte: null, sante: santePartagee('https://app.aprenio.fr') }, 0)
    assert.deepEqual([envois.ok, envois.detail, appelsSante.length], [true, 'en service', 2])
  })
})
