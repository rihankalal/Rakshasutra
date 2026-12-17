import { useEffect, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { fetchZones } from './api.js'
import { ICONS, Icon } from './icons.jsx'
import QuickReport from './QuickReport.jsx'
import RideMode from './RideMode.jsx'
import RouteSearch from './RouteSearch.jsx'
import { getRoute, zonesOnRoute } from './route.js'
import { LANGS, STRINGS, saveLang, savedLang, timeAgo } from './strings.js'
import { NEAR_M, distanceM, fillColor, fillOpacity, freshness, zoneRadiusPx, zonesToGeoJSON } from './zones.js'

const PUNE = [73.8567, 18.5204]
const REFRESH_MS = 30000
const STYLE_URL =
  'https://maps.geo.ap-south-1.amazonaws.com/v2/styles/Monochrome/descriptor' +
  `?key=${import.meta.env.VITE_LOCATION_API_KEY}&color-scheme=Light`
// ?at=18.4905,73.844 pins "you" to a spot in Pune, for demos and judges outside the city
const DEMO_AT = new URLSearchParams(location.search).get('at')?.split(',').map(Number).reverse()
const DEMO_POS = DEMO_AT?.length === 2 && DEMO_AT.every(Number.isFinite) ? DEMO_AT : null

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

/** The hazard to put first: any string zone within 500 m, otherwise the nearest zone. */
function topHazard(zones, position) {
  const withD = zones
    .map((z) => ({ ...z, d: distanceM(position[1], position[0], z.lat, z.lng) }))
    .filter((z) => z.d <= NEAR_M)
    .sort((a, b) => a.d - b.d)
  return withD.find((z) => z.type === 'string' && z.d <= 500) || withD[0] || null
}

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
  title.textContent = t[z.type]
  const meta = document.createElement('span')
  meta.textContent = t.lastReport(timeAgo(t, z.updated_at), z.count)
  body.append(title, meta)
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
  const [gpsError, setGpsError] = useState('')
  const [mapReady, setMapReady] = useState(false)
  const [riding, setRiding] = useState(null) // null, 'live' or 'demo'
  const [toast, setToast] = useState('')
  const [lang, setLang] = useState(savedLang)
  const [route, setRoute] = useState(null) // { place, line, metres, seconds }
  const destPin = useRef(null)
  const t = STRINGS[lang]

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

  // Ask for the location right away instead of waiting for the map to load,
  // so the status line and reports work sooner on a slow network
  useEffect(() => {
    if (DEMO_POS) return
    navigator.geolocation?.getCurrentPosition(
      (p) => setPosition((old) => old ?? [p.coords.longitude, p.coords.latitude]),
      () => {}, // errors are shown by the map's locate control
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
    )
  }, [])

  async function planRoute(place) {
    const from = DEMO_POS ?? position
    if (!from) return showToast(t.needLocation)
    try {
      setRoute({ place, ...(await getRoute(from, [place.lng, place.lat])) })
    } catch (err) {
      showToast(t[err.message] || t.routeFailed)
    }
  }

  // Map setup
  useEffect(() => {
    const m = new maplibregl.Map({ container: mapEl.current, style: STYLE_URL, center: PUNE, zoom: 12.5 })
    // Blue dot + accuracy halo + "find me" button
    geo.current = new maplibregl.GeolocateControl({
      positionOptions: { enableHighAccuracy: true, timeout: 15000 },
      trackUserLocation: true,
      fitBoundsOptions: { maxZoom: 14 },
    })
    m.addControl(geo.current, 'top-right')
    geo.current.on('geolocate', (p) => { setGpsError(''); setPosition([p.coords.longitude, p.coords.latitude]) })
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
      m.addSource('route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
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
      } else {
        geo.current.trigger()
      }
    })
    map.current = m
    return () => m.remove()
  }, [])

  // Load zones now and every 30 s; keep the last list if the network drops
  useEffect(() => {
    let alive = true
    const load = () =>
      fetchZones()
        .then((z) => {
          if (!alive) return
          setZones(z)
          setOffline(false)
          localStorage.setItem('dor-zones', JSON.stringify(z))
        })
        .catch(() => alive && setOffline(true))
    load()
    const timer = setInterval(load, REFRESH_MS)
    return () => { alive = false; clearInterval(timer) }
  }, [])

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
      destPin.current = new maplibregl.Marker({ color: '#2563eb' }).setLngLat(line[line.length - 1]).addTo(map.current)
      const bounds = line.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(line[0], line[0]))
      map.current.fitBounds(bounds, { padding: { top: 120, bottom: 380, left: 40, right: 40 }, maxZoom: 16 })
    }
  }, [route, mapReady])

  const hasDemo = zones.some((z) => z.demo)
  const onRoute = route ? zonesOnRoute(zones, route.line) : []
  const routeManja = onRoute.filter((z) => z.type === 'string').length
  const hazard = position ? topHazard(zones, position) : null

  let status
  if (gpsError) {
    status = <span className="status-text">{t[gpsError]}</span>
  } else if (!position) {
    status = <span className="status-text">{t.findingYou(zones.length)}</span>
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
    <div className="app">
      <div ref={mapEl} className="map" />
      <header className="topbar">
        <span className="brand"><Icon name="kite" /> Dor Alert</span>
        <span className="top-right">
          {hasDemo && <span className="pill">{t.demo}</span>}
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
      <footer className="sheet">
        <div className="status">
          {status}
          {gpsError && <button className="retry" onClick={() => geo.current.trigger()}>{t.retry}</button>}
        </div>
        {route && (
          <div className={`route-card${routeManja ? ' string' : onRoute.length ? ' kite' : ''}`}>
            <div>
              <p className="route-to">{t.routeTo(route.place.title, Math.max(1, Math.round(route.seconds / 60)), (route.metres / 1000).toFixed(1))}</p>
              <p className="route-zones">
                {onRoute.length
                  ? t.onRoute(routeManja, onRoute.length - routeManja)
                  : <><Icon name="check" /> {t.routeClear}</>}
              </p>
            </div>
            <button className="route-clear" aria-label={t.clearRoute} onClick={() => setRoute(null)}>✕</button>
          </div>
        )}
        <button className="ride-btn" onClick={() => setRiding('live')}>
          <Icon name="ride" /> {t.startRide}
        </button>
        <QuickReport t={t} position={position} onSent={onReportSent} onMessage={showToast} />
        <div className="legend">
          <span className="kite"><Icon name="kite" /> {t.kite}</span>
          <span className="string"><Icon name="string" /> {t.string}</span>
          <span>{t.faded}</span>
        </div>
        <button className="demo-ride" onClick={() => setRiding('demo')}>
          {t.demoRide}
        </button>
      </footer>
      {riding && <RideMode zones={zones} lang={lang} onLang={chooseLang} demo={riding === 'demo'} onExit={() => setRiding(null)} />}
    </div>
  )
}
