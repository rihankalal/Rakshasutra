import { useState } from 'react'
import { sendReport } from './api.js'

const TYPES = [
  { id: 'kite', icon: '🪁', label: 'Kites in the sky' },
  { id: 'string', icon: '⚠', label: 'String on road' },
]

/**
 * Slide-up sheet: pick what you see, send it at your current location.
 * @param {{ position: [number, number] | null, onClose: () => void, onSent: (zone: object, merged: boolean) => void }} props
 */
export default function ReportSheet({ position, onClose, onSent }) {
  const [type, setType] = useState(null)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  async function send() {
    setSending(true)
    setError('')
    try {
      const { zone, merged } = await sendReport({ lat: position[1], lng: position[0], type })
      onSent(zone, merged)
    } catch (err) {
      setError(err.message)
      setSending(false)
    }
  }

  return (
    <div className="backdrop" onClick={onClose}>
      <section className="report" onClick={(e) => e.stopPropagation()} aria-label="Report">
        <h2>What do you see?</h2>
        <div className="choices">
          {TYPES.map((t) => (
            <button
              key={t.id}
              className={`choice ${t.id}${type === t.id ? ' picked' : ''}`}
              aria-pressed={type === t.id}
              onClick={() => setType(t.id)}
            >
              <span className="choice-icon">{t.icon}</span>
              {t.label}
              {type === t.id && <span className="tick">✓</span>}
            </button>
          ))}
        </div>
        {!position && <p className="hint">Waiting for your location…</p>}
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={!type || !position || sending} onClick={send}>
          {sending ? 'Sending…' : 'Send'}
        </button>
        <button className="link" onClick={onClose}>Cancel</button>
      </section>
    </div>
  )
}
