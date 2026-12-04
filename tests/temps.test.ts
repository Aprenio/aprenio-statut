// Les calculs de la courbe des temps de réponse : l'échelle commune, les durées en clair, le résumé, les valeurs par
// heure, la lecture de temps.json, les données de démonstration.
import { describe, expect, it } from 'vitest'
import { genererTempsDemo } from '../src/statut/donneesDemo'
import { echelleCommune, formatMs, lireTemps, pointsDe, resumeTemps, valeursRegroupees, type Point } from '../src/statut/temps'

const ESP = ' '
const pt = (t: number, ms: number | null, echecs = ms === null ? 1 : 0): Point => ({ t, ms, echecs })

describe('les calculs de la courbe', () => {
  it('l’échelle commune : le palier rond au-dessus de la plus haute valeur, 10 s au plus', () => {
    expect(echelleCommune([pt(1, 120), pt(2, 312)])).toBe(500)
    expect(echelleCommune([pt(1, 1200)])).toBe(1500)
    expect(echelleCommune([pt(1, 200), pt(2, 4100), pt(3, null)])).toBe(5000)
    expect(echelleCommune([pt(1, 60_000)])).toBe(10_000)
    expect(echelleCommune([])).toBe(100)
  })

  it('les durées en clair', () => {
    expect([formatMs(312), formatMs(999.6), formatMs(1234), formatMs(10_000)]).toEqual([`312${ESP}ms`, `1${ESP}s`, `1,2${ESP}s`, `10${ESP}s`])
  })

  it('le résumé : médiane, plus lent, échecs', () => {
    expect(resumeTemps([pt(1, 100), pt(2, 300), pt(3, null), pt(4, 200)])).toEqual({ mediane: 200, plusLent: pt(2, 300), echecs: 1 })
    expect(resumeTemps([])).toEqual({ mediane: null, plusLent: null, echecs: 0 })
  })

  it('les valeurs par heure, de la plus récente à la plus ancienne', () => {
    const h = new Date(2026, 11, 4, 14, 0).getTime() / 1000
    const v = valeursRegroupees([pt(h, 100), pt(h + 600, 300), pt(h + 3600, null)], 'jour')
    expect(v.map((x) => [new Date(x.t * 1000).getHours(), x.ms, x.echecs])).toEqual([
      [15, null, 1],
      [14, 200, 0],
    ])
  })

  it('temps.json se lit ; un point illisible est écarté', () => {
    const t = lireTemps({
      genereLe: '2026-12-04T14:00:00Z',
      services: [
        { id: 'api', nom: 'API', jour: [[1, 200], [2, null], ['x', 3]], semaine: [[0, 210, 1], [3600, null]] },
        { nom: 'sans identifiant' },
      ],
    })
    expect(t.services).toEqual([{ id: 'api', nom: 'API', jour: [[1, 200], [2, null]], semaine: [[0, 210, 1], [3600, null, 0]] }])
    expect(pointsDe(t.services[0], 'jour')).toEqual([pt(1, 200), pt(2, null)])
    expect(lireTemps('<html>').services).toEqual([])
  })

  it('la démonstration : 288 vérifications, les lenteurs de l’incident en cours, un échec cette nuit, 168 heures', () => {
    const OUVERTURE = new Date(2026, 11, 4, 15, 0).getTime()
    const t = genererTempsDemo(OUVERTURE, OUVERTURE)
    const api = t.services.find((s) => s.id === 'api')!
    expect(api.jour).toHaveLength(288)
    expect(api.jour.slice(-4).every(([, ms]) => (ms ?? 0) >= 3200)).toBe(true)
    expect(api.semaine).toHaveLength(168)
    const web = t.services.find((s) => s.id === 'web')!
    expect(web.jour.filter(([, ms]) => ms === null).map(([t]) => new Date(t * 1000).getHours())).toEqual([3])
  })
})
