/* La page de statut.aprenio.fr : l'état des services, les temps de réponse, l'historique et les mois ; en dessous, la
   façon dont les mesures sont faites. En démonstration, l'avertissement « données fictives » vient en premier. */
import { Status, StatusLabel } from '@/components/ui/status'
import type { Chargeur } from './statut/api'
import { PageDeStatut } from './statut/PageDeStatut'
import type { Temps } from './statut/temps'
import { TempsDeReponse } from './statut/TempsDeReponse'

export function Page({ charger, temps, demo }: { charger: Chargeur; temps: (signal: AbortSignal) => Promise<Temps>; demo: boolean }) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 sm:gap-5">
      {demo && (
        <Status variant="info">
          <StatusLabel>Démonstration : services et incidents fictifs</StatusLabel>
        </Status>
      )}
      <PageDeStatut charger={charger}>
        <TempsDeReponse charger={temps} />
      </PageDeStatut>
      <p className="max-w-prose text-xs leading-relaxed text-muted-foreground">
        {demo
          ? 'L’incident en cours sur l’API se résout de lui-même deux minutes après l’ouverture de la page : elle se met à jour toute seule, toutes les 30 secondes, sans être rechargée.'
          : 'Chaque service est vérifié automatiquement toutes les 5 minutes environ, et la page se met à jour toute seule. Un jour gris n’a pas encore de mesure.'}
      </p>
    </main>
  )
}
