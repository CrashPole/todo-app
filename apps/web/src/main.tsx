import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import { App } from './App.tsx'
import { isDesktop } from './lib/desktop.ts'
import { isNativeApp, watchNativeShares } from './lib/native.ts'
import { openHash } from './lib/push.ts'
import { classicShareRedirect } from './lib/redirect.ts'
import { takeShare } from './lib/share.ts'
import './style.css'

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
// The desktop and iPhone apps already hold their own copy, and update by being reinstalled.
if (isNativeApp) {
  // Shared in through the iPhone app's Share Extension: into the dump box too.
  void watchNativeShares()
} else if (!isDesktop) {
  registerSW({ immediate: true })
  // A reminder tapped while Kuteos is open: the service worker (public/push-sw.js) says where to go.
  navigator.serviceWorker?.addEventListener('message', (event) => {
    const hash = openHash(event.data)
    if (hash) location.hash = hash
  })
}
