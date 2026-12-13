import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import { App } from './App.tsx'
import { isNativeApp } from './lib/native.ts'
import { createAppRecognition } from './lib/appSpeech.ts'
import { setAppRecognition } from './lib/voice.ts'
import { openHash } from './lib/push.ts'
import { classicShareRedirect } from './lib/redirect.ts'
import { takeShare } from './lib/share.ts'
import { isWebsite } from './lib/shell.ts'
import { checkOnResume, rememberRegistration } from './lib/update.ts'
import './style.css'

// In the iPhone app, live text comes from the iPhone's own speech recognition.
if (isNativeApp) setAppRecognition(createAppRecognition(() => import('@capacitor-community/speech-recognition')))

// Old shared-list links belong to the classic app: go there before drawing anything.
const classic = classicShareRedirect(location, import.meta.env.BASE_URL)
if (classic) {
  location.replace(classic)
} else {
  // Shared in from another app (the manifest's share_target): keep it for the dump box.
  try {
    takeShare(location, history, sessionStorage)
  } catch (error) {
    console.warn('Kuteos: could not keep the shared text', error)
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

// Offline app shell + "Add to Home Screen". A new version installs in the background and
// reloads the page when it takes over; a half-typed dump survives because the draft is saved.
// The iPhone and desktop apps load kuteos.com live, so this keeps them current and working
// offline too. Only a copy bundled inside an older install of an app goes without.
if (isWebsite(location)) {
  registerSW({
    immediate: true,
    // The apps are mostly brought back rather than opened, so coming back looks for a new version too.
    onRegisteredSW: (_url, registration) => {
      if (!registration) return
      rememberRegistration(registration)
      checkOnResume(() => void registration.update().catch(() => {}))
    },
  })
  // A reminder tapped while Kuteos is open: the service worker (public/push-sw.js) says where to go.
  navigator.serviceWorker?.addEventListener('message', (event) => {
    const hash = openHash(event.data)
    if (hash) location.hash = hash
  })
}
