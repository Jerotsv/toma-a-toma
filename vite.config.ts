/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: '/toma-a-toma/',
  // Los tests de lógica corren en Node; los de interfaz llevan // @vitest-environment jsdom.
  test: { setupFiles: ['src/test/setup.ts'], unstubGlobals: true },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // Una versión nueva se instala en segundo plano y se usa la próxima vez que abras la app.
      registerType: 'prompt',
      includeAssets: ['icon.svg', 'icon-192.png', 'icon-512.png'],
      manifest: {
        id: '/toma-a-toma/',
        name: 'Toma a toma · la medicación de tu familia, compartida',
        short_name: 'Toma a toma',
        description: 'Quién le dio qué medicina, a qué hora y cuándo toca la siguiente. Para toda la familia, también las mascotas.',
        lang: 'es',
        theme_color: '#227a72',
        background_color: '#e1f1ee',
        display: 'standalone',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // push-sw.js (en public/) muestra los avisos que manda el servidor.
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png,woff2}'], importScripts: ['push-sw.js'] },
    }),
  ],
})
