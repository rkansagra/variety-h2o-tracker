import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Capacitor } from '@capacitor/core'
import { App as CapacitorApp } from '@capacitor/app'
import { ScreenOrientation } from '@capacitor/screen-orientation'
// Nunito, served from this site (not Google Fonts): no render-blocking third-party stylesheet,
// and no visitor's IP address sent to Google just to draw text.
import '@fontsource-variable/nunito/wght.css'
import './index.css'
import RewardsApp from './App.jsx'
import CrashScreen from './components/CrashScreen.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import { initErrorReporting } from './lib/errorReporting.js'

// Before anything else runs, so errors from the start are reported (production builds with
// VITE_SENTRY_DSN set only). Sentry itself loads after the page does; earlier errors are queued
// (see lib/errorReporting.js).
initErrorReporting({ platform: Capacitor.getPlatform(), release: import.meta.env.VITE_RELEASE || undefined })

// Sections load their code when first opened. If a deploy replaced those files while this page
// was open, loading one fails: reload once to pick up the new version. The stored time stops a
// reload loop if the files really are unreachable (offline, say). preventDefault() makes Vite
// resolve the failed import with undefined, which lib/lazyScreen.js waits out until the reload.
window.addEventListener('vite:preloadError', (event) => {
  try {
    const last = Number(sessionStorage.getItem('vh2o-chunk-reload') || 0)
    if (Date.now() - last < 10000) return
    sessionStorage.setItem('vh2o-chunk-reload', String(Date.now()))
  } catch {
    // Storage blocked: no loop guard, so don't reload; the crash screen offers Reload instead.
    return
  }
  event.preventDefault()
  window.location.reload()
})

// Phones stay portrait; tablets (shortest screen side >= 600dp, the same line as the app's tablet
// size class) rotate freely. The Android manifest no longer forces portrait, so this is the only
// lock. On the web it's a no-op -- the installed web app has no orientation lock either.
function isPhoneSizedScreen() {
  return Math.min(window.screen.width, window.screen.height) < 600
}

async function enforcePortraitLock() {
  if (Capacitor.getPlatform() === 'web') {
    return
  }

  try {
    if (isPhoneSizedScreen()) {
      await ScreenOrientation.lock({ orientation: 'portrait' })
    } else {
      await ScreenOrientation.unlock()
    }
  } catch (err) {
    console.warn('Screen orientation lock failed:', err)
  }
}

let appStateChangeListener = null

async function setupLifecycleRelock() {
  if (Capacitor.getPlatform() === 'web') {
    return
  }

  try {
    appStateChangeListener = await CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) {
        void enforcePortraitLock()
      }
    })
  } catch (err) {
    console.warn('App lifecycle listener setup failed:', err)
  }
}

void enforcePortraitLock()
void setupLifecycleRelock()

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    if (appStateChangeListener) {
      void appStateChangeListener.remove()
      appStateChangeListener = null
    }
  })
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary fallback={<CrashScreen />}>
      <RewardsApp />
    </ErrorBoundary>
  </StrictMode>,
)
