// L'accès aux tickets du dépôt, avec le jeton que GitHub donne à chaque passage (GITHUB_TOKEN) : null sans jeton.
export function clientGithub(jeton = process.env.GITHUB_TOKEN, depot = process.env.GITHUB_REPOSITORY) {
  if (!jeton || !depot) return null
  return async function github(methode, chemin, corps) {
    const reponse = await fetch(`https://api.github.com/repos/${depot}${chemin}`, {
      method: methode,
      headers: { Authorization: `Bearer ${jeton}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'aprenio-statut' },
      body: corps ? JSON.stringify(corps) : undefined,
    })
    if (!reponse.ok) throw new Error(`${methode} ${chemin} : ${reponse.status} ${(await reponse.text()).slice(0, 200)}`)
    return reponse.status === 204 ? null : reponse.json()
  }
}
