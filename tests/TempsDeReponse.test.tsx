// La carte « Temps de réponse » dans un navigateur simulé : une courbe par service, la valeur lue au clavier, les
// échecs en rouge, la période de 7 jours, le tableau des valeurs.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { genererTempsDemo } from '../src/statut/donneesDemo'
import type { Temps } from '../src/statut/temps'
import { TempsDeReponse } from '../src/statut/TempsDeReponse'

const OUVERTURE = new Date(2026, 11, 4, 15, 0).getTime() // vendredi 4 décembre 2026, 15 h

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(OUVERTURE)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

async function monter() {
  render(<TempsDeReponse charger={vi.fn(async () => genererTempsDemo(Date.now(), OUVERTURE))} />)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0)
  })
}

describe('les temps de réponse', () => {
  it('une courbe par service, avec son résumé ; la valeur au clavier ; les échecs en rouge', async () => {
    await monter()
    expect(screen.getByRole('heading', { name: 'Temps de réponse' })).toBeTruthy()
    const courbes = screen.getAllByRole('group', { name: /temps de réponse sur 24 heures/ })
    expect(courbes).toHaveLength(3)
    expect(courbes[0].getAttribute('aria-label')).toMatch(/^API, temps de réponse sur 24 heures : médiane \d+\u00a0ms, le plus lent [\d,]+\u00a0s \(\d\d:\d\d\), aucun échec\.$/)
    const api = courbes[0].closest('li') as HTMLElement
    expect(within(api).getByText(/^médiane \d+ ms$/)).toBeTruthy()
    act(() => courbes[0].focus())
    fireEvent.keyDown(courbes[0], { key: 'End' })
    expect(within(api).getByText(/^15:00 · [\d,]+ s$/)).toBeTruthy()
    fireEvent.keyDown(courbes[0], { key: 'ArrowLeft' })
    expect(within(api).getByText(/^14:55 · /)).toBeTruthy()
    fireEvent.keyDown(courbes[0], { key: 'Escape' })
    expect(within(api).getByText(/^médiane /)).toBeTruthy()
    // l'échec de l'application cette nuit : en rouge sous sa courbe, et dans son résumé
    expect(courbes[1].querySelectorAll('[data-echec]')).toHaveLength(1)
    expect(courbes[1].getAttribute('aria-label')).toContain('1 échec')
    // la lenteur de l'API (plus de 3 s) : l'échelle commune monte à 5 s et le seuil de lenteur s'affiche
    expect(screen.getByText(/en pointillés, le seuil de lenteur \(3 s\)/)).toBeTruthy()
  })

  it('7 jours : une médiane par heure ; le tableau des valeurs suit la période', async () => {
    await monter()
    expect(screen.getByText('Voir les valeurs (médiane de chaque heure)')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '7 jours' }))
    expect(screen.getByRole('button', { name: '7 jours' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getAllByRole('group', { name: /sur 7 jours/ })).toHaveLength(3)
    expect(screen.getAllByText('Il y a 7 jours')).toHaveLength(3)
    expect(screen.getByText('Voir les valeurs (médiane de chaque jour)')).toBeTruthy()
    expect(screen.getAllByRole('row').length).toBeGreaterThanOrEqual(8)
  })

  it('un service tout juste suivi : sa première mesure (arrondie à la seconde par la sonde) se voit', async () => {
    const genereLe = OUVERTURE + 780 // 15:00:00,780 : la sonde note la mesure à 15:00:01
    const temps: Temps = { genereLe: new Date(genereLe).toISOString(), services: [{ id: 'plateforme', nom: 'Plateforme', jour: [[Math.round(genereLe / 1000), 310]], semaine: [] }] }
    render(<TempsDeReponse charger={vi.fn(async () => temps)} />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(screen.getByRole('group', { name: /^Plateforme, temps de réponse sur 24 heures : médiane 310\u00a0ms/ })).toBeTruthy()
  })

  it('rien tant qu’aucune mesure n’est arrivée', async () => {
    render(<TempsDeReponse charger={vi.fn(async () => ({ genereLe: new Date().toISOString(), services: [] }))} />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(screen.queryByRole('heading', { name: 'Temps de réponse' })).toBeNull()
  })
})
