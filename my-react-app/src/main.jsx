import { createElement, lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './responsive.css'
import { emailConfirmationPath, readEmailConfirmation } from './lib/emailConfirmation'
import LoadingIndicator from './LoadingIndicator'

const confirmation = readEmailConfirmation(new URL(window.location.href))
if (confirmation) {
  // Strip callback tokens before either route initializes Supabase Auth.
  window.history.replaceState(window.history.state, '', emailConfirmationPath)
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(error => console.warn('Offline support could not start.', error))
  })
}

const root = createRoot(document.getElementById('root'))
const screen = createElement(
  lazy(() => confirmation ? import('./EmailConfirmation.jsx') : import('./AuthGate.jsx')),
  { callback: confirmation }
)
root.render(
  <StrictMode>
    <Suspense fallback={<LoadingIndicator label="Loading InventoScan…" fullscreen />}>
      {screen}
    </Suspense>
  </StrictMode>
)
