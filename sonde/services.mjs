// Les services vérifiés par la sonde, dans l'ordre de la page : la plateforme Aprenio d'aujourd'hui (app.aprenio.fr,
// admin.aprenio.fr), puis l'ancienne plateforme (aprenio.fr), tant qu'elle sert. Chaque service a un nom et une ligne
// d'explication compréhensibles par un organisme de formation (affichés sur la page), et l'une de ces vérifications :
// - url + contient : la page répond, avec un repère qu'elle doit contenir (une page d'erreur ou un autre site ne passe pas) ;
// - parties : plusieurs adresses, qui doivent toutes répondre (`cle` : avec la clé publique de Supabase de l'ancienne
//   plateforme, secret SUPABASE_CLE_PUBLIQUE ; sans ce secret, ces parties-là ne sont pas vérifiées) ;
// - sante : une ligne de l'état de santé public de la plateforme (GET /api/health, lu une seule fois par passage :
//   « plateforme » = le serveur répond et joint sa base de données et Redis ; « worker » = le programme qui envoie les
//   e-mails, les documents et les notifications donne signe de vie ; « stockage » = l'espace des fichiers répond) ;
// - parcours : le parcours d'un utilisateur avec le compte d'essai (se connecter, lire sa session, se déconnecter :
//   verifications.mjs), seulement quand les secrets SONDE_BETA_EMAIL et SONDE_BETA_MOT_DE_PASSE existent.
// Réglages facultatifs : titrePanne (le titre de l'incident), lenteur: false (pas d'incident « lenteurs » : un état, pas
// un temps de réponse), courbe: false (pas de courbe des temps de réponse), public: false (vérifié et suivi par les
// alertes, mais absent de la page et du rapport mensuel).

/** L'adresse de la plateforme Aprenio : les pages des organismes et l'état de santé (/api/health). */
export const PLATEFORME = 'https://app.aprenio.fr'
/** La console d'Aprenio (l'espace de l'équipe Aprenio). */
export const CONSOLE = 'https://admin.aprenio.fr'
/** La bêta : seul endroit où passe le parcours complet avec un compte d'essai (jamais un compte de la production). */
export const BETA = 'https://staging.aprenio.fr'
/** L'engagement de disponibilité de chaque service, par mois (rapport mensuel, tableau de la page). */
export const OBJECTIF_DISPONIBILITE = 99.9

/** Le repère de la page de connexion : le champ du mot de passe (le formulaire s'est bien affiché). */
const FORMULAIRE_CONNEXION = 'name="motDePasse"'

export const SERVICES = [
  { id: 'plateforme', nom: 'Plateforme', description: 'Les pages de votre organisme, sur app.aprenio.fr', sante: 'plateforme' },
  {
    id: 'connexion',
    nom: 'Connexion',
    description: 'La page pour se connecter à Aprenio',
    titrePanne: 'Connexion impossible',
    url: `${PLATEFORME}/connexion`,
    contient: FORMULAIRE_CONNEXION,
  },
  {
    id: 'appli',
    nom: 'Appli des apprenants',
    description: 'L’appli Aprenio installée sur les téléphones',
    parties: [
      { nom: 'fiche de l’appli', url: `${PLATEFORME}/manifest.webmanifest`, contient: '"start_url"' },
      { nom: 'fonctionnement hors ligne', url: `${PLATEFORME}/sw.js`, contient: 'precache' },
    ],
  },
  {
    id: 'console',
    nom: 'Console d’Aprenio',
    description: 'L’espace de gestion de l’équipe Aprenio',
    // sans session, la console mène à sa page de connexion : elle doit s'afficher, à l'adresse de la console
    url: `${CONSOLE}/administration`,
    contient: FORMULAIRE_CONNEXION,
  },
  {
    id: 'envois',
    nom: 'Envois des e-mails et des documents',
    description: 'E-mails, documents, notifications et tâches automatiques',
    titrePanne: 'Envois des e-mails et des documents à l’arrêt',
    sante: 'worker',
    lenteur: false,
    courbe: false,
  },
  {
    id: 'fichiers',
    nom: 'Fichiers',
    description: 'Dépôt et téléchargement des documents et des photos',
    titrePanne: 'Fichiers inaccessibles',
    sante: 'stockage',
    lenteur: false,
    courbe: false,
  },
  // la bêta : le parcours complet avec le compte d'essai, pour être prévenu avant qu'une mise à jour casse la connexion
  // (absent de la page : seulement les alertes) ; il ne tourne qu'avec les secrets SONDE_BETA_EMAIL et SONDE_BETA_MOT_DE_PASSE
  { id: 'connexion-beta', nom: 'Connexion à la bêta', titrePanne: 'Connexion impossible sur la bêta', parcours: BETA, public: false },
]

/**
 * Les services d'avant, réunis une fois pour toutes sous un autre nom : jusqu'au 21/12/2026, la page suivait l'ancienne
 * plateforme en quatre lignes (pages, appli des apprenants, connexion, base de données). Leurs mesures sont rangées à part,
 * sous « ancienne » (regles.mjs, reunirServices), pour que la nouvelle plateforme prenne les noms « plateforme » et
 * « connexion » sans leur historique. Elles ne sont plus affichées (Kevin, 21/12/2026 : « ça ne sert à rien de l'afficher »).
 */
export const REUNIONS = [{ anciens: ['plateforme', 'apprenants', 'connexion', 'base'], nouveau: 'ancienne' }]
