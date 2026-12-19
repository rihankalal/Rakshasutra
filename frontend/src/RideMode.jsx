import { useEffect, useRef, useState } from 'react'
import { sendVote } from './api.js'
import { Icon } from './icons.jsx'
import Emergency from './Emergency.jsx'
import { DEMO_ROUTE, DEMO_ZONES, startDemoRide } from './demoRide.js'
import { EXACT_M, locationProblem } from './location.js'
import RideMap from './RideMap.jsx'
import { placeOnLine } from './route.js'
import { LANGS, STRINGS, VOICE_FOR } from './strings.js'
import { createVoice } from './voice.js'
import { distanceM } from './zones.js'

const ALERT_M = 300 // warn when a zone centre is this close
const LEAVE_M = 400 // zone counts as passed beyond this (gap stops GPS jitter re-alerting)
const AHEAD_DEG = 60 // a zone within ±60° of the direction of travel counts as ahead
const BEHIND_DEG = 110 // further off the direction of travel than this = behind
const PASSED_M = 60 // a zone behind the rider and this far away is passed
const MIN_MOVE_M = 25 // need this much movement to trust a computed heading (ignores GPS jitter)
const GPS_NUDGE_MS = 15000 // no fix for this long: ask the phone for one directly
const ROUGH_MS = 8000 // only rough fixes for this long = tell the rider why alerts can't work
const GPS_LOST_MS = 45000 // no fix for this long (even after asking) = GPS lost
const HOLD_MS = 1000 // press and hold End ride this long
const CLOSE_M = 100 // last stage: pulsing screen and a second, harder buzz
const REPEAT_MS = 10000 // the second spoken alert comes at least this long after the first
const INSIDE_M = 150 // a zone covers this much around its spot
const HEADS_UP_M = 500 // calm screen shows the zone ahead in its colour from here
const NEXT_M = 2000 // mention manja beyond the shown zone up to this far ahead
const OFF_ROUTE_M = 50 // further than this from the route line (plus GPS error) = going another way
const OFF_ROUTE_MS = 5000 // ...for this long, so one bad fix doesn't count
const REROUTE_GAP_MS = 15000 // at most one new route in this time
const ARRIVED_M = 150 // this close to the destination, no new route is needed
const BUZZ_CLOSE = [200, 100, 200, 100, 200, 100, 200]
const BUZZ = { kite: [400], string: [800, 200, 800, 200, 800] }

function formatKm(m) {
  return m < 1000 ? `${Math.round(m / 50) * 50} m` : `${(m / 1000).toFixed(1)} km`
}

/** Compass bearing from point 1 to point 2, in degrees. */
function bearingDeg(lat1, lng1, lat2, lng2) {
  const r = Math.PI / 180
  const y = Math.sin((lng2 - lng1) * r) * Math.cos(lat2 * r)
  const x = Math.cos(lat1 * r) * Math.sin(lat2 * r) - Math.sin(lat1 * r) * Math.cos(lat2 * r) * Math.cos((lng2 - lng1) * r)
  return (Math.atan2(y, x) / r + 360) % 360
}

function isAhead(fix, z, maxDeg = AHEAD_DEG) {
  const diff = Math.abs(((bearingDeg(fix.lat, fix.lng, z.lat, z.lng) - fix.heading + 540) % 360) - 180)
  return diff <= maxDeg
}

/** The zone to show: string zones first, then the nearest. */
function mostUrgent(near) {
  return [...near].sort((a, b) => (a.type === b.type ? a.d - b.d : a.type === 'string' ? -1 : 1))[0]
}

/**
 * Full-screen, hands-free ride mode. Never asks for a tap while moving.
 * @param {{ zones: object[], start?: { lng: number, lat: number, accuracy: number } | null, routeLine?: number[][], onReroute?: (from: [number, number], heading: number) => void, lang: string, onLang: (l: string) => void, demo?: boolean, onExit: () => void }} props
 */
export default function RideMode({ zones: liveZones, start, routeLine, onReroute, lang, onLang, demo = false, onExit }) {
  const t = STRINGS[lang]
  const zones = demo ? DEMO_ZONES : liveZones
  // { lat, lng, speed, t, heading, accuracy }; starts from the home screen's fix when that is exact
  const [fix, setFix] = useState(() => (
    !demo && start && start.accuracy <= EXACT_M ? { ...start, speed: 0, t: Date.now(), heading: null } : null
  ))
  const [askQueue, setAskQueue] = useState([]) // zones passed, to confirm once the ride has ended
  const [ending, setEnding] = useState(false)
  const [mapReady, setMapReady] = useState(false)
  const demoGo = demo && mapReady // the demo starts once the map has drawn, never on a blank screen
  // ...but a slow or missing map (bad network) never blocks the demo for more than 4 s
  useEffect(() => {
    if (!demo) return
    const id = setTimeout(() => setMapReady(true), 4000)
    return () => clearTimeout(id)
  }, [demo])
  const endRef = useRef(null)
  const [gpsError, setGpsError] = useState('')
  const [active, setActive] = useState([]) // ids of zones currently alerting
  const [holding, setHolding] = useState(false)
  const holdTimer = useRef(null)
  const voice = useRef(null)
  const alerted = useRef(new Set())
  const lastFix = useRef(fix)
  const rough = useRef(start?.accuracy ?? 0) // accuracy of the latest fix, when it was too rough to use
  const lastSeen = useRef(0) // when the last fix arrived (phone clock, not GPS clock)
  const told = useRef(new Map()) // zone id -> { count, at, buzzed }: what the rider has been told
  const passed = useRef(new Set()) // alerted zones now behind the rider; turning back alerts again

  // Unlock audio on the tap that opened ride mode, and keep the screen on.
  useEffect(() => {
    voice.current = createVoice()
    // Keep the screen on. The browser drops the lock whenever the page is hidden,
    // so take it again each time the rider comes back to the app.
    let lock = null
    const keepAwake = () => {
      if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').then((l) => (lock = l)).catch(() => {})
    }
    keepAwake()
    document.addEventListener('visibilitychange', keepAwake)
    return () => { document.removeEventListener('visibilitychange', keepAwake); lock?.release(); voice.current.stop() }
  }, [])

  // GPS with speed (falls back to speed from the last two fixes).
  useEffect(() => {
    lastSeen.current = Date.now() // the ride starts the clock
    function onFix(p) {
        const { latitude: lat, longitude: lng, accuracy } = p.coords
        if (accuracy > EXACT_M) { rough.current = accuracy; return } // the watchdog tells the rider if it stays rough
        rough.current = 0
        const prev = lastFix.current
        let speed = p.coords.speed
        if (speed == null && prev) {
          const dt = (p.timestamp - prev.t) / 1000
          speed = dt > 0 ? distanceM(prev.lat, prev.lng, lat, lng) / dt : 0
        }
        // Direction of travel: GPS heading when moving, else bearing from the last fix, else keep the old one
        let heading = prev?.heading ?? null
        if (p.coords.heading != null && !Number.isNaN(p.coords.heading) && (speed ?? 0) > 1) heading = p.coords.heading
        else if (prev && distanceM(prev.lat, prev.lng, lat, lng) >= MIN_MOVE_M) heading = bearingDeg(prev.lat, prev.lng, lat, lng)
        const moved = !prev || heading !== prev.heading || distanceM(prev.lat, prev.lng, lat, lng) >= MIN_MOVE_M
        const next = { lat, lng, speed: speed ?? 0, t: p.timestamp, heading, accuracy }
        if (moved) lastFix.current = next
        else lastFix.current = { ...lastFix.current, t: p.timestamp, speed: next.speed }
        lastSeen.current = Date.now()
        setGpsError('')
        setFix(next)
    }
    // Only a blocked permission is fatal. Timeouts and "unavailable" blips are normal on phones
    // (Android sends no update while you stand still), so the watchdog below decides "lost".
    const onError = (e) => { if (e.code === 1) setGpsError('blocked') }
    if (demo) return demoGo ? startDemoRide(onFix, () => endRef.current()) : undefined
    let id
    let startedAt
    const watch = () => {
      navigator.geolocation.clearWatch(id)
      startedAt = Date.now()
      id = navigator.geolocation.watchPosition(onFix, onError, { enableHighAccuracy: true, maximumAge: 5000 })
    }
    watch()
    // A call or another app can leave the watch silent, so start a new one on return
    const onReturn = () => { if (document.visibilityState === 'visible') watch() }
    document.addEventListener('visibilitychange', onReturn)
    // Watchdog: nudge the phone after 15 s of silence; call it lost only after 45 s
    const stale = setInterval(() => {
      const quiet = Date.now() - lastSeen.current
      if (quiet > GPS_NUDGE_MS) {
        navigator.geolocation.getCurrentPosition(onFix, onError, { enableHighAccuracy: true, maximumAge: 10000, timeout: 10000 })
      }
      if (quiet > GPS_LOST_MS) {
        setGpsError((e) => e || 'lost')
        if (Date.now() - startedAt > GPS_LOST_MS) watch()
      }
      if (rough.current && quiet > ROUGH_MS) setGpsError((e) => (e === 'blocked' ? e : locationProblem(rough.current)))
    }, 5000)
    return () => {
      navigator.geolocation.clearWatch(id)
      clearInterval(stale)
      document.removeEventListener('visibilitychange', onReturn)
    }
  }, [demo, demoGo])

  const near = fix
    ? zones.map((z) => ({ ...z, d: distanceM(fix.lat, fix.lng, z.lat, z.lng) })).filter((z) => z.d <= LEAVE_M)
    : []
  // Alert shows from 300 m and stays until 400 m, so it can't flicker at the edge
  // and clears once the zone is clearly behind the rider
  const showing = near.filter((z) => active.includes(z.id))
  const urgent = showing.length && !ending ? mostUrgent(showing) : null
  // passed, but still within its area: say so instead of "no reports nearby"
  const inside = near.filter((z) => z.d <= INSIDE_M)
  const insideType = inside.length ? mostUrgent(inside).type : null
  // standing still at the start there is no direction yet, so every zone counts
  const ahead = fix ? zones.filter((z) => fix.heading == null || isAhead(fix, z)) : []
  const nearestZone = ahead
    .map((z) => ({ ...z, d: distanceM(fix.lat, fix.lng, z.lat, z.lng) }))
    .sort((a, b) => a.d - b.d)[0]
  const nearest = nearestZone?.d ?? null
  const headsUp = nearestZone && nearestZone.d <= HEADS_UP_M ? nearestZone.type : null
  const close = urgent && urgent.d <= CLOSE_M
  // Manja further ahead than the zone on screen, so the rider can plan ("Then manja in 700 m")
  const shownId = urgent?.id ?? nearestZone?.id
  const nextManja = ahead
    .filter((z) => z.type === 'string' && z.id !== shownId)
    .map((z) => ({ ...z, d: distanceM(fix.lat, fix.lng, z.lat, z.lng) }))
    .filter((z) => z.d <= NEXT_M)
    .sort((a, b) => a.d - b.d)[0]
  const thenManja = nextManja && (urgent || nearestZone) ? t.thenManja(formatKm(nextManja.d)) : null

  // Decide which zones alert, and speak for the one on screen, so voice and screen always match
  useEffect(() => {
    if (!fix || ending) return
    const alerting = []
    for (const z of zones) {
      const d = distanceM(fix.lat, fix.lng, z.lat, z.lng)
      if (d > LEAVE_M) {
        if (!alerted.current.delete(z.id)) continue
        passed.current.delete(z.id)
        told.current.delete(z.id)
        setAskQueue((q) => (q.some((x) => x.id === z.id) ? q : [...q, z])) // ask "still there?" after the ride
        continue
      }
      if (d <= ALERT_M) alerted.current.add(z.id)
      if (!alerted.current.has(z.id)) continue
      if (passed.current.has(z.id)) {
        // turned back towards it: alert again
        if (d <= ALERT_M && fix.speed > 1 && isAhead(fix, z)) passed.current.delete(z.id)
      } else if (fix.heading != null && d > PASSED_M && !isAhead(fix, z, BEHIND_DEG)) {
        passed.current.add(z.id)
        told.current.delete(z.id)
      }
      if (!passed.current.has(z.id)) alerting.push({ ...z, d })
    }
    setActive(alerting.map((z) => z.id))

    const shown = alerting.length ? mostUrgent(alerting) : null
    if (!shown) return
    const { count = 0, at = 0, buzzed = false } = told.current.get(shown.id) ?? {}
    const isClose = shown.d <= CLOSE_M
    if (count && isClose && !buzzed) navigator.vibrate?.(BUZZ_CLOSE)
    const busy = voice.current.speaking()
    const first = count === 0 && (!busy || (busy === 'kite' && shown.type === 'string')) // only manja interrupts
    const second = count === 1 && isClose && !busy && Date.now() - at >= REPEAT_MS
    if (first) navigator.vibrate?.(BUZZ[shown.type])
    if (first || second) voice.current.say(shown.type, VOICE_FOR[lang])
    told.current.set(shown.id, {
      count: first || second ? count + 1 : count,
      at: first || second ? Date.now() : at,
      buzzed: buzzed || (count > 0 && isClose),
    })
  }, [fix, zones, lang, ending])

  // Riders often take their usual way instead of the suggested one: ask for a new route from here
  const offSince = useRef(null)
  const asked = useRef(null) // { lat, lng, at } of the last new route asked for
  useEffect(() => {
    if (demo || ending || !fix || fix.heading == null || !(routeLine?.length > 1)) return
    const [endLng, endLat] = routeLine[routeLine.length - 1]
    const off = placeOnLine(fix.lng, fix.lat, routeLine).off
    if (off <= OFF_ROUTE_M + (fix.accuracy ?? 0) || distanceM(fix.lat, fix.lng, endLat, endLng) <= ARRIVED_M) {
      offSince.current = null
      return
    }
    const now = Date.now()
    offSince.current ??= now
    if (now - offSince.current < OFF_ROUTE_MS) return
    const last = asked.current
    if (last && (now - last.at < REROUTE_GAP_MS || distanceM(fix.lat, fix.lng, last.lat, last.lng) < OFF_ROUTE_M)) return
    asked.current = { lat: fix.lat, lng: fix.lng, at: now }
    onReroute([fix.lng, fix.lat], fix.heading)
  }, [demo, ending, fix, routeLine, onReroute])

  // Ride over: also ask about zones still on screen when the rider ended it
  function endRide() {
    voice.current.stop()
    navigator.vibrate?.(80)
    const current = zones.filter((z) => alerted.current.has(z.id))
    setAskQueue((q) => [...q, ...current.filter((z) => !q.some((x) => x.id === z.id))])
    setEnding(true)
  }

  function answer(zone, vote) {
    if (!demo) sendVote(zone.id, vote).catch(() => {})
    setAskQueue((q) => q.filter((z) => z.id !== zone.id))
  }

  function startHold() {
    setHolding(true)
    holdTimer.current = setTimeout(endRide, HOLD_MS)
  }
  function cancelHold() {
    setHolding(false)
    clearTimeout(holdTimer.current)
  }

  // Questions only once the ride is over: never ask for taps while moving
  const asking = ending ? askQueue[0] ?? null : null
  useEffect(() => { endRef.current = endRide })
  useEffect(() => {
    if (ending && !asking) onExit()
  }, [ending, asking, onExit])

  return (
    <div className="ride">
      <div className="ride-top">
        <span>{ending ? t.rideEnded : demo ? t.demoRideTitle : t.rideMode}</span>
        <div className="lang" role="group" aria-label="Language">
          {LANGS.map((l) => (
            <button key={l.id} className={lang === l.id ? 'on' : ''} onClick={() => onLang(l.id)}>{l.label}</button>
          ))}
        </div>
      </div>

      <div className="ride-body">
      <RideMap t={t} zones={zones} fix={fix} start={demo ? null : start} routeLine={demo ? DEMO_ROUTE : routeLine} alerting={!!urgent} onReady={() => setMapReady(true)} />
      {urgent && !gpsError ? (
        <div className={`ride-alert ${urgent.type}${close ? ' close' : ''}`} role="alert">
          {urgent.type === 'string' ? <><Icon name="string" className="big-icon" /><strong>{t.alertManja}</strong></> : <><Icon name="kite" className="big-icon" /><strong>{t.alertKite}</strong></>}
          <span className="dist">{Math.max(10, Math.round(urgent.d / 10) * 10)} m</span>
          {/* fills up as you get closer: full = you are at the zone */}
          <span className="dist-bar" aria-hidden><span style={{ width: `${Math.max(0, Math.min(100, (1 - urgent.d / ALERT_M) * 100))}%` }} /></span>
          <span className="say">{urgent.type === 'string' ? t.sayManja : t.sayKite}</span>
          {thenManja && <span className="then">{thenManja}</span>}
        </div>
      ) : (
        gpsError ? (
          <div className="ride-alert gps-lost" role="alert">
            <strong>{{ blocked: t.locationOff, approx: t.approxTitle, weak: t.weakTitle }[gpsError] ?? t.gpsLost}</strong>
            <span className="say">
              {{ blocked: t.locationOffSay, approx: t.approxFix }[gpsError] ?? t.gpsLostSay}
            </span>
          </div>
        ) : !ending && (
          <div className="calm">
            {headsUp ? (
              <p className={`calm-main heads-up ${headsUp}`}>
                <Icon name={headsUp} /> {headsUp === 'string' ? t.manjaAhead(formatKm(nearest)) : t.kitesAhead(formatKm(nearest))}
              </p>
            ) : insideType ? (
              <p className={`calm-main heads-up ${insideType}`}>
                <Icon name={insideType} /> {insideType === 'string' ? t.insideManja : t.insideKites}
              </p>
            ) : (
              <p className="calm-main"><span className="live-dot" aria-label={t.listening} /> {fix ? t.noNearby : t.gpsSearching.slice(2)}</p>
            )}
            {nearest && !headsUp && <p className="calm-sub">{t.nearestAhead(formatKm(nearest))}</p>}
            {thenManja && <p className="calm-sub then-manja">{thenManja}</p>}
            <p className="calm-meta">
              {fix && <span className="gps ok">{t.gpsOk}{fix.accuracy ? ` · ±${Math.round(fix.accuracy)} m` : ''}</span>}
              {zones.some((z) => z.demo) && <span className="demo-badge">{t.demoData}</span>}
            </p>
          </div>
        )
      )}
      </div>

      {asking ? (
        <div className="ask">
          <p>
            {asking.type === 'string' ? t.askManja : t.askKite}
            {fix && <small>{t.fromHere(formatKm(distanceM(fix.lat, fix.lng, asking.lat, asking.lng)))}</small>}
          </p>
          <div className="ask-buttons">
            <button onClick={() => answer(asking, 'active')}>{t.yes}</button>
            <button className="cleared" onClick={() => answer(asking, 'cleared')}>{t.cleared}</button>
          </div>
          <button className="skip" onClick={() => setAskQueue((q) => q.slice(1))}>{t.skip}</button>
        </div>
      ) : (
        <p className="ride-note">{t.eyesOnRoad}</p>
      )}

      <Emergency t={t} spot={gpsError ? null : fix} />

      {!ending && <button
        className={`end-ride${holding ? ' holding' : ''}`}
        onPointerDown={startHold}
        onPointerUp={cancelHold}
        onPointerLeave={cancelHold}
        onContextMenu={(e) => e.preventDefault()}
      >
        <span className="hold-fill" />
        <span className="end-label">{t.holdToEnd}</span>
      </button>}
    </div>
  )
}
