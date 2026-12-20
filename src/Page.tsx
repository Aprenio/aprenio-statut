/* La page de statut.aprenio.fr : la carte « État des services », avec au-dessus le nom d'Aprenio (la plateforme sert
   plusieurs organismes ; en démonstration, l'avertissement « données fictives ») et en dessous la façon dont les
   mesures sont faites. */
import type { Chargeur } from './statut/api'
import { PageDeStatut } from './statut/PageDeStatut'
import type { Temps } from './statut/temps'
import { TempsDeReponse } from './statut/TempsDeReponse'

export function Page({ charger, temps, demo }: { charger: Chargeur; temps: (signal: AbortSignal) => Promise<Temps>; demo: boolean }) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      {demo ? (
        <p className="inline-flex w-fit items-center gap-2 rounded-full border border-bord bg-surface px-3 py-1 text-xs font-medium text-doux">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-info" />
          Démonstration : services et incidents fictifs
        </p>
      ) : (
        <p className="text-sm font-semibold tracking-tight text-doux">Aprenio</p>
      )}
      <PageDeStatut charger={charger} niveauTitre={1} />
      <TempsDeReponse charger={temps} />
      <p className="max-w-prose text-xs leading-relaxed text-doux">
        {demo
          ? 'L’incident en cours sur l’API se résout de lui-même deux minutes après l’ouverture de la page : la carte se met à jour toute seule, toutes les 30 secondes, sans recharger la page.'
          : 'Chaque service est vérifié automatiquement toutes les 5 minutes environ, et la page se met à jour toute seule. Un jour gris n’a pas encore de mesure.'}
      </p>
    </div>
  )
}
