import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import { App } from './App.tsx'
import './style.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Offline app shell + "Add to Home Screen". A new version installs in the background and
// reloads the page when it takes over; a half-typed dump survives because the draft is saved.
registerSW({ immediate: true })
