/* statut.aprenio.fr : la page lit statut.json, réécrit toutes les 5 minutes par la sonde (sonde/sonde.mjs) ;
   l'adresse avec ?demo montre la démonstration aux données fictives. */
import '@fontsource-variable/inter'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { Page } from './Page'
import { chargeurApi } from './statut/api'
import { chargeurDemo, chargeurTempsDemo } from './statut/donneesDemo'
import { chargeurTemps } from './statut/temps'

const demo = new URLSearchParams(location.search).has('demo')
// le paramètre t passe outre les caches : chaque lecture prend le dernier statut.json publié
const ouverture = Date.now()
const charger = demo ? chargeurDemo(ouverture) : chargeurApi(() => `statut.json?t=${Date.now()}`)
const temps = demo ? chargeurTempsDemo(ouverture) : chargeurTemps(() => `temps.json?t=${Date.now()}`)

createRoot(document.getElementById('racine')!).render(
  <StrictMode>
    <Page charger={charger} temps={temps} demo={demo} />
  </StrictMode>,
)
