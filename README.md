# État des services Aprenio

La page **statut.aprenio.fr** montre, pour chaque service, son état actuel et sa disponibilité jour par jour sur
90 jours. Elle s'alimente toute seule : une sonde vérifie les services toutes les 5 minutes environ.

Démonstration avec des données fictives : **statut.aprenio.fr/?demo**

## Ce qui est vérifié

| Service | Vérification |
|---|---|
| Plateforme | https://aprenio.fr/ répond et c'est bien la plateforme |
| Appli des apprenants | https://apprenants.aprenio.fr/ répond et c'est bien l'appli |
| Connexion | le service de connexion de Supabase répond |
| Base de données | la base répond (fonction `public.sonde_base()`, migration 100 de la plateforme : elle rend l'heure du serveur et ne lit aucune table) |

La connexion et la base de données se vérifient avec la clé **publique** de Supabase, rangée dans le secret
`SUPABASE_CLE_PUBLIQUE` du dépôt. Sans ce secret, ces deux services ne sont pas vérifiés et n'apparaissent pas.

## Les règles

- Un échec est revérifié 5 secondes plus tard : un raté passager ne compte pas.
- **Panne majeure** : deux échecs de suite (pas de réponse en 10 secondes, une erreur, ou une page inattendue).
  Elle commence au premier échec et se termine toute seule à la première réponse.
- **Incident mineur** : deux réponses lentes de suite (plus de 3 secondes). Il se termine à la première réponse rapide.
- **Disponibilité d'un jour** : la part des vérifications réussies (jours comptés à l'heure de Paris).
- Un jour **gris** n'a pas de mesure : au début, la rangée se remplit jour après jour.

## Le parcours complet (compte d'essai)

Avec un compte d'essai, la vérification « Connexion » devient le parcours d'un vrai utilisateur : **se connecter,
lire ses droits** (une vraie lecture de la base au nom d'un utilisateur connecté), **se déconnecter**. Sans compte,
elle vérifie seulement que le service de connexion répond.

1. Supabase → **Authentication** → **Users** → **Add user** → **Create new user** : une adresse réservée (par exemple
   `sonde-statut@aprenio.fr`, la boîte n'a pas besoin d'exister), un mot de passe long tiré de votre gestionnaire de
   mots de passe, case **Auto Confirm User** cochée. Ne lui donnez **aucun rôle** dans la plateforme : il ne voit
   rien et n'apparaît dans aucune promotion.
2. GitHub → ce dépôt → **Settings** → **Secrets and variables** → **Actions** → deux secrets :
   `SONDE_EMAIL` (l'adresse) et `SONDE_MOT_DE_PASSE` (le mot de passe).

Le compte se connecte à chaque passage (toutes les 5 minutes) et sa session est fermée aussitôt.

## Les alertes

Quand un incident commence, la sonde ouvre un **ticket** dans ce dépôt (étiquette `panne` ou `lenteurs`) et
l'assigne aux personnes de la variable `ALERTER` du dépôt (identifiants GitHub séparés par des virgules ; Jamsta par
défaut) : **GitHub leur envoie l'e-mail**. Quand l'incident se termine, la sonde écrit « Rétabli à 14:52, après
47 min d'interruption » et ferme le ticket (nouvel e-mail).

Pour voir à quoi ressemble une alerte : onglet **Actions** → **Sonde** → **Run workflow** → cocher « Envoyer un
ticket d'essai ».

## Le rapport mensuel

Le **1er de chaque mois**, la sonde ouvre un ticket « Rapport de disponibilité : novembre 2026 » (étiquette
`rapport`), assigné comme les alertes : GitHub vous l'envoie par e-mail, à faire suivre à la direction. Il contient,
pour chaque service, la disponibilité du mois, l'objectif (**99,9 %**, réglable dans `sonde/services.mjs`) atteint ou
non, le nombre d'incidents, la durée des interruptions et le temps de réponse moyen, puis la liste des incidents
(avec vos messages) et des maintenances du mois. Sur la page : « Disponibilité mois par mois » (12 mois, « sous
l'objectif » quand l'engagement n'est pas tenu).

Pour voir à quoi il ressemble sans attendre : onglet **Actions** → **Sonde** → **Run workflow** → cocher « Envoyer le
rapport du mois en cours ».

## Les temps de réponse

Sous la carte, une petite courbe par service, **à la même échelle** pour les comparer d'un coup d'œil : 24 heures
(chaque vérification) ou 7 jours (médiane de chaque heure). Au survol, au toucher ou au clavier (flèches) : l'heure et
le temps mesuré. Les échecs sont en rouge sous la courbe ; le seuil de lenteur (3 s) en pointillés quand l'échelle
l'atteint. « Voir les valeurs » : le tableau, heure par heure ou jour par jour. La sonde garde chaque mesure 7 jours
(`temps.json`, publié à côté de `statut.json`).

## Expliquer un incident

**Répondez à l'e-mail d'alerte** (ou commentez le ticket) : votre réponse s'affiche avec l'incident sur la page,
dans l'infobulle du jour et dans l'historique. Seuls les messages de l'équipe (propriétaires, membres et
collaborateurs du dépôt) s'affichent : le dépôt est public, n'importe qui pourrait écrire.

## Annoncer une maintenance

1. Ouvrez **https://github.com/Aprenio/aprenio-statut/issues/new?template=maintenance.yml** (ou « New issue » →
   « Maintenance prévue »).
2. Remplissez le titre, le début et la fin (« 10/12/2026 20:00 », heure de Paris), les services concernés (aucun
   coché : tous) et le message à afficher.
3. La page l'affiche dans la minute ; la plateforme et l'appli des apprenants, 48 heures avant (bandeau bleu).
   Pendant la maintenance, les vérifications des services cochés ne comptent pas et n'envoient pas d'alerte ; le jour
   s'affiche en bleu. À la fin, le ticket se ferme tout seul (« Maintenance terminée »).

Pour annuler : fermez le ticket. Pour changer une date : modifiez-le (« Edit »). Une date illisible reçoit une
réponse sur le ticket.

## Comment ça marche

1. `.github/workflows/sonde.yml` se lance toutes les 5 minutes (GitHub prend parfois quelques minutes de retard),
   et aussitôt qu'un ticket ou un commentaire est écrit ; `sonde/annonces.mjs` lit d'abord les maintenances et les
   messages de l'équipe.
2. `sonde/sonde.mjs` vérifie les services (`sonde/services.mjs`), applique les règles (`sonde/regles.mjs`) et
   écrit les mesures dans `donnees.json`, gardé dans la branche **donnees** (un seul enregistrement, remplacé à
   chaque passage : l'historique ne grossit pas).
3. La page (`site/`) est publiée avec son `statut.json`. Ouverte dans un navigateur, elle relit `statut.json`
   toutes les 30 secondes sans recharger la page.

La page ne dépend pas de Supabase : si la base tombe, la page reste visible et le dit.

## Modifier

- **Ajouter ou retirer un service** : `sonde/services.mjs`.
- **Changer la page** : les fichiers de `src/`, puis `npm run build` (vérifie les types et met à jour `site/`).
- **Essais** : `npm test` (la page et les règles de la sonde ; relancés par GitHub à chaque modification).
- **Voir la page en local** : `npm install`, puis `npm run dev` et http://localhost:5188/?demo
- **Une sonde en local** : `npm run sonde` (écrit `donnees/donnees.json` et `site/statut.json`, qui ne sont pas enregistrés).

## Les fichiers

| Fichier | Rôle |
|---|---|
| `src/statut/PageDeStatut.tsx` | la carte (services, barres, infobulle, pied, résumé, légende, historique) |
| `src/statut/useStatut.ts` | la relecture toutes les 30 secondes |
| `src/statut/api.ts` | la lecture de `statut.json` : vérification et remise en forme |
| `src/statut/modele.ts` | la forme des données, les calculs, les formats français |
| `src/statut/donneesDemo.ts` | les données fictives de la démonstration |
| `src/index.css` | les couleurs (jetons de la plateforme Aprenio), clair et sombre |
| `sonde/` | la sonde et ses règles, avec leurs essais |

Le moteur de construction est fixé à la version 4.68.4 (`overrides` dans `package.json`), celle de la plateforme :
Windows bloque la version 4.70.0, trop récente.
