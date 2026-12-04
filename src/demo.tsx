/* L'aperçu publié en ligne (scripts/apercu.mjs) : la page avec des données fictives. */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { Page } from './Page'
import { chargeurDemo } from './statut/donneesDemo'

createRoot(document.getElementById('racine')!).render(
  <StrictMode>
    <Page charger={chargeurDemo()} demo />
  </StrictMode>,
)
