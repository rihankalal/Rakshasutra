import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// If the app crashes on a phone, show why instead of a blank screen.
function showCrash(message) {
  const box = document.createElement('div')
  box.className = 'crash'
  box.textContent = `Dor Alert could not start on this browser. Please send this to the team: ${message}`
  document.body.appendChild(box)
}
window.addEventListener('error', (e) => showCrash(e.message || String(e.error)))
window.addEventListener('unhandledrejection', (e) => showCrash(String(e.reason)))

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
