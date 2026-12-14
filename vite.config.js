import { execSync } from 'node:child_process'
import process from 'node:process'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { sentryVitePlugin } from '@sentry/vite-plugin'

// The commit being built: Netlify sets COMMIT_REF; Android builds happen locally, so ask git. A
// build with uncommitted changes to tracked files is marked "-dirty", since no commit matches it.
function localCommit() {
  try {
    const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim()
    const dirty = execSync('git status --porcelain --untracked-files=no', { encoding: 'utf8' }).trim()
    return dirty ? `${sha}-dirty` : sha
  } catch {
    return ''
  }
}

// Readable stack traces in Sentry: with SENTRY_AUTH_TOKEN set (a secret in Netlify's Production
// context), the build makes source maps, uploads them to Sentry, and deletes them from dist/, so
// they are never served. Without the token (local dev, previews, tests) there are no source maps.
const uploadSourceMaps = Boolean(process.env.SENTRY_AUTH_TOKEN)

// https://vite.dev/config/
// `vite build --mode android` (npm run build:android) builds the copy bundled into the Android app.
export default defineConfig(({ command, mode }) => {
  // Error reports name the commit they came from; Vite exposes VITE_* variables to the app
  // (lib/errorReporting.js).
  process.env.VITE_RELEASE ||= process.env.COMMIT_REF || (command === 'build' ? localCommit() : '')
  const android = mode === 'android'

  return {
    build: { sourcemap: uploadSourceMaps ? 'hidden' : false },
    plugins: [react(), VitePWA({
      registerType: 'autoUpdate',
      // On the web, register the service worker with a deferred script, so it never holds up the
      // first render. The Android app registers none: its files are already on the phone, and its
      // web view can't fetch sw.js anyway ("An unknown error occurred when fetching the script"),
      // so every launch of build 5 sent that error to Sentry (VARIETY-H2O-2). 1.0's registration
      // failed the same way, which is why the update from 1.0 opened straight into 1.1.
      injectRegister: android ? false : 'script-defer',
      // Should any Android install still have a service worker, the one it would update to deletes
      // its caches and unregisters itself.
      selfDestroying: android,
      workbox: {
        // The service worker's own source maps would be written after the Sentry upload deletes
        // the app's, and then served; it's library code, so skip them.
        sourcemap: false,
        // A new deploy's service worker takes over at once, so the next load or launch runs the
        // new build. autoUpdate turns these on only with injectRegister 'auto', so 'script-defer'
        // above had quietly turned them off: the new worker waited until every window of the site
        // closed, which a home-screen app on an iPhone rarely does. Open pages aren't reloaded
        // (an admin could be mid-entry); one that asks for a file the deploy removed reloads
        // itself (vite:preloadError in main.jsx). CI checks the built sw.js for both.
        skipWaiting: true,
        clientsClaim: true,
      },
      manifest: {
        name: 'Variety H2O + Ice Cream Tracker',
        short_name: 'Variety H2O',
        description: 'Gallons tracker for prepaid water account',
        theme_color: '#ffffff',
        background_color: '#f6f8fb',
        display: 'standalone',
        // No orientation lock: a web app manifest can't lock phones only, and tablets should rotate.
        icons: [
          {
            src: 'icon-192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png'
          },
          // Android crops home-screen icons to its own shape (circle, squircle). This icon's
          // background is opaque white and the artwork sits inside the centre 80% safe zone, so it
          // can be cropped without losing any of it.
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ]
      }
    }), sentryVitePlugin({
      disable: !uploadSourceMaps,
      org: 'gk-company-llc',
      project: 'variety-h2o',
      authToken: process.env.SENTRY_AUTH_TOKEN,
      release: {
        name: process.env.VITE_RELEASE || undefined,
        // Ties the release to its commit, so Sentry can name the commit that likely caused an
        // error. Sentry reads the commits from GitHub, so the build's shallow clone doesn't matter;
        // if the lookup fails, the plugin logs it and the deploy goes on.
        setCommits: process.env.COMMIT_REF ? { repo: 'rkansagra/VH2O', commit: process.env.COMMIT_REF } : undefined,
      },
      sourcemaps: { filesToDeleteAfterUpload: ['./dist/**/*.map'] },
      telemetry: false,
    })],
  }
})
