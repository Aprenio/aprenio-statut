/* L'aperçu publié en ligne (scripts/apercu.mjs) : la page avec des données fictives. */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { Page } from './Page'
import { chargeurDemo, chargeurTempsDemo } from './statut/donneesDemo'

const ouverture = Date.now()

createRoot(document.getElementById('racine')!).render(
  <StrictMode>
    <Page charger={chargeurDemo(ouverture)} temps={chargeurTempsDemo(ouverture)} demo />
  </StrictMode>,
)
