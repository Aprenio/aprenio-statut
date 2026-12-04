// Fabrique l'aperçu publié en ligne, en un seul fichier, à partir de la construction (npm run apercu -- <sortie>) :
// la page avec des données fictives (src/demo.tsx), sans doctype ni <head>, React 18 chargé depuis cdnjs (des
// « cales » font passer les imports de React vers window.React), la police Inter prise chez Google Fonts.
import { build } from 'esbuild'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const sortie = process.argv[2]
if (!sortie) throw new Error('Indiquer le fichier à écrire : node scripts/apercu.mjs <sortie.html>')

const racine = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dossierAssets = join(racine, 'site', 'assets')
const feuille = readdirSync(dossierAssets).find((f) => f.endsWith('.css'))
if (!feuille) throw new Error('Aucune feuille de style dans site/assets : lancer d’abord « vite build ».')
// les polices du site ne sont pas publiées avec l'aperçu : on retire leurs @font-face (Inter vient de Google Fonts)
const css = readFileSync(join(dossierAssets, feuille), 'utf8').replace(/@font-face\{[^}]*\}/g, '')

const cales = {
  react: join(racine, 'scripts', 'cales', 'react.cjs'),
  'react-dom/client': join(racine, 'scripts', 'cales', 'react-dom-client.cjs'),
  'react/jsx-runtime': join(racine, 'scripts', 'cales', 'jsx-runtime.cjs'),
}
const resultat = await build({
  entryPoints: [join(racine, 'src', 'demo.tsx')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2020',
  jsx: 'automatic',
  write: false,
  legalComments: 'none',
  loader: { '.css': 'empty' },
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [
    {
      name: 'cales-react',
      setup(b) {
        b.onResolve({ filter: /^(react|react-dom\/client|react\/jsx-runtime)$/ }, (a) => ({ path: cales[a.path] }))
      },
    },
  ],
})
const js = resultat.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
const fragment = `<title>Page de statut 90 jours</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap">
<style>${css}</style>
<div id="racine" lang="fr"></div>
<script src="https://cdnjs.cloudflare.com/ajax/libs/react/18.3.1/umd/react.production.min.js"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/react-dom/18.3.1/umd/react-dom.production.min.js"></script>
<script>${js}</script>
`
writeFileSync(sortie, fragment)
console.log(`${sortie} : ${Math.round(fragment.length / 1024)} Ko (script ${Math.round(js.length / 1024)} Ko, styles ${Math.round(css.length / 1024)} Ko)`)
