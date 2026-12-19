import { useEffect, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { fetchZones } from './api.js'
import { ICONS, Icon } from './icons.jsx'
import QuickReport from './QuickReport.jsx'
import RideMode from './RideMode.jsx'
import RouteSearch from './RouteSearch.jsx'
import FirstRun from './FirstRun.jsx'
import Emergency from './Emergency.jsx'
import { EXACT_M, locationProblem } from './location.js'
import { compactAttribution, styleUrl } from './mapStyle.js'
import { getRoute, zonesOnRoute } from './route.js'
import { LANGS, STRINGS, saveLang, savedLang, timeAgo } from './strings.js'
import { NEAR_M, distanceM, fillColor, fillOpacity, freshness, zoneRadiusPx, zonesToGeoJSON } from './zones.js'

const PUNE = [73.8567, 18.5204]
const REFRESH_MS = 30000
const RIDING_REFRESH_MS = 10000 // on a ride, a new report should arrive before the rider does
// ?at=18.4905,73.844 pins "you" to a spot in Pune, for demos and judges outside the city
const DEMO_AT = new URLSearchParams(location.search).get('at')?.split(',').map(Number).reverse()
const DEMO_POS = DEMO_AT?.length === 2 && DEMO_AT.every(Number.isFinite) ? DEMO_AT : null
// The demo-ride button is for judges and the video: shown on ?at= or ?demo links only
const SHOW_DEMO_RIDE = DEMO_POS !== null || new URLSearchParams(location.search).has('demo')
const FIX_FRESH_MS = 20000 // a fix this recent still says where the rider is
const ZONE_AREA_M = 150 // same as the merge radius in the API

/** Last zones seen online, minus any that have expired since. */
function cachedZones() {
  try {
    const now = Date.now() / 1000
    return JSON.parse(localStorage.getItem('dor-zones') || '[]').filter((z) => z.expires_at > now)
  } catch {
    return []
  }
}

function formatDistance(m) {
  return m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1)} km`
}

/** The hazard to put first: manja outranks kites, so the nearest manja within 2 km, else the nearest kites. */
function topHazard(zones, position) {
  const withD = zones
    .map((z) => ({ ...z, d: distanceM(position[1], position[0], z.lat, z.lng) }))
    .filter((z) => z.d <= NEAR_M)
    .sort((a, b) => a.d - b.d)
  return withD.find((z) => z.type === 'string') || withD[0] || null
}

/** A circle of radius m around a zone, as a GeoJSON polygon, to show its area on tap. */
function circle(z, m) {
  const ring = Array.from({ length: 49 }, (_, i) => {
    const a = (i / 48) * 2 * Math.PI
    return [z.lng + (m * Math.cos(a)) / (111320 * Math.cos((z.lat * Math.PI) / 180)), z.lat + (m * Math.sin(a)) / 110540]
  })
  return { type: 'Feature', properties: { type: z.type, count: z.count }, geometry: { type: 'Polygon', coordinates: [ring] } }
}

const EMPTY = { type: 'FeatureCollection', features: [] }

function popupContent(z, t) {
  const body = document.createElement('div')
  body.className = 'popup'
  if (z.photo_url) {
    const img = document.createElement('img')
    img.className = 'zone-photo'
    img.alt = 'Photo from a rider'
    img.src = z.photo_url
    body.append(img)
  }
  const title = document.createElement('strong')
  title.textContent = `${t[z.type]} · ${t.reports(z.count)}${z.count < 2 ? ` · ${t.unconfirmed}` : ''}`
  const meta = document.createElement('span')
  meta.textContent = t.lastReport(timeAgo(t, z.updated_at))
  const area = document.createElement('span')
  area.className = 'popup-area'
  area.textContent = t.area
  body.append(title, meta, area)
  if (z.demo) {
    const demo = document.createElement('em')
    demo.textContent = t.demoData
    body.append(demo)
  }
  return body
}

export default function App() {
  const mapEl = useRef(null)
  const map = useRef(null)
  const labels = useRef([])
  const geo = useRef(null)
  const [zones, setZones] = useState(cachedZones)
  const [offline, setOffline] = useState(false)
  const [position, setPosition] = useState(DEMO_POS)
  const [accuracy, setAccuracy] = useState(0) // metres, of the fix in `position`
  const lastExact = useRef(null) // { lng, lat, accuracy, at } of the last fix good enough to report from
  const [gpsError, setGpsError] = useState('')
  const [mapReady, setMapReady] = useState(false)
  const [riding, setRiding] = useState(null) // null, 'live' or 'demo'
  const [toast, setToast] = useState('')
  const [lang, setLang] = useState(savedLang)
  // 'ask' = first-run screen, 'ok' = location allowed, 'later' = rider chose Not now (asked again next visit)
  const [locChoice, setLocChoice] = useState(() => (DEMO_POS !== null || localStorage.getItem('dor-intro-ok') === '1' ? 'ok' : 'ask'))
  const introDone = locChoice === 'ok'

  function allowLocation() {
    localStorage.setItem('dor-intro-ok', '1')
    setLocChoice('ok')
  }
  const [route, setRoute] = useState(null) // { place, line, metres, seconds }
  const destPin = useRef(null)
  const sheetEl = useRef(null)
  const swipe = useRef(null) // pointer-down y, to tell a swipe on the handle from a tap
  const [sheetOpen, setSheetOpen] = useState(false)
  const [sheetH, setSheetH] = useState(0)
  const t = STRINGS[lang]

  // screen readers need to know which language to pronounce
  useEffect(() => { document.documentElement.lang = lang }, [lang])

  function chooseLang(l) {
    setLang(l)
    saveLang(l)
  }
  const toastTimer = useRef(null)

  function showToast(text) {
    setToast(text)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(''), 4000)
  }

  function onReportSent(zone, merged) {
    setZones((list) => [...list.filter((z) => z.id !== zone.id), zone])
    showToast(merged ? t.merged(zone.count) : t.zoneAdded)
  }

  function onFix(p) {
    const { longitude: lng, latitude: lat, accuracy: acc } = p.coords
    const now = Date.now()
    if (acc <= EXACT_M) lastExact.current = { lng, lat, accuracy: acc, at: now }
    // a rough fix must not replace an exact one from a moment ago
    else if (lastExact.current && now - lastExact.current.at < FIX_FRESH_MS) return
    setPosition([lng, lat])
    setAccuracy(acc)
  }

  /** Where the rider is right now, for a report. Rejects with 'notExact' rather than guess. */
  function exactSpot() {
    if (DEMO_POS) return Promise.resolve({ lng: DEMO_POS[0], lat: DEMO_POS[1] })
    return new Promise((resolve, reject) => {
      const fallback = () => {
        const last = lastExact.current
        if (last && Date.now() - last.at < FIX_FRESH_MS) resolve({ lng: last.lng, lat: last.lat })
        else reject(new Error('notExact'))
      }
      navigator.geolocation.getCurrentPosition((p) => {
        onFix(p)
        if (p.coords.accuracy <= EXACT_M) resolve({ lng: p.coords.longitude, lat: p.coords.latitude })
        else fallback()
      }, fallback, { enableHighAccuracy: true, timeout: 4000, maximumAge: 3000 })
    })
  }
  const onFixRef = useRef(onFix)

  // Ask for the location once the rider has read the first screen (not before, so the
  // browser's prompt comes with a reason), and without waiting for the map to load
  useEffect(() => {
    if (DEMO_POS || !introDone) return
    navigator.geolocation?.getCurrentPosition(
      (p) => onFixRef.current(p),
      () => {}, // errors are shown by the map's locate control
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
    )
  }, [introDone])

  // Blue dot and accuracy halo, once the map is ready and the rider has said yes
  useEffect(() => {
    if (mapReady && introDone && !DEMO_POS) geo.current.trigger()
  }, [mapReady, introDone])

  async function planRoute(place) {
    const from = DEMO_POS ?? position
    if (!from) return showToast(t.needLocation)
    try {
      setRoute({ place, ...(await getRoute(from, [place.lng, place.lat])) })
    } catch (err) {
      showToast(t[err.message] || t.routeFailed)
    }
  }

  // The rider went their own way: draw a new route from where they are. On a bad network the old
  // line stays and ride mode asks again further on, so nothing is shown to a moving rider.
  async function reroute(from, heading) {
    const { place } = route
    try {
      const next = await getRoute(from, [place.lng, place.lat], heading)
      setRoute((r) => (r?.place === place ? { place, ...next } : r))
    } catch (err) {
      console.warn('No new route:', err.message)
    }
  }

  // Map setup
  useEffect(() => {
    const m = new maplibregl.Map({ container: mapEl.current, style: styleUrl('Light'), center: PUNE, zoom: 12.5, attributionControl: false })
    m.addControl(compactAttribution(), 'bottom-left')
    // Blue dot + accuracy halo + "find me" button
    geo.current = new maplibregl.GeolocateControl({
      positionOptions: { enableHighAccuracy: true, timeout: 15000 },
      trackUserLocation: true,
      fitBoundsOptions: { maxZoom: 14 },
    })
    m.addControl(geo.current, 'top-right')
    geo.current.on('geolocate', (p) => { setGpsError(''); onFixRef.current(p) })
    geo.current.on('error', (e) => setGpsError(e.code === 1 ? 'gpsBlocked' : 'gpsFailed'))
    m.on('load', () => {
      m.addSource('zones', { type: 'geojson', data: zonesToGeoJSON([]) })
      m.addLayer({
        id: 'zones', type: 'circle', source: 'zones',
        paint: {
          'circle-radius': zoneRadiusPx,
          'circle-color': fillColor,
          'circle-opacity': fillOpacity,
          'circle-stroke-color': fillColor,
          'circle-stroke-opacity': ['+', 0.3, ['*', 0.7, ['get', 'fresh']]],
          'circle-stroke-width': ['case', ['==', ['get', 'type'], 'string'], 2.5, 1.5],
        },
      })
      m.addSource('area', { type: 'geojson', data: EMPTY })
      m.addLayer({ id: 'area', type: 'fill', source: 'area', paint: { 'fill-color': fillColor, 'fill-opacity': 0.04 } }, 'zones')
      m.addLayer({
        id: 'area-line', type: 'line', source: 'area',
        paint: { 'line-color': fillColor, 'line-width': 2.5, 'line-dasharray': [2, 1.5] },
      }, 'zones')
      m.addSource('route', { type: 'geojson', data: EMPTY })
      m.addLayer({
        id: 'route-casing', type: 'line', source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': 9 },
      }, 'zones')
      m.addLayer({
        id: 'route', type: 'line', source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#2563eb', 'line-width': 5 },
      }, 'zones')
      setMapReady(true)
      if (DEMO_POS) {
        m.jumpTo({ center: DEMO_POS, zoom: 14.5 })
        new maplibregl.Marker({ element: Object.assign(document.createElement('div'), { className: 'demo-me' }) })
          .setLngLat(DEMO_POS).addTo(m)
      }
    })
    map.current = m
    return () => m.remove()
  }, [])

  // Load zones now and every 30 s (10 s on a ride); keep the last list if the network drops
  useEffect(() => {
    let alive = true
    const load = () =>
      !document.hidden && fetchZones() // a screen nobody sees asks for nothing
        .then((z) => {
          if (!alive) return
          setZones(z)
          setOffline(false)
          localStorage.setItem('dor-zones', JSON.stringify(z))
        })
        .catch(() => alive && setOffline(true))
    load()
    const timer = setInterval(load, riding === 'live' ? RIDING_REFRESH_MS : REFRESH_MS)
    document.addEventListener('visibilitychange', load) // back on screen: ask at once
    return () => { alive = false; clearInterval(timer); document.removeEventListener('visibilitychange', load) }
  }, [riding])

  // Draw zones: circles in the GeoJSON layer, icon (+ count for kites) as HTML labels
  useEffect(() => {
    if (!mapReady) return
    map.current.getSource('zones').setData(zonesToGeoJSON(zones))
    labels.current.forEach((l) => l.remove())
    labels.current = zones.map((z) => {
      const el = document.createElement('div')
      el.className = `zone-label ${z.type}${z.type === 'string' || z.count >= 4 ? ' hot' : ''}`
      el.style.opacity = String(0.55 + 0.45 * freshness(z))
      el.innerHTML = ICONS[z.type] + (z.type === 'kite' ? `<span>${Number(z.count)}</span>` : '')
      const popup = new maplibregl.Popup({ offset: 14, closeButton: false }).setDOMContent(popupContent(z, t))
      popup.on('open', () => {
        map.current.getSource('area')?.setData({ type: 'FeatureCollection', features: [circle(z, ZONE_AREA_M)] })
        // zoom in enough to see the zone's real size
        if (map.current.getZoom() < 15.5) map.current.easeTo({ center: [z.lng, z.lat], zoom: 15.5 })
      })
      popup.on('close', () => map.current.getSource('area')?.setData(EMPTY))
      return new maplibregl.Marker({ element: el }).setLngLat([z.lng, z.lat]).setPopup(popup).addTo(map.current)
    })
  }, [zones, mapReady, t])

  // Draw the route and fit it on screen
  useEffect(() => {
    if (!mapReady) return
    const line = route?.line ?? []
    map.current.getSource('route').setData({
      type: 'FeatureCollection',
      features: line.length > 1 ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line } }] : [],
    })
    destPin.current?.remove()
    destPin.current = null
    if (line.length > 1) {
      destPin.current = new maplibregl.Marker({ color: '#2563eb', className: 'dest-pin' }).setLngLat(line[line.length - 1]).addTo(map.current)
      const bounds = line.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(line[0], line[0]))
      // Room for the pin above the sheet and the ambulance pill. A short screen has no such room, and the
      // map will not move at all if the padding is taller than it, so there the route keeps left of the pill.
      const wanted = (sheetEl.current?.offsetHeight ?? 300) + 100
      const bottom = Math.min(wanted, map.current.getContainer().clientHeight - 200)
      map.current.fitBounds(bounds, { padding: { top: 140, bottom, left: 40, right: bottom < wanted ? 180 : 40 }, maxZoom: 16 })
    }
  }, [route, mapReady])

  // Hide zone markers that fall behind the sheet, so none looks cut off at its edge
  useEffect(() => {
    if (!mapReady) return
    const m = map.current
    const hideUnderSheet = () => {
      const limit = m.getContainer().clientHeight - (sheetEl.current?.offsetHeight ?? 0) - 24
      labels.current.forEach((marker) => {
        marker.getElement().style.visibility = m.project(marker.getLngLat()).y > limit ? 'hidden' : ''
      })
    }
    hideUnderSheet()
    m.on('move', hideUnderSheet)
    return () => m.off('move', hideUnderSheet)
  }, [mapReady, zones, sheetH, t])

  // Keep map controls (attribution) just above the sheet, whatever its height
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSheetH(e.target.offsetHeight))
    ro.observe(sheetEl.current)
    return () => ro.disconnect()
  }, [])

  const hasDemo = zones.some((z) => z.demo)
  const onRoute = route ? zonesOnRoute(zones, route.line) : []
  const routeManja = onRoute.some((z) => z.type === 'string')
  const firstManja = onRoute.find((z) => z.type === 'string')
  const firstKite = onRoute.find((z) => z.type === 'kite')
  const routeAhead = [
    firstManja && { at: firstManja.along, text: t.manjaIn(formatDistance(firstManja.along)) },
    firstKite && { at: firstKite.along, text: t.kitesIn(formatDistance(firstKite.along)) },
  ].filter(Boolean).sort((a, b) => a.at - b.at).map((x) => x.text).join(', ')
  const hazard = position ? topHazard(zones, position) : null

  const problem = position && !DEMO_POS ? locationProblem(accuracy) : ''

  let status
  if (locChoice === 'later') {
    status = <span className="status-text">{t.locationLater}</span>
  } else if (gpsError) {
    status = <span className="status-text">{t[gpsError]}</span>
  } else if (!position) {
    status = <span className="status-text">{t.findingYou(zones.length)}</span>
  } else if (problem) {
    status = <span className="status-text">{problem === 'approx' ? t.approx : t.weakGps}</span>
  } else if (!hazard) {
    status = <span className="status-text calm"><Icon name="check" /> {t.noneNear}</span>
  } else {
    status = (
      <span className={`status-text hazard ${hazard.type}`}>
        <Icon name={hazard.type} /> {t.away(t[hazard.type], formatDistance(hazard.d))}
      </span>
    )
  }

  return (
    <div className="app" style={{ '--sheet-h': `${sheetH}px` }}>
      <div ref={mapEl} className="map" />
      <header className="topbar">
        <span className="brand"><Icon name="kite" /> {t.appName}</span>
        <span className="top-right">
          <span className="lang-switch" role="group" aria-label="Language">
            {LANGS.map((l) => (
              <button key={l.id} className={lang === l.id ? 'on' : ''} onClick={() => chooseLang(l.id)}>{l.label}</button>
            ))}
          </span>
        </span>
      </header>
      <RouteSearch t={t} onPick={planRoute} onMessage={showToast} />
      {offline && <div className="notice">{t.offline}</div>}
      {toast && <div className="toast" role="status">{toast}</div>}
      <Emergency compact t={t} spot={position && !problem ? { lng: position[0], lat: position[1] } : null} />
      <footer ref={sheetEl} className={`sheet${sheetOpen ? ' open' : ''}`}>
        <button
          className="handle" aria-label={sheetOpen ? t.lessInfo : t.moreInfo} aria-expanded={sheetOpen}
          onPointerDown={(e) => { swipe.current = e.clientY }}
          onPointerUp={(e) => {
            const dy = e.clientY - (swipe.current ?? e.clientY)
            if (Math.abs(dy) > 20) { setSheetOpen(dy < 0); swipe.current = 'swiped' } else swipe.current = null
          }}
          onClick={() => { if (swipe.current !== 'swiped') setSheetOpen((o) => !o); swipe.current = null }}
        />
        <div className="status">
          {status}
          {locChoice === 'later' && <button className="retry" onClick={allowLocation}>{t.turnOn}</button>}
          {gpsError && locChoice !== 'later' && <button className="retry" onClick={() => geo.current.trigger()}>{t.retry}</button>}
        </div>
        {problem === 'approx' && <p className="approx-fix">{t.approxFix}</p>}
        {route && (
          <div className={`route-card${routeManja ? ' string' : onRoute.length ? ' kite' : ''}`}>
            <div>
              <p className="route-to">{t.routeTo(route.place.title, Math.max(1, Math.round(route.seconds / 60)), (route.metres / 1000).toFixed(1))}</p>
              <p className="route-zones">
                {onRoute.length ? t.onRoute(routeAhead) : <><Icon name="check" /> {t.routeClear}</>}
              </p>
            </div>
            <button className="route-clear" aria-label={t.clearRoute} onClick={() => setRoute(null)}>✕</button>
          </div>
        )}
        <button className="ride-btn" onClick={() => setRiding('live')}>
          <Icon name="ride" /> {t.startRide}
        </button>
        <QuickReport t={t} position={position} locate={exactSpot} onSent={onReportSent} onMessage={showToast} />
        {sheetOpen && (
          <div className="more">
            <div className="legend">
              <span className="kite"><Icon name="kite" /> {t.kite}</span>
              <span className="string"><Icon name="string" /> {t.string}</span>
              <span>{t.faded}</span>
              {hasDemo && <span className="pill">{t.demoData}</span>}
            </div>
            {SHOW_DEMO_RIDE && (
              <button className="demo-ride" onClick={() => setRiding('demo')}>{t.demoRide}</button>
            )}
          </div>
        )}
      </footer>
      {locChoice === 'ask' && (
        <FirstRun t={t} lang={lang} onLang={chooseLang} onDone={allowLocation} onLater={() => setLocChoice('later')} />
      )}
      {riding && <RideMode zones={zones} start={position && { lng: position[0], lat: position[1], accuracy }} routeLine={route?.line} onReroute={reroute} lang={lang} onLang={chooseLang} demo={riding === 'demo'} onExit={() => setRiding(null)} />}
    </div>
  )
}
