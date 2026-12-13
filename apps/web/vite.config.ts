import { execSync } from 'node:child_process'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { diniGunlerIcs, ICS_FILE } from './src/lib/diniGunler.ts'

// While Kuteos 2 is being built it is published as a preview at kuteos.com/next/.
// At switch-over, build with KUTEOS_WEB_BASE=/ to serve it from the site root.
const base = process.env.KUTEOS_WEB_BASE || '/'

// Shown in Settings, so it's easy to tell which version a device is running.
function buildName(): string {
  const at = new Date().toISOString().slice(0, 16).replace('T', ' ')
  try {
    return `${at} UTC · ${execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()}`
  } catch {
    return `${at} UTC`
  }
}

export default defineConfig({
  base,
  define: { __KUTEOS_BUILD__: JSON.stringify(buildName()) },
  build: {
    rolldownOptions: {
      output: {
        // Keep stable libraries in their own cacheable chunks so app updates only re-download
        // the small changed view/app bundles, and no single script stays over 500 kB.
        codeSplitting: {
          minSize: 4000,
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'supabase', test: /node_modules[\\/]@supabase[\\/]/ },
            { name: 'zod', test: /node_modules[\\/]zod[\\/]/ },
          ],
        },
      },
    },
  },
  plugins: [
    react(),
    // The religious days as a calendar file next to the app (kuteos.com/dini-gunler.ics),
    // for "Takvime ekle": calendars subscribe to it, from the same table the app shows.
    {
      name: 'dini-gunler-ics',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (!req.url?.split('?')[0]?.endsWith(`/${ICS_FILE}`)) return next()
          res.setHeader('Content-Type', 'text/calendar; charset=utf-8')
          res.end(diniGunlerIcs())
        })
      },
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: ICS_FILE, source: diniGunlerIcs() })
      },
    },
    // Installable app ("Add to Home Screen" on iPhone) with an offline app shell.
    // Data requests go straight to Supabase and are never cached by the service worker;
    // the app keeps its own copy of the data in IndexedDB (src/lib/cache.ts).
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      includeAssets: ['logo.svg', 'apple-touch-icon.png'],
      manifest: {
        id: base,
        name: 'Kuteos',
        short_name: 'Kuteos',
        description: 'Dump everything on your mind. Kuteos sorts it.',
        start_url: base,
        scope: base,
        display: 'standalone',
        background_color: '#f7f7f5',
        theme_color: '#111113',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        // "Share to Kuteos" from other apps (Android): opens the app with ?title=&text=&url=,
        // which src/lib/share.ts puts into the dump box for the user to send.
        share_target: {
          action: base,
          method: 'GET',
          params: { title: 'title', text: 'text', url: 'url' },
        },
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        navigateFallback: 'index.html',
        // At the site root, /classic/ is the classic app and /next/ the old preview's redirect:
        // never answer them with this one.
        navigateFallbackDenylist: [/^\/classic(\/|$)/, /^\/next(\/|$)/, /\.ics$/],
        cleanupOutdatedCaches: true,
        // A new version takes over at once and registerSW reloads the page ("autoUpdate").
        // vite-plugin-pwa 2 no longer sets these for autoUpdate, so without them a new version
        // waited until every Kuteos tab and the installed app were closed.
        skipWaiting: true,
        clientsClaim: true,
        // Reminders: the push and notificationclick handlers (public/push-sw.js).
        importScripts: ['push-sw.js'],
      },
    }),
  ],
})
