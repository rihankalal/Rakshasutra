import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// If the app crashes on a phone, show why instead of a blank screen.
function showCrash(message) {
  const box = document.createElement('div')
  box.className = 'crash'
  box.textContent = `Rakshasutra could not start on this browser. Please send this to the team: ${message}`
  document.body.appendChild(box)
}
window.addEventListener('error', (e) => showCrash(e.message || String(e.error)))
window.addEventListener('unhandledrejection', (e) => showCrash(String(e.reason)))

// Offline support (production only, so local development always gets fresh files)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {})
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
