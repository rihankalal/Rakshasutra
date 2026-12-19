import { useEffect, useRef, useState } from 'react'
import { sendReport, uploadPhoto } from './api.js'
import { Icon } from './icons.jsx'

const UNDO_MS = 5000

/**
 * One-tap reporting at the rider's location. The report waits 5 s so it can be undone,
 * and a photo can be added in that time.
 * @param {{ t: object, position: [number, number] | null, locate: () => Promise<{ lng: number, lat: number }>, onSent: (zone: object, merged: boolean) => void, onMessage: (text: string) => void }} props
 */
export default function QuickReport({ t, position, locate, onSent, onMessage }) {
  const [pending, setPending] = useState(null) // { type, spot: promise of { lng, lat } }
  const [busy, setBusy] = useState(false)
  const timer = useRef(null)
  const current = useRef(null) // the report in progress, so a late location can't touch the next one
  const fileInput = useRef(null)

  useEffect(() => () => clearTimeout(timer.current), [])

  async function send(report, photo) {
    clearTimeout(timer.current)
    setBusy(true)
    try {
      const photoKey = photo ? await uploadPhoto(photo) : undefined
      const { zone, merged, photo_rejected: photoRejected } = await sendReport({ type: report.type, ...(await report.spot), photoKey })
      onSent(zone, merged)
      if (photoRejected) onMessage(t.photoRejected) // replaces the "added" message
    } catch (err) {
      onMessage(t[err.message] || t.reportFailed)
    } finally {
      setPending(null)
      setBusy(false)
    }
  }

  function start(type) {
    if (!position) {
      onMessage(t.needLocation)
      return
    }
    const report = { type, spot: locate() } // where the rider is at the tap, not where they were a while ago
    current.current = report
    report.spot.catch((err) => {
      if (current.current !== report) return
      undo()
      onMessage(t[err.message] || t.reportFailed)
    })
    setPending(report)
    timer.current = setTimeout(() => send(report), UNDO_MS)
  }

  function undo() {
    current.current = null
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
          <Icon name="kite" /> {t.kitesHere}
        </button>
        <button className="secondary string" disabled={!!pending} onClick={() => start('string')}>
          <Icon name="string" /> {t.manjaHere}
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
            {busy ? t.sending : t.reportedHere(t[pending.type])}
            {!busy && <span className="countdown" />}
          </span>
          {!busy && (
            <span className="pending-actions">
              <button onClick={pickPhoto}><Icon name="camera" /> {t.photo}</button>
              <button onClick={undo}>{t.undo}</button>
            </span>
          )}
        </div>
      )}
    </>
  )
}
