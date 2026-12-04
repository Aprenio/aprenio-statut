// Les données de démonstration : 90 jours pour trois services, trois incidents passés (la coupure de la base a aussi
// touché l'application, expliquée par un message de l'équipe), une maintenance passée, une maintenance prévue, et un
// incident en cours sur l'API qui se résout deux minutes après l'ouverture.
import { describe, expect, it } from 'vitest'
import { genererDemo } from '../src/statut/donneesDemo'
import { disponibiliteGlobale, etatActuel, formatPourcentage, historiqueIncidents, niveauDuJour } from '../src/statut/modele'

const OUVERTURE = new Date(2026, 11, 4, 15, 0).getTime() // vendredi 4 décembre 2026, 15 h
const MINUTE = 60_000
const ESP = ' '

describe('les données de démonstration', () => {
  const r = genererDemo(OUVERTURE, OUVERTURE)
  const service = (id: string) => r.services.find((s) => s.id === id)!

  it('trois services, 90 jours du 6 septembre au 4 décembre 2026 ; la base surveillée depuis 85 jours', () => {
    expect(r.services.map((s) => s.nom)).toEqual(['API', 'Application Web', 'Base de données'])
    for (const s of r.services) {
      expect(s.jours).toHaveLength(90)
      expect([s.jours[0].date, s.jours[89].date]).toEqual(['2026-09-06', '2026-12-04'])
    }
    expect(service('base').jours.slice(0, 5).every((j) => j.disponibilite === null)).toBe(true)
    expect(service('base').jours[5].disponibilite).toBe(100)
  })

  it('trois incidents passés, une maintenance passée et un incident en cours, du plus récent au plus ancien', () => {
    expect(historiqueIncidents(r.services).map((l) => [l.service, l.date, l.incident.gravite, l.incident.fin === null])).toEqual([
      ['API', '2026-12-04', 'mineur', true],
      ['Application Web', '2026-11-22', 'mineur', false],
      ['Application Web', '2026-11-14', 'maintenance', false],
      ['Base de données', '2026-11-14', 'maintenance', false],
      ['Application Web', '2026-10-22', 'majeur', false],
      ['Base de données', '2026-10-22', 'majeur', false],
      ['API', '2026-09-24', 'mineur', false],
    ])
    expect(r.services.map(etatActuel)).toEqual(['degrade', 'operationnel', 'operationnel'])
    expect(service('base').jours[89 - 43].incidents[0].messages?.[0].texte).toBe('Redémarrage imprévu chez notre hébergeur : aucune donnée n’a été perdue.')
  })

  it('une maintenance prévue dans trois jours, de 20 h à 21 h, pour l’application', () => {
    expect(r.annonces).toEqual([
      {
        id: 'maintenance-web',
        titre: 'Mise à jour de l’application',
        debut: new Date(2026, 11, 7, 20, 0).toISOString(),
        fin: new Date(2026, 11, 7, 21, 0).toISOString(),
        services: ['web'],
        message: 'L’application web sera indisponible pendant une heure.',
      },
    ])
  })

  it('les couleurs et la disponibilité de la période', () => {
    expect(service('base').jours.map(niveauDuJour).filter((n) => n !== 'ok')).toEqual(['inconnu', 'inconnu', 'inconnu', 'inconnu', 'inconnu', 'majeur', 'maintenance'])
    expect(r.services.map((s) => formatPourcentage(disponibiliteGlobale(s.jours)!))).toEqual([`99,98${ESP}%`, `99,94${ESP}%`, `99,96${ESP}%`])
  })

  it('la disponibilité mois par mois : quatre mois, celui en cours marqué ; la base sous l’objectif en octobre', () => {
    expect(r.objectif).toBe(99.9)
    expect(r.rapports?.map((m) => [m.mois, m.enCours])).toEqual([
      ['2026-12', true],
      ['2026-11', false],
      ['2026-10', false],
      ['2026-09', false],
    ])
    const octobre = r.rapports?.find((m) => m.mois === '2026-10')
    expect(octobre?.services.map((s) => [s.id, formatPourcentage(s.disponibilite ?? 0), s.incidents, s.minutesPanne])).toEqual([
      ['api', `100${ESP}%`, 0, 0],
      ['web', `99,90${ESP}%`, 1, 44],
      ['base', `99,89${ESP}%`, 1, 47],
    ])
  })

  it('l’incident en cours se résout deux minutes après l’ouverture', () => {
    const plusTard = genererDemo(OUVERTURE + 3 * MINUTE, OUVERTURE)
    expect(plusTard.services.map(etatActuel)).toEqual(['operationnel', 'operationnel', 'operationnel'])
    expect(plusTard.services[0].jours[89].incidents[0].fin).toBe(new Date(OUVERTURE + 2 * MINUTE).toISOString())
  })
})
