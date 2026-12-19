import { useState } from 'react'
import { Icon } from './icons.jsx'

/**
 * Call: opens the dialler on 108, Maharashtra's free ambulance number. Nothing is dialled until the
 * person presses call, and it needs no network of ours.
 * Share: sends a map link of this spot to someone the person picks. No numbers are stored.
 * `compact` (home screen) shows short words, so the pill hides as little of the map as it can.
 * @param {{ t: object, spot?: { lat: number, lng: number } | null, compact?: boolean }} props
 */
export default function Emergency({ t, spot, compact = false }) {
  const [note, setNote] = useState('') // what happened to the link, when there is no share sheet

  async function share() {
    const at = `${spot.lat.toFixed(5)},${spot.lng.toFixed(5)}`
    const url = `https://maps.google.com/?q=${at}`
    try {
      if (navigator.share) return await navigator.share({ url })
      await navigator.clipboard.writeText(url)
      setNote(t.linkCopied)
    } catch (err) {
      if (err.name === 'AbortError') return // the person closed the share sheet
      setNote(at) // cannot share or copy: show the spot to read out instead
    }
    setTimeout(() => setNote(''), 4000)
  }

  return (
    <div className="emergency">
      <a href="tel:108" aria-label={t.emergency}><Icon name="phone" /> {compact ? '108' : t.emergency}</a>
      {spot && (
        <button onClick={share} aria-label={note || t.shareSpot}>
          <Icon name="share" /> {note || (compact ? t.share : t.shareSpot)}
        </button>
      )}
    </div>
  )
}
