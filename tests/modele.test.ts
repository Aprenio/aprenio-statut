// Le modèle de la page « État des services » : couleur d'un jour, fenêtre de jours, disponibilité de la période,
// état actuel et résumé, historique, nombre de jours selon la largeur, formats français.
import { describe, expect, it } from 'vitest'
import {
  chiffresPeriode,
  decalerDate,
  depuis,
  descriptionJour,
  disponibiliteGlobale,
  etatActuel,
  fenetreDeJours,
  formatAnciennete,
  formatDateLongue,
  formatDuree,
  formatMoisCourt,
  formatPourcentage,
  historiqueIncidents,
  incidentsEnCours,
  nbJoursPourLargeur,
  niveauDuJour,
  resumeGlobal,
  type Gravite,
  type Incident,
  type Jour,
  type Service,
} from '../src/statut/modele'

const ESP = '\u00a0'
const incident = (gravite: Gravite, fin: string | null = '2026-12-03T10:47:00Z', id: string = gravite): Incident => ({
  id,
  titre: 'Coupure',
  gravite,
  debut: '2026-12-03T10:00:00Z',
  fin,
})
const jour = (date: string, disponibilite: number | null, incidents: Incident[] = []): Jour => ({ date, disponibilite, incidents })
const service = (nom: string, jours: Jour[], etat?: Service['etat']): Service => ({ id: nom, nom, jours, ...(etat ? { etat } : {}) })

describe('la couleur d’un jour', () => {
  it('l’incident le plus grave décide ; sans incident vert, gris sans donnée', () => {
    expect(niveauDuJour(jour('2026-12-03', 100))).toBe('ok')
    expect(niveauDuJour(jour('2026-12-03', 99.93))).toBe('ok')
    expect(niveauDuJour(jour('2026-12-03', null))).toBe('inconnu')
    expect(niveauDuJour(jour('2026-12-03', 99.5, [incident('mineur')]))).toBe('mineur')
    expect(niveauDuJour(jour('2026-12-03', 96.7, [incident('mineur'), incident('majeur')]))).toBe('majeur')
    expect(niveauDuJour(jour('2026-12-03', 100, [incident('maintenance')]))).toBe('maintenance')
    expect(niveauDuJour(jour('2026-12-03', 99, [incident('maintenance'), incident('mineur')]))).toBe('mineur')
  })
})

describe('la période', () => {
  it('n jours finissant aujourd’hui ; un jour absent des données devient gris', () => {
    const j = fenetreDeJours([jour('2026-12-02', 100), jour('2026-12-04', 99)], 5, '2026-12-04')
    expect(j.map((x) => [x.date, x.disponibilite])).toEqual([
      ['2026-11-30', null],
      ['2026-12-01', null],
      ['2026-12-02', 100],
      ['2026-12-03', null],
      ['2026-12-04', 99],
    ])
    expect([decalerDate('2026-03-01', -1), decalerDate('2026-10-25', 1)]).toEqual(['2026-02-28', '2026-10-26'])
  })

  it('la disponibilité moyenne ne compte que les jours mesurés', () => {
    expect(disponibiliteGlobale([jour('a', 100), jour('b', null), jour('c', 99)])).toBe(99.5)
    expect(disponibiliteGlobale([jour('a', null)])).toBeNull()
  })

  it('90 jours sur un écran large, 60 sur une tablette étroite, 30 sur un téléphone (barres de 3 px au moins)', () => {
    expect([700, 537, 536, 400, 357, 356, 300].map(nbJoursPourLargeur)).toEqual([90, 90, 60, 60, 60, 30, 30])
  })
})

describe('l’état actuel et le résumé', () => {
  it('l’état du serveur prime ; sinon les incidents en cours décident', () => {
    expect(etatActuel(service('API', [jour('2026-12-03', 100)], 'panne'))).toBe('panne')
    expect(etatActuel(service('API', [jour('2026-12-03', 99, [incident('majeur', null)])]))).toBe('panne')
    expect(etatActuel(service('API', [jour('2026-12-03', 99, [incident('mineur', null)])]))).toBe('degrade')
    expect(etatActuel(service('API', [jour('2026-12-03', 99, [incident('majeur')])]))).toBe('operationnel')
  })

  it('le résumé nomme les services du pire état', () => {
    const ok = service('Base', [jour('2026-12-03', 100)])
    expect(resumeGlobal([ok, service('Web', [])])).toEqual({ etat: 'operationnel', texte: 'Tous les services sont opérationnels' })
    expect(resumeGlobal([ok]).texte).toBe('Le service est opérationnel')
    expect(resumeGlobal([ok, service('API', [], 'degrade')])).toEqual({ etat: 'degrade', texte: 'Perturbation en cours : API' })
    expect(resumeGlobal([service('API', [], 'degrade'), service('Web', [], 'panne')])).toEqual({ etat: 'panne', texte: 'Panne en cours : Web' })
    expect(resumeGlobal([ok, service('Web', [], 'maintenance')])).toEqual({ etat: 'maintenance', texte: 'Maintenance en cours : Web' })
    expect(resumeGlobal([service('Web', [], 'maintenance'), service('API', [], 'degrade')]).etat).toBe('degrade')
  })

  it('l’historique : du plus récent au plus ancien, un incident sur deux jours une seule fois', () => {
    const nuit: Incident = { id: 'nuit', titre: 'Nuit', gravite: 'majeur', debut: '2026-12-02T23:30:00Z', fin: '2026-12-03T00:30:00Z' }
    const matin: Incident = { id: 'matin', titre: 'Matin', gravite: 'mineur', debut: '2026-12-03T08:00:00Z', fin: '2026-12-03T08:20:00Z' }
    const s = service('API', [jour('2026-12-02', 98, [nuit]), jour('2026-12-03', 97, [nuit, matin])])
    expect(historiqueIncidents([s]).map((l) => [l.incident.id, l.date])).toEqual([
      ['matin', '2026-12-03'],
      ['nuit', '2026-12-02'],
    ])
  })
})

describe('la période en bref', () => {
  it('la disponibilité moyenne des services, leurs incidents sans les maintenances, et le dernier terminé', () => {
    const c = chiffresPeriode([
      service('A', [jour('2026-12-02', 99, [incident('mineur', '2026-12-02T10:30:00Z', 'a1')]), jour('2026-12-03', 100, [incident('maintenance')])]),
      service('B', [jour('2026-12-02', 100), jour('2026-12-03', 98, [incident('majeur', '2026-12-03T12:00:00Z', 'b1'), incident('mineur', null, 'b2')])]),
      service('C', [jour('2026-12-02', null), jour('2026-12-03', null)]),
    ])
    expect(c.disponibilite).toBeCloseTo((99.5 + 99) / 2)
    expect(c.incidents).toBe(3)
    expect(c.dernier?.incident.id).toBe('b1')
    expect(c.depuis).toBeNull()
  })

  it('un suivi plus court que la période dit depuis quand il mesure ; sans aucune mesure, rien n’est affirmé', () => {
    expect(chiffresPeriode([service('A', [jour('2026-12-01', null), jour('2026-12-02', null), jour('2026-12-03', 100)])]).depuis).toBe('2026-12-03')
    expect(chiffresPeriode([service('A', [jour('2026-12-01', null)])])).toEqual({ disponibilite: null, depuis: null, incidents: 0, dernier: null })
  })

  it('ce qui se passe en ce moment : les pannes avant les lenteurs, jamais une maintenance ni un incident fini', () => {
    const liste = incidentsEnCours([service('A', [jour('2026-12-03', 99, [incident('mineur', null, 'lent'), incident('maintenance', null), incident('majeur', '2026-12-03T11:00:00Z', 'fini')])]), service('B', [jour('2026-12-03', 90, [incident('majeur', null, 'panne')])])])
    expect(liste.map((l) => `${l.service}/${l.incident.id}`)).toEqual(['B/panne', 'A/lent'])
  })
})

describe('les formats français', () => {
  it('pourcentages tronqués, jamais arrondis vers le haut', () => {
    expect([99.98, 99.999, 96.7361, 100, 99.98587].map(formatPourcentage)).toEqual([`99,98${ESP}%`, `99,99${ESP}%`, `96,73${ESP}%`, `100${ESP}%`, `99,98${ESP}%`])
  })

  it('durées', () => {
    expect([47, 72, 120, 0.4].map(formatDuree)).toEqual([`47${ESP}min`, `1${ESP}h${ESP}12${ESP}min`, `2${ESP}h`, 'moins d’une minute'])
  })

  it('depuis combien de temps, en gros ; le mois en court pour un téléphone', () => {
    expect([12, 59.6, 60, 23 * 60, 24 * 60, 12.5 * 24 * 60].map(formatAnciennete)).toEqual([`12${ESP}min`, `1${ESP}h`, `1${ESP}h`, `23${ESP}h`, `1${ESP}jour`, `12${ESP}jours`])
    expect(['2026-12', '2026-05'].map(formatMoisCourt)).toEqual(['Déc.', 'Mai'])
  })

  it('dates longues, sans décalage de fuseau', () => {
    expect([formatDateLongue('2026-12-03'), formatDateLongue('2026-09-06')]).toEqual(['Jeudi 3 décembre 2026', 'Dimanche 6 septembre 2026'])
  })

  it('il y a combien de temps', () => {
    expect([2_000, 12_000, 185_000, 7_300_000].map((ms) => depuis(0, ms))).toEqual(['à l’instant', `il y a 12${ESP}s`, `il y a 3${ESP}min`, `il y a 2${ESP}h`])
  })

  it('la phrase lue sur chaque barre', () => {
    expect(descriptionJour(jour('2026-12-03', null), 0)).toBe('Jeudi 3 décembre 2026 : aucune donnée disponible.')
    expect(descriptionJour(jour('2026-12-03', 100), 0)).toBe(`Jeudi 3 décembre 2026 : disponibilité 100${ESP}%, aucun incident signalé.`)
    expect(descriptionJour(jour('2026-12-03', 96.73, [incident('majeur')]), 0)).toMatch(
      new RegExp(`^Jeudi 3 décembre 2026 : disponibilité 96,73${ESP}%\\. 1 incident : Coupure \\(Panne majeure · 47${ESP}min, de \\d\\d:\\d\\d à \\d\\d:\\d\\d\\)\\.$`),
    )
    const enCours = incident('mineur', null)
    expect(descriptionJour(jour('2026-12-03', 99, [enCours]), Date.parse('2026-12-03T10:23:00Z'))).toContain(`Incident mineur · en cours depuis 23${ESP}min`)
  })
})
