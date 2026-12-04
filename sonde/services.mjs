// Les services vérifiés par la sonde, dans l'ordre de la page.
// - contient : un repère que la page doit contenir (une page d'erreur ou un autre site ne passe pas) ;
// - cle : la demande se fait avec la clé publique de Supabase, rangée dans le secret SUPABASE_CLE_PUBLIQUE du dépôt.
//   Sans ce secret, ces services ne sont pas vérifiés et n'apparaissent pas sur la page.
const SUPABASE = 'https://wlqanyqgskwdpuztaglr.supabase.co'

export const SERVICES = [
  { id: 'plateforme', nom: 'Plateforme', url: 'https://aprenio.fr/', contient: '<div id="root"' },
  { id: 'apprenants', nom: 'Appli des apprenants', url: 'https://apprenants.aprenio.fr/', contient: '<div id="espace"' },
  { id: 'connexion', nom: 'Connexion', url: `${SUPABASE}/auth/v1/health`, cle: true },
  // public.sonde_base() (migration 100 de la plateforme) : rend l'heure du serveur, ne lit aucune table
  { id: 'base', nom: 'Base de données', url: `${SUPABASE}/rest/v1/rpc/sonde_base`, cle: true },
]
