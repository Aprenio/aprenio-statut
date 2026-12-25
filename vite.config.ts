/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  // chemins relatifs : la page marche à l'adresse statut.aprenio.fr comme sous aprenio.github.io/aprenio-statut/
  base: './',
  // les pièces de src/components/ui se nomment comme dans la plateforme
  resolve: { alias: { '@': '/src' } },
  plugins: [react(), tailwindcss()],
  // la page construite est gardée dans le dépôt (site/) : la sonde la publie toutes les 5 minutes avec statut.json
  build: { outDir: 'site', emptyOutDir: true },
  // des ports à part, pour ne jamais gêner les serveurs des autres projets
  server: { port: 5188, strictPort: true },
  preview: { port: 5189, strictPort: true },
  test: { environment: 'jsdom', include: ['tests/**/*.test.{ts,tsx}'] },
})
