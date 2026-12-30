// La carte « État des services » dans un navigateur simulé : chaque service et son état, 90 barres, le pied du
// graphique, l'infobulle au survol et au clavier, la mise à jour toutes les 30 secondes (en pause quand l'onglet est
// caché), l'annonce d'un changement d'état, les erreurs.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { genererDemo } from '../src/statut/donneesDemo'
import { PageDeStatut } from '../src/statut/PageDeStatut'

const OUVERTURE = new Date(2026, 11, 4, 15, 0).getTime() // vendredi 4 décembre 2026, 15 h
const ESP = '\u00a0'

function visibilite(v: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v })
  document.dispatchEvent(new Event('visibilitychange'))
}

async function avancer(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

async function monter() {
  const charger = vi.fn(async () => genererDemo(Date.now(), OUVERTURE))
  render(<PageDeStatut charger={charger} />)
  await avancer(0)
  return charger
}

const ligne = (nom: string) => screen.getByRole('heading', { name: nom }).closest('li') as HTMLElement
const infobulle = () => document.querySelector('[data-infobulle]')

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(OUVERTURE)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  visibilite('visible')
})

describe('la carte', () => {
  it('chaque service, son état, 90 barres et le pied du graphique', async () => {
    await monter()
    expect(within(ligne('API')).getByText('Performance dégradée')).toBeTruthy()
    expect(within(ligne('Application Web')).getByText('Opérationnel')).toBeTruthy()
    expect(within(ligne('Base de données')).getByText('Opérationnel')).toBeTruthy()
    for (const nom of ['API', 'Application Web', 'Base de données']) {
      expect(within(ligne(nom)).getAllByRole('button')).toHaveLength(90)
      expect(within(ligne(nom)).getByText('Il y a 90 jours')).toBeTruthy()
      expect(within(ligne(nom)).getByText('Aujourd’hui')).toBeTruthy()
    }
    expect(ligne('API').textContent).toContain(`99,98${ESP}% de disponibilité`)
    expect(ligne('Base de données').textContent).toContain(`99,96${ESP}% de disponibilité`)
    // sous le nom, ce que fait le service, en mots de tous les jours
    expect(within(ligne('Application Web')).getByText('Les pages de la plateforme')).toBeTruthy()
    expect(screen.getByText('Perturbation en cours : API')).toBeTruthy()
  })

  it('la période en bref : la disponibilité, les incidents, celui qui dure, puis depuis quand il n’y en a plus', async () => {
    await monter()
    const bref = screen.getByRole('group', { name: 'La période en bref' })
    expect(bref.textContent).toContain(`Disponibilité99,96${ESP}%en moyenne, sur les 90 derniers jours`)
    expect(bref.textContent).toContain('Incidents5sur les 90 derniers jours')
    expect(bref.textContent).toContain(`Incident en cours23${ESP}minAPI`)
    await avancer(150_000)
    expect(bref.textContent).toContain(`Sans incident1${ESP}minle dernier : API`)
  })

  it('l’historique en frise : cinq incidents d’abord, tous d’un clic', async () => {
    await monter()
    expect(screen.getByRole('heading', { name: /^Historique des incidents/ }).textContent).toBe('Historique des incidents (7)')
    const frise = screen.getByRole('list', { name: 'Incidents, du plus récent au plus ancien' })
    expect(within(frise).getAllByRole('listitem')).toHaveLength(5)
    expect(within(frise).getAllByRole('listitem')[0].textContent).toContain(`Temps de réponse élevésAPI · Incident mineur · en cours depuis 23${ESP}min`)
    fireEvent.click(screen.getByRole('button', { name: 'Voir les 2 autres' }))
    expect(within(frise).getAllByRole('listitem')).toHaveLength(7)
    expect(frise.textContent).toContain('Latence élevée sur l’API')
    fireEvent.click(screen.getByRole('button', { name: 'Voir moins' }))
    expect(within(frise).getAllByRole('listitem')).toHaveLength(5)
  })

  it('la maintenance prévue sous le résumé ; le message de l’équipe dans l’infobulle ; la maintenance en bleu', async () => {
    await monter()
    const annonces = screen.getByRole('list', { name: 'Maintenances annoncées' })
    expect(annonces.textContent).toContain('Maintenance prévue lundi 7 décembre de 20:00 à 21:00 · Application Web')
    expect(annonces.textContent).toContain('L’application web sera indisponible pendant une heure.')
    const base = within(ligne('Base de données')).getAllByRole('button')
    fireEvent.pointerEnter(base[89 - 43])
    expect(infobulle()?.textContent).toMatch(/Message de l’équipe \(\d\d:\d\d\) : Redémarrage imprévu chez notre hébergeur/)
    fireEvent.pointerEnter(base[89 - 20])
    expect(infobulle()?.textContent).toContain('Mise à jour de la base de données')
    expect(infobulle()?.textContent).toContain(`Maintenance · 40${ESP}min, de 22:00 à 22:40`)
    expect(base[89 - 20].className).toContain('bg-barre-maintenance')
    expect(base[89 - 20].getAttribute('aria-label')).toContain('message de l’équipe : L’application et la base sont indisponibles pendant la mise à jour.')
  })

  it('l’infobulle au survol : la date, la disponibilité, les incidents avec leur durée', async () => {
    await monter()
    const barres = within(ligne('API')).getAllByRole('button')
    fireEvent.pointerEnter(barres[89])
    expect(infobulle()?.textContent).toContain('Vendredi 4 décembre 2026')
    expect(infobulle()?.textContent).toContain(`Disponibilité : 99,52${ESP}%`)
    expect(infobulle()?.textContent).toContain('Temps de réponse élevés')
    expect(infobulle()?.textContent).toContain(`Incident mineur · en cours depuis 23${ESP}min`)
    fireEvent.pointerEnter(barres[88])
    expect(infobulle()?.textContent).toContain('Jeudi 3 décembre 2026')
    expect(infobulle()?.textContent).toContain('Aucun incident signalé')
    fireEvent.pointerLeave(barres[88].closest('[role="group"]')!.parentElement!)
    expect(infobulle()).toBeNull()

    const base = within(ligne('Base de données')).getAllByRole('button')
    fireEvent.pointerEnter(base[0])
    expect(infobulle()?.textContent).toContain('Aucune donnée disponible')
    fireEvent.pointerEnter(base[89 - 43])
    expect(infobulle()?.textContent).toContain('Base de données indisponible après un redémarrage imprévu')
    expect(infobulle()?.textContent).toMatch(new RegExp(`Panne majeure · 47${ESP}min, de \\d\\d:\\d\\d à \\d\\d:\\d\\d`))
  })

  it('au clavier : une seule tabulation par rangée, les flèches passent d’un jour à l’autre', async () => {
    await monter()
    const barres = within(ligne('API')).getAllByRole('button')
    expect(barres.filter((b) => b.tabIndex === 0)).toEqual([barres[89]])
    act(() => barres[89].focus())
    expect(infobulle()?.textContent).toContain('Vendredi 4 décembre 2026')
    fireEvent.keyDown(barres[89], { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(barres[88])
    expect(barres[88].tabIndex).toBe(0)
    expect(infobulle()?.textContent).toContain('Jeudi 3 décembre 2026')
    fireEvent.keyDown(barres[88], { key: 'Home' })
    expect(document.activeElement).toBe(barres[0])
    expect(barres[0].getAttribute('aria-label')).toBe(`Dimanche 6 septembre 2026 : disponibilité 100${ESP}%, aucun incident signalé.`)
    fireEvent.keyDown(barres[0], { key: 'PageDown' })
    expect(document.activeElement).toBe(barres[7])
    fireEvent.keyDown(barres[7], { key: 'Escape' })
    expect(infobulle()).toBeNull()
  })
})

describe('la disponibilité mois par mois', () => {
  it('un service par ligne, un mois par colonne, « sous l’objectif » quand l’engagement n’est pas tenu', async () => {
    await monter()
    // repliée : elle s'ouvre d'un clic sur son titre
    const titre = screen.getByRole('heading', { name: 'Disponibilité mois par mois' })
    expect(titre.closest('details')!.open).toBe(false)
    fireEvent.click(titre)
    expect(titre.closest('details')!.open).toBe(true)
    // le nom entier du mois ; sur téléphone, un nom court que les lecteurs d'écran ignorent
    expect(screen.getAllByRole('columnheader').map((c) => c.querySelector('span')?.textContent ?? c.textContent)).toEqual(['Service', 'Décembre 2026', 'Novembre 2026', 'Octobre 2026', 'Septembre 2026'])
    const base = screen.getByRole('rowheader', { name: 'Base de données' }).closest('tr')!.querySelectorAll('td')
    expect([...base].map((c) => c.textContent)).toEqual([`100${ESP}%`, `100${ESP}%`, `99,89${ESP}%sous l’objectif1 incident`, `100${ESP}%`])
    expect(screen.getByText(/Objectif : 99,9/)).toBeTruthy()
  })
})

describe('la mise à jour automatique', () => {
  it('toutes les 30 secondes, en pause quand l’onglet est caché, rattrapée à son retour', async () => {
    const charger = await monter()
    expect(charger).toHaveBeenCalledTimes(1)
    expect(screen.getByText('à l’instant')).toBeTruthy()
    await avancer(30_000)
    expect(charger).toHaveBeenCalledTimes(2)
    visibilite('hidden')
    await avancer(90_000)
    expect(charger).toHaveBeenCalledTimes(2)
    expect(screen.getByText('il y a 1 min')).toBeTruthy()
    visibilite('visible')
    await avancer(0)
    expect(charger).toHaveBeenCalledTimes(3)
  })

  it('l’heure affichée est celle de la dernière vérification des services, pas celle de la lecture', async () => {
    const charger = vi.fn(async () => ({ ...genererDemo(Date.now(), OUVERTURE), genereLe: new Date(Date.now() - 47 * 60_000).toISOString() }))
    render(<PageDeStatut charger={charger} />)
    await avancer(0)
    expect(screen.getByText('il y a 47 min')).toBeTruthy()
    expect(screen.getByText('il y a 47 min').closest('span')?.textContent).toBe(`Vérifié il y a 47${ESP}min`)
  })

  it('annonce le retour à la normale quand l’incident se résout', async () => {
    await monter()
    await avancer(150_000)
    expect(within(ligne('API')).getByText('Opérationnel')).toBeTruthy()
    expect(screen.getByText('API : Opérationnel')).toBeTruthy()
    expect(screen.getByText('Tous les services sont opérationnels')).toBeTruthy()
  })

  it('une mise à jour ratée garde les dernières données et le signale', async () => {
    const charger = await monter()
    charger.mockRejectedValueOnce(new Error('Le serveur ne répond pas.'))
    await avancer(30_000)
    expect(screen.getByText(/Mise à jour impossible, nouvel essai dans 30/)).toBeTruthy()
    expect(within(ligne('API')).getAllByRole('button')).toHaveLength(90)
    await avancer(30_000)
    expect(screen.queryByText(/Mise à jour impossible/)).toBeNull()
  })

  it('un premier chargement raté : un message et « Réessayer »', async () => {
    const charger = vi.fn().mockRejectedValueOnce(new Error('Le serveur a répondu 503.')).mockImplementation(async () => genererDemo(Date.now(), OUVERTURE))
    render(<PageDeStatut charger={charger} />)
    await avancer(0)
    expect(screen.getByRole('alert').textContent).toContain('Le serveur a répondu 503.')
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }))
    await avancer(0)
    expect(within(ligne('API')).getAllByRole('button')).toHaveLength(90)
  })
})
