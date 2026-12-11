import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      // Todos los iconos y JSON de public/ quedan cubiertos por workbox.globPatterns sin duplicar entradas
      includeAssets: [],
      manifest: {
        name: 'Hanzi HSK 1–2 · Repaso de Caracteres',
        short_name: 'Hanzi HSK',
        description:
          'PWA 100 % sin red para practicar escritura, trazos, radicales y mnemotecnias de Hanzi HSK 1 y HSK 2.',
        lang: 'es',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait-primary',
        theme_color: '#C23B2B',
        background_color: '#F8F5EE',
        categories: ['education', 'productivity'],
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/pwa-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Precache app shell, icons, and full local HSK 1-2 datasets (metadata + strokes)
        globPatterns: ['**/*.{js,css,html,svg,png,ico,json,woff2}'],
        // Ensure hanzi-strokes.json (~1-2 MB) is always precached
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        navigateFallback: '/index.html',
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/.*\.supabase\.co\/.*/i,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /\/data\/.*\.json$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'hanzi-local-data-v1',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
      devOptions: {
        enabled: true,
        type: 'module',
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          hanzi: ['hanzi-writer'],
          supabase: ['@supabase/supabase-js'],
        },
      },
    },
  },
});
