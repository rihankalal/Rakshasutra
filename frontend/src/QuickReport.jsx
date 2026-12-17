import { useEffect, useRef, useState } from 'react'
import { sendReport, uploadPhoto } from './api.js'
import { Icon } from './icons.jsx'

const UNDO_MS = 5000
const NAMES = { kite: 'Kites flying', string: 'String on road' }

/**
 * One-tap reporting at the rider's location. The report waits 5 s so it can be undone,
 * and a photo can be added in that time.
 * @param {{ position: [number, number] | null, onSent: (zone: object, merged: boolean) => void, onMessage: (text: string) => void }} props
 */
export default function QuickReport({ position, onSent, onMessage }) {
  const [pending, setPending] = useState(null) // { type, lat, lng }
  const [busy, setBusy] = useState(false)
  const timer = useRef(null)
  const fileInput = useRef(null)

  useEffect(() => () => clearTimeout(timer.current), [])

  async function send(report, photo) {
    clearTimeout(timer.current)
    setBusy(true)
    try {
      const photoKey = photo ? await uploadPhoto(photo) : undefined
      const { zone, merged } = await sendReport({ ...report, photoKey })
      onSent(zone, merged)
    } catch (err) {
      onMessage(err.message)
    } finally {
      setPending(null)
      setBusy(false)
    }
  }

  function start(type) {
    if (!position) {
      onMessage('Turn on location first, so the report lands in the right place.')
      return
    }
    const report = { type, lat: position[1], lng: position[0] }
    setPending(report)
    timer.current = setTimeout(() => send(report), UNDO_MS)
  }

  function undo() {
    clearTimeout(timer.current)
    setPending(null)
  }

  function pickPhoto() {
    clearTimeout(timer.current) // wait for the camera instead of the countdown
    fileInput.current.click()
  }

  return (
    <>
      <div className="report-row">
        <button className="secondary kite" disabled={!!pending} onClick={() => start('kite')}>
          <Icon name="kite" /> Kites here
        </button>
        <button className="secondary string" disabled={!!pending} onClick={() => start('string')}>
          <Icon name="string" /> String here
        </button>
      </div>
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => pending && send(pending, e.target.files[0])}
        onCancel={() => pending && send(pending)}
      />
      {pending && (
        <div className={`pending ${pending.type}`} role="status">
          <span className="pending-text">
            {busy ? 'Sending…' : <>{NAMES[pending.type]} reported here</>}
            {!busy && <span className="countdown" />}
          </span>
          {!busy && (
            <span className="pending-actions">
              <button onClick={pickPhoto}><Icon name="camera" /> Photo</button>
              <button onClick={undo}>Undo</button>
            </span>
          )}
        </div>
      )}
    </>
  )
}
