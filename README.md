# État des services Aprenio

La page **statut.aprenio.fr** montre, pour chaque service de la plateforme Aprenio, son état actuel et sa
disponibilité jour par jour sur 90 jours. Elle s'alimente toute seule : une sonde vérifie les services toutes les
5 minutes environ (voir « Le rythme de la sonde »).

Démonstration avec des données fictives : **statut.aprenio.fr/?demo**

## Ce qui est vérifié

La plateforme d'aujourd'hui : app.aprenio.fr et la console d'Aprenio. Sous chaque nom, la page dit en une ligne à quoi
sert le service.

| Service | Vérification |
|---|---|
| Plateforme | l'état de santé public de la plateforme (`https://app.aprenio.fr/api/health`) répond 200 : le serveur tourne et joint sa base de données et Redis (sinon, l'alerte dit lequel est en panne) |
| Connexion | la page https://app.aprenio.fr/connexion s'affiche avec son formulaire (le champ du mot de passe) |
| Appli des apprenants | l'appli installable répond : sa fiche (`manifest.webmanifest`) et son fonctionnement hors ligne (`sw.js`) |
| Console d'Aprenio | https://admin.aprenio.fr/administration mène à la page de connexion de la console, qui s'affiche |
| Envois des e-mails et des documents | d'après l'état de santé : le programme qui envoie les e-mails, les documents, les notifications et fait les tâches automatiques (le « worker ») donne signe de vie |
| Fichiers | d'après l'état de santé : l'espace des fichiers (Scaleway) répond |

L'état de santé n'est demandé qu'une fois par passage, pour la plateforme, les envois et les fichiers. Il ne donne
que le résumé public (« ok », « panne ») : aucun jeton n'est utilisé. Quand le serveur ne répond pas du tout, seule
la plateforme est comptée en panne : on ne sait alors rien des envois ni des fichiers, et ces passages ne comptent pas
pour eux. Les envois et les fichiers sont des états : ils n'ont ni « lenteurs » ni courbe de temps de réponse.

La signature en ligne (DocuSeal), que l'état de santé suit aussi, n'est pas affichée tant qu'aucune fonction de la
plateforme ne s'en sert : une ligne à ajouter dans `sonde/services.mjs` (`sante: 'signatures'`) le jour venu.

Les mesures de l'ancienne plateforme, suivie en quatre lignes jusqu'au 21/12/2026 (plateforme, appli des apprenants,
connexion, base de données), ont été rangées une fois pour toutes à part, sous « ancienne » (`REUNIONS` dans
`sonde/services.mjs`, `reunirServices` dans `sonde/regles.mjs`) : la nouvelle plateforme prend les noms « plateforme » et
« connexion » sans leur historique. Elles ne sont plus affichées : l'ancienne plateforme n'est plus suivie (Kevin,
21/12/2026 : « ça ne sert à rien de l'afficher »). La plateforme n'a besoin d'aucun secret ; le secret
`SUPABASE_CLE_PUBLIQUE` du dépôt ne sert plus.

## Les règles

- Un échec est revérifié 5 secondes plus tard : un raté passager ne compte pas.
- **Panne majeure** : deux échecs de suite (pas de réponse en 10 secondes, une erreur, ou une page inattendue).
  Elle commence au premier échec et se termine toute seule à la première réponse.
- **Incident mineur** : deux réponses lentes de suite (plus de 3 secondes). Il se termine à la première réponse rapide.
- **Disponibilité d'un jour** : la part des vérifications réussies (jours comptés à l'heure de Paris).
- Un jour **gris** n'a pas de mesure : un service tout juste suivi remplit sa rangée jour après jour.

## Le parcours complet sur la bêta (compte d'essai)

Avec un compte d'essai, la sonde fait aussi le parcours d'un vrai utilisateur sur la **bêta**
(https://staging.aprenio.fr) : **se connecter, lire sa session** (une vraie lecture au nom d'un utilisateur
connecté), **se déconnecter**. Il prévient (ticket « Panne en cours : Connexion impossible sur la bêta ») avant
qu'une mise à jour qui casse la connexion n'arrive en production. Il n'apparaît pas sur la page ni dans le rapport
mensuel : seulement dans les alertes. Sans compte, il ne tourne pas.

1. Sur la bêta, créez un compte réservé à la sonde (une adresse qui n'est à personne, la boîte n'a pas besoin
   d'exister) avec un mot de passe long tiré de votre gestionnaire de mots de passe. Ne lui donnez **aucun rôle** :
   il ne voit rien, n'apparaît dans aucune promotion, et n'a pas de double vérification (un compte qui demande un
   code fait échouer le parcours, et le ticket le dit).
2. GitHub → ce dépôt → **Settings** → **Secrets and variables** → **Actions** → deux secrets :
   `SONDE_BETA_EMAIL` (l'adresse) et `SONDE_BETA_MOT_DE_PASSE` (le mot de passe).

Le compte se connecte à chaque passage et sa session est fermée aussitôt ; chaque connexion s'inscrit au journal de
sécurité de la bêta. Le dépôt est public : l'adresse et le mot de passe ne s'écrivent **que** dans les secrets.

Le même parcours sur la production demande un compte d'essai dans la production : c'est une décision à prendre (un
compte de plus, et une connexion toutes les 5 minutes dans le journal de sécurité). Il suffirait alors de faire
passer le parcours par `PLATEFORME` dans `sonde/services.mjs`, avec ses propres secrets.

## Le rythme de la sonde

Le programmateur de GitHub ne tient pas les 5 minutes : il ne lance la sonde que quelques fois par jour (1 à 8 passages
par jour en décembre 2026, au lieu de 288). GitHub le dit lui-même : les lancements programmés sont retardés, voire
abandonnés, quand ses serveurs sont chargés. Avec si peu de passages, une panne de moins de quelques heures peut
passer inaperçue. La page le montre honnêtement (« Vérifié il y a 3 h », point orange au-delà de 20 minutes).

Le remède : un **réveil extérieur**, indépendant du serveur d'Aprenio, qui lance la sonde toutes les 5 minutes par
`workflow_dispatch` (déjà prévu dans `.github/workflows/sonde.yml`, rien à changer dans le dépôt) :

1. GitHub → **Settings** (du compte) → **Developer settings** → **Fine-grained tokens** → un jeton pour le seul dépôt
   `Aprenio/aprenio-statut`, avec la seule permission **Actions : Read and write**, valable un an (à renouveler).
2. Chez un service de tâches programmées gratuit (par exemple cron-job.org) : toutes les 5 minutes, une demande
   `POST https://api.github.com/repos/Aprenio/aprenio-statut/actions/workflows/sonde.yml/dispatches`, en-têtes
   `Authorization: Bearer <le jeton>` et `Accept: application/vnd.github+json`, corps `{"ref":"main"}`.

Le jeton ne peut que lancer les vérifications de ce dépôt : ni lire ni écrire son code.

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
pour chaque service de la page, la disponibilité du mois, l'objectif (**99,9 %**, réglable dans `sonde/services.mjs`)
atteint ou non, le nombre d'incidents, la durée des interruptions et le temps de réponse moyen, puis la liste des
incidents (avec vos messages) et des maintenances du mois. Sur la page : « Disponibilité mois par mois », qui s'ouvre d'un clic sur son titre (12 mois,
« sous l'objectif » quand l'engagement n'est pas tenu).

Pour voir à quoi il ressemble sans attendre : onglet **Actions** → **Sonde** → **Run workflow** → cocher « Envoyer le
rapport du mois en cours ».

## Les temps de réponse

Sous les services, une petite courbe par service qui a un temps de réponse (pas les envois ni les fichiers), **à la même
échelle** pour les comparer d'un coup d'œil : 24 heures (chaque vérification) ou 7 jours (médiane de chaque heure). Au
survol, au toucher ou au clavier (flèches) : l'heure et le temps mesuré. Les échecs sont en rouge sous la courbe ; le
seuil de lenteur (3 s) en pointillés quand l'échelle l'atteint. « Voir les valeurs » : le tableau, heure par heure ou
jour par jour. La sonde garde chaque mesure 7 jours (`temps.json`, publié à côté de `statut.json`).

## Expliquer un incident

**Répondez à l'e-mail d'alerte** (ou commentez le ticket) : votre réponse s'affiche avec l'incident sur la page,
dans l'infobulle du jour et dans l'historique. Seuls les messages de l'équipe (propriétaires, membres et
collaborateurs du dépôt) s'affichent : le dépôt est public, n'importe qui pourrait écrire.

## Annoncer une maintenance

1. Ouvrez **https://github.com/Aprenio/aprenio-statut/issues/new?template=maintenance.yml** (ou « New issue » →
   « Maintenance prévue »).
2. Remplissez le titre, le début et la fin (« 10/12/2026 20:00 », heure de Paris), les services concernés (aucun
   coché : tous) et le message à afficher.
3. La page l'affiche dans la minute (bandeau bleu). Pendant la maintenance, les vérifications des services cochés ne
   comptent pas et n'envoient pas d'alerte ; le jour s'affiche en bleu. À la fin, le ticket se ferme tout seul
   (« Maintenance terminée »).

Pour annuler : fermez le ticket. Pour changer une date : modifiez-le (« Edit »). Une date illisible reçoit une
réponse sur le ticket.

## Comment ça marche

1. `.github/workflows/sonde.yml` se lance toutes les 5 minutes (en vrai, quand GitHub le veut bien : voir « Le rythme
   de la sonde »), et aussitôt qu'un ticket ou un commentaire est écrit ; `sonde/annonces.mjs` lit d'abord les
   maintenances et les messages de l'équipe.
2. `sonde/sonde.mjs` vérifie les services (`sonde/services.mjs`, `sonde/verifications.mjs`), applique les règles
   (`sonde/regles.mjs`) et écrit les mesures dans `donnees.json`, gardé dans la branche **donnees** (un seul
   enregistrement, remplacé à chaque passage : l'historique ne grossit pas).
3. La page (`site/`) est publiée avec son `statut.json`. Ouverte dans un navigateur, elle relit `statut.json`
   toutes les 30 secondes sans recharger la page.

La page ne dépend pas du serveur d'Aprenio : si le serveur tombe, la page reste visible et le dit.

## Pourquoi cette solution plutôt qu'un autre outil

Choix revu le 21/12/2026 : on garde la sonde GitHub et la page GitHub Pages, gratuites, indépendantes du serveur
d'Aprenio, en français, avec les alertes, les maintenances et le rapport mensuel ; il leur manque seulement un réveil
fiable (ci-dessus).

- **Uptime Kuma** (licence MIT, un seul conteneur Docker) : très complet, mais il doit tourner sur un serveur ; sur
  celui d'Aprenio, il tomberait avec lui.
- **Gatus** (licence Apache 2.0, réglages en YAML, conditions sur la réponse comme `[BODY].services.worker == ok`) :
  le meilleur candidat si l'on voulait des vérifications à la minute, mais il lui faut un second petit serveur.
- **OpenStatus** (licence AGPL pour l'installer soi-même ; service en ligne) : l'offre gratuite ne suit qu'un service,
  toutes les 10 minutes ; à partir de 30 dollars par mois au-delà.

## Modifier

- **Ajouter ou retirer un service** : `sonde/services.mjs`, puis la même liste de noms dans le formulaire
  `.github/ISSUE_TEMPLATE/maintenance.yml` (les essais vérifient qu'ils correspondent).
- **Changer la page** : les fichiers de `src/`, puis `npm run build` (vérifie les types et met à jour `site/`, publié
  tel quel : à enregistrer avec la modification).
- **Les composants** sont ceux de la plateforme (demande du 25/12/2026 : Dice UI partout) : Dice UI et shadcn/ui, code copié dans `src/components/ui` sous le même nom que dans le dépôt de la
  plateforme (licence MIT), avec leurs couleurs dans `src/index.css`. Une mise à jour là-bas se recopie ici telle quelle.
- **Essais** : `npm test` (la page, les règles, les vérifications et la liste des services ; relancés par GitHub à
  chaque modification).
- **Voir la page en local** : `npm install`, puis `npm run dev` et http://localhost:5188/?demo
- **Une sonde en local** : `npm run sonde` (écrit `donnees/donnees.json` et `site/statut.json`, qui ne sont pas
  enregistrés).

## Les fichiers

| Fichier | Rôle |
|---|---|
| `src/statut/PageDeStatut.tsx` | la page : le bandeau (tout va bien, ou non), la période en trois chiffres, les services (pastille, barres, infobulle, légende), l'historique en frise, les mois |
| `src/statut/TempsDeReponse.tsx` | les courbes des temps de réponse et leur tableau |
| `src/statut/useStatut.ts` | la relecture toutes les 30 secondes |
| `src/statut/api.ts` | la lecture de `statut.json` : vérification et remise en forme |
| `src/statut/modele.ts` | la forme des données, les calculs, les formats français |
| `src/statut/donneesDemo.ts` | les données fictives de la démonstration |
| `src/components/ui/` | les composants de Dice UI et de shadcn/ui, copiés de la plateforme |
| `src/components/` | la pastille d'un état, le choix côte à côte, le logo |
| `src/index.css` | les couleurs (celles de la plateforme Aprenio), clair et sombre |
| `sonde/` | la sonde, ses vérifications, ses règles et la liste des services, avec leurs essais |

Le moteur de construction est fixé à la version 4.68.4 (`overrides` dans `package.json`), celle de la plateforme :
Windows bloque la version 4.70.0, trop récente.
