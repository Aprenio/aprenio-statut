// Le branchement sur GET /api/status : vérification et remise en forme de la réponse, erreurs en français.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { chargeurApi, ErreurStatut, lireReponse } from '../src/statut/api'

const VALIDE = {
  genereLe: '2026-12-04T14:00:00Z',
  services: [
    {
      id: 'api',
      nom: 'API',
      etat: 'operationnel',
      jours: [
        { date: '2026-12-04', disponibilite: 100, incidents: [] },
        {
          date: '2026-12-03',
          disponibilite: 101.2,
          incidents: [{ id: 'a', titre: 'Lenteurs', gravite: 'mineur', debut: '2026-12-03T10:00:00Z', fin: '2026-12-03T10:20:00Z' }],
        },
      ],
    },
  ],
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('la réponse du serveur', () => {
  it('une réponse correcte : jours remis dans l’ordre, disponibilité ramenée entre 0 et 100', () => {
    const r = lireReponse(VALIDE)
    expect(r.services[0].jours.map((j) => [j.date, j.disponibilite])).toEqual([
      ['2026-12-03', 100],
      ['2026-12-04', 100],
    ])
    expect(r.services[0].etat).toBe('operationnel')
    expect(r.services[0].jours[0].incidents[0].titre).toBe('Lenteurs')
  })

  it('un jour ou un incident illisible est écarté sans tout rejeter ; un état inconnu se déduira des incidents', () => {
    const r = lireReponse({
      services: [
        {
          id: 'web',
          nom: 'Application Web',
          etat: 'en feu',
          jours: [
            { date: 'hier', disponibilite: 100, incidents: [] },
            { date: '2026-12-04', disponibilite: '99', incidents: [{ id: 'x', titre: 'Grave', gravite: 'terrible', debut: '2026-12-04T10:00:00Z', fin: null }] },
          ],
        },
        { id: 'sans-jours', nom: 'Sans jours' },
      ],
    })
    expect(r.services).toHaveLength(1)
    expect(r.services[0]).toEqual({ id: 'web', nom: 'Application Web', jours: [{ date: '2026-12-04', disponibilite: null, incidents: [] }] })
  })

  it('les maintenances annoncées et les messages de l’équipe se lisent ; un message vide est écarté', () => {
    const r = lireReponse({
      genereLe: '2026-12-04T14:00:00Z',
      services: [
        {
          id: 'base',
          nom: 'Base de données',
          etat: 'maintenance',
          jours: [
            {
              date: '2026-12-04',
              disponibilite: 100,
              incidents: [{ id: 'm', titre: 'Mise à jour', gravite: 'maintenance', debut: '2026-12-04T13:00:00Z', fin: '2026-12-04T15:00:00Z', messages: [{ t: '2026-12-04T13:00:00Z', texte: ' Une heure. ' }, { t: 'hier', texte: 'x' }] }],
            },
          ],
        },
      ],
      annonces: [{ id: 'm', titre: 'Mise à jour', debut: '2026-12-04T13:00:00Z', fin: '2026-12-04T15:00:00Z', services: ['base'], message: 'Une heure.' }, { id: 'sans-dates' }],
    })
    expect(r.services[0].etat).toBe('maintenance')
    expect(r.services[0].jours[0].incidents[0].messages).toEqual([{ t: '2026-12-04T13:00:00Z', texte: 'Une heure.' }])
    expect(r.annonces).toEqual([{ id: 'm', titre: 'Mise à jour', debut: '2026-12-04T13:00:00Z', fin: '2026-12-04T15:00:00Z', services: ['base'], message: 'Une heure.' }])
  })

  it('la ligne d’explication d’un service se lit ; vide ou d’un autre type, elle est ignorée', () => {
    const service = VALIDE.services[0]
    const r = lireReponse({
      ...VALIDE,
      services: [
        { ...service, id: 'envois', description: ' E-mails, documents, notifications et tâches automatiques ' },
        { ...service, id: 'vide', description: '  ' },
        { ...service, id: 'nombre', description: 3 },
      ],
    })
    expect(r.services.map((s) => [s.id, s.description])).toEqual([
      ['envois', 'E-mails, documents, notifications et tâches automatiques'],
      ['vide', undefined],
      ['nombre', undefined],
    ])
    expect('description' in r.services[1]).toBe(false)
  })

  it('l’objectif et la disponibilité mois par mois se lisent ; un mois illisible est écarté', () => {
    const r = lireReponse({
      ...VALIDE,
      objectif: 99.9,
      rapports: [{ mois: '2026-12', enCours: true, services: [{ id: 'api', nom: 'API', disponibilite: 99.95, incidents: 1, minutesPanne: 12 }] }, { mois: 'décembre' }],
    })
    expect(r.objectif).toBe(99.9)
    expect(r.rapports).toEqual([{ mois: '2026-12', enCours: true, services: [{ id: 'api', nom: 'API', disponibilite: 99.95, incidents: 1, minutesPanne: 12 }] }])
    expect(lireReponse({ ...VALIDE, objectif: 250 }).objectif).toBeUndefined()
  })

  it('une réponse inutilisable donne une erreur claire', () => {
    expect(() => lireReponse(null)).toThrow(ErreurStatut)
    expect(() => lireReponse({ services: 'non' })).toThrow('La réponse du serveur ne contient pas la liste des services.')
    expect(() => lireReponse({ services: [{ id: 1 }] })).toThrow('Aucun service lisible dans la réponse du serveur.')
  })
})

describe('GET /api/status', () => {
  it('sans cache ; un refus du serveur donne un message clair', async () => {
    const f = vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) }))
    vi.stubGlobal('fetch', f)
    await expect(chargeurApi()(new AbortController().signal)).rejects.toThrow('Le serveur a répondu 503.')
    expect(f).toHaveBeenCalledWith('/api/status', expect.objectContaining({ cache: 'no-store' }))
  })

  it('serveur injoignable, puis réponse correcte', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      }),
    )
    await expect(chargeurApi('/etat')(new AbortController().signal)).rejects.toThrow('Le serveur ne répond pas.')
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => VALIDE })))
    const r = await chargeurApi('/etat')(new AbortController().signal)
    expect(r.services[0].nom).toBe('API')
  })
})
