import { useEffect, useRef, useState } from 'react'
import { sendVote } from './api.js'
import { distanceM } from './zones.js'

const ALERT_M = 300 // warn when a zone centre is this close
const LEAVE_M = 400 // zone counts as passed beyond this (gap stops GPS jitter re-alerting)
const STOP_SPEED = 0.8 // m/s, about 3 km/h
const STOP_SECONDS = 10
const BUZZ = { kite: [400], string: [800, 200, 800, 200, 800] }

function formatKm(m) {
  return m < 1000 ? `${Math.round(m / 50) * 50} m` : `${(m / 1000).toFixed(1)} km`
}

function playClip(audio, type, lang) {
  audio.src = `/voice/${type}-${lang}.mp3`
  audio.volume = 1
  audio.play().catch(() => {})
}

/** The zone to show: string zones first, then the nearest. */
function mostUrgent(near) {
  return [...near].sort((a, b) => (a.type === b.type ? a.d - b.d : a.type === 'string' ? -1 : 1))[0]
}

/**
 * Full-screen, hands-free ride mode. Never asks for a tap while moving.
 * @param {{ zones: object[], onExit: () => void }} props
 */
export default function RideMode({ zones, onExit }) {
  const [fix, setFix] = useState(null) // { lat, lng, speed, t }
  const [lang, setLang] = useState(() => localStorage.getItem('dor-voice') || 'en')
  const [askQueue, setAskQueue] = useState([]) // zones passed, to confirm once stopped
  const [stopped, setStopped] = useState(false)
  const [ending, setEnding] = useState(false)
  const [gpsError, setGpsError] = useState('')
  const audio = useRef(null)
  const alerted = useRef(new Set())
  const lastFix = useRef(null)
  const slowSince = useRef(null)

  // Unlock audio on the tap that opened ride mode, and keep the screen on.
  useEffect(() => {
    audio.current = new Audio('/voice/kite-en.mp3')
    audio.current.volume = 0
    audio.current.play().then(() => audio.current.pause()).catch(() => {})
    let lock = null
    navigator.wakeLock?.request('screen').then((l) => (lock = l)).catch(() => {})
    return () => { lock?.release(); audio.current.pause() }
  }, [])

  // GPS with speed (falls back to speed from the last two fixes).
  useEffect(() => {
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const { latitude: lat, longitude: lng } = p.coords
        const prev = lastFix.current
        let speed = p.coords.speed
        if (speed == null && prev) {
          const dt = (p.timestamp - prev.t) / 1000
          speed = dt > 0 ? distanceM(prev.lat, prev.lng, lat, lng) / dt : 0
        }
        const next = { lat, lng, speed: speed ?? 0, t: p.timestamp }
        lastFix.current = next
        setGpsError('')
        setFix(next)
      },
      () => setGpsError('lost'),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    )
    return () => navigator.geolocation.clearWatch(id)
  }, [])

  const near = fix
    ? zones.map((z) => ({ ...z, d: distanceM(fix.lat, fix.lng, z.lat, z.lng) })).filter((z) => z.d <= LEAVE_M)
    : []
  const inRange = near.filter((z) => z.d <= ALERT_M)
  const urgent = inRange.length ? mostUrgent(inRange) : null
  const nearest = fix && zones.length
    ? Math.min(...zones.map((z) => distanceM(fix.lat, fix.lng, z.lat, z.lng)))
    : null

  // Alert once per zone; when a zone is left behind, queue the "still there?" question.
  useEffect(() => {
    if (!fix) return
    for (const z of zones) {
      const d = distanceM(fix.lat, fix.lng, z.lat, z.lng)
      if (d <= ALERT_M && !alerted.current.has(z.id)) {
        alerted.current.add(z.id)
        playClip(audio.current, z.type, lang)
        navigator.vibrate?.(BUZZ[z.type])
      } else if (d > LEAVE_M && alerted.current.has(z.id)) {
        alerted.current.delete(z.id)
        setAskQueue((q) => (q.some((x) => x.id === z.id) ? q : [...q, z]))
      }
    }
    // Stopped = slower than walking pace for 10 s
    if (fix.speed < STOP_SPEED) {
      slowSince.current ??= fix.t
      setStopped(fix.t - slowSince.current >= STOP_SECONDS * 1000)
    } else {
      slowSince.current = null
      setStopped(false)
    }
  }, [fix, zones, lang])

  function answer(zone, vote) {
    sendVote(zone.id, vote).catch(() => {})
    setAskQueue((q) => q.filter((z) => z.id !== zone.id))
  }

  function chooseLang(l) {
    setLang(l)
    localStorage.setItem('dor-voice', l)
  }

  const asking = askQueue[0] && (stopped || ending) ? askQueue[0] : null
  useEffect(() => {
    if (ending && !asking) onExit()
  }, [ending, asking, onExit])

  return (
    <div className="ride">
      <div className="ride-top">
        <span>Ride mode</span>
        <div className="lang" role="group" aria-label="Voice language">
          <button className={lang === 'en' ? 'on' : ''} onClick={() => chooseLang('en')}>EN</button>
          <button className={lang === 'hi' ? 'on' : ''} onClick={() => chooseLang('hi')}>हिं</button>
        </div>
      </div>

      {urgent ? (
        <div className={`ride-alert ${urgent.type}`} role="alert">
          {urgent.type === 'string' ? <><span className="big-icon">⚠</span><strong>STRING ON ROAD</strong></> : <><span className="big-icon">🪁</span><strong>KITES FLYING</strong></>}
          <span className="dist">{Math.max(10, Math.round(urgent.d / 10) * 10)} m</span>
          <span className="say">{urgent.type === 'string' ? 'Slow down now, cover your neck' : 'Slow down, cover your neck'}</span>
        </div>
      ) : (
        gpsError ? (
          <div className="ride-alert gps-lost" role="alert">
            <strong>GPS LOST</strong>
            <span className="say">Alerts paused. Move to open sky.</span>
          </div>
        ) : (
          <div className="calm">
            <div className="live"><span className="live-dot" /> Listening for zones</div>
            <p className="calm-main">No reports nearby</p>
            {nearest && <p className="calm-sub">Nearest zone: {formatKm(nearest)} away</p>}
            <p className={`gps ${fix ? 'ok' : 'wait'}`}>{fix ? '● GPS OK' : '● Searching for GPS…'}</p>
            {zones.some((z) => z.demo) && <span className="demo-badge">Demo data</span>}
          </div>
        )
      )}

      {asking ? (
        <div className="ask">
          <p>{asking.type === 'string' ? 'String still on the road?' : 'Still kites here?'}</p>
          <div className="ask-buttons">
            <button onClick={() => answer(asking, 'active')}>Yes</button>
            <button onClick={() => answer(asking, 'cleared')}>Cleared</button>
          </div>
          <button className="skip" onClick={() => setAskQueue((q) => q.slice(1))}>Skip</button>
        </div>
      ) : (
        <p className="ride-note">Keep your eyes on the road. Alerts are spoken.</p>
      )}

      <button className="end-ride" onClick={() => setEnding(true)}>End ride</button>
    </div>
  )
}
