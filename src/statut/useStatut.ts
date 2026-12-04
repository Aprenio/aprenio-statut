/* =====================================================================
   ÉTAT DES SERVICES — la mise à jour automatique : un premier chargement, puis un nouveau toutes les 30 secondes,
   sans recharger la page. Jamais deux demandes à la fois ; en pause quand l'onglet est caché, rattrapée dès son
   retour ; si une mise à jour échoue, les dernières données restent affichées et l'erreur est signalée.
   ===================================================================== */
import { useCallback, useEffect, useRef, useState } from 'react'
import { INTERVALLE_MS, type ReponseStatut } from './modele'

export interface Sondage<T = ReponseStatut> {
  donnees: T | null
  /** dernière mise à jour réussie (horodatage en millisecondes) */
  misAJourLe: number | null
  /** message de la dernière erreur ; null après une réussite */
  erreur: string | null
  /** une demande est en cours */
  chargement: boolean
  /** relance une mise à jour tout de suite */
  actualiser: () => void
}

type Etat<T> = Omit<Sondage<T>, 'actualiser'>

const messageErreur = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Erreur inconnue.')

/** La relecture automatique, pour statut.json (par défaut) comme pour temps.json. */
export function useStatut<T = ReponseStatut>(charger: (signal: AbortSignal) => Promise<T>, intervalleMs: number = INTERVALLE_MS): Sondage<T> {
  const [etat, setEtat] = useState<Etat<T>>({ donnees: null, misAJourLe: null, erreur: null, chargement: true })
  const chargerRef = useRef(charger)
  const actualiserRef = useRef<() => void>(() => {})

  useEffect(() => {
    chargerRef.current = charger
  }, [charger])

  useEffect(() => {
    let actif = true
    let minuteur: ReturnType<typeof setTimeout> | undefined
    let demande: AbortController | null = null
    let derniereTentative = 0

    const planifier = (delai: number) => {
      clearTimeout(minuteur)
      if (actif && document.visibilityState !== 'hidden') minuteur = setTimeout(tirer, delai)
    }

    async function tirer() {
      clearTimeout(minuteur)
      if (!actif || demande) return
      const c = (demande = new AbortController())
      derniereTentative = Date.now()
      setEtat((e) => (e.chargement ? e : { ...e, chargement: true }))
      try {
        const donnees = await chargerRef.current(c.signal)
        if (actif) setEtat({ donnees, misAJourLe: Date.now(), erreur: null, chargement: false })
      } catch (e) {
        if (actif && !c.signal.aborted) setEtat((s) => ({ ...s, erreur: messageErreur(e), chargement: false }))
      } finally {
        demande = null
        planifier(intervalleMs)
      }
    }

    const surVisibilite = () => {
      if (document.visibilityState === 'hidden') return clearTimeout(minuteur)
      const ecoule = Date.now() - derniereTentative
      if (ecoule >= intervalleMs) void tirer()
      else planifier(intervalleMs - ecoule)
    }

    actualiserRef.current = () => void tirer()
    document.addEventListener('visibilitychange', surVisibilite)
    void tirer()
    return () => {
      actif = false
      clearTimeout(minuteur)
      demande?.abort()
      document.removeEventListener('visibilitychange', surVisibilite)
    }
  }, [intervalleMs])

  const actualiser = useCallback(() => actualiserRef.current(), [])
  return { ...etat, actualiser }
}
