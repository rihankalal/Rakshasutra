import { useEffect, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { fetchZones } from './api.js'
import { NEAR_M, distanceM, fillColor, zoneLabel, zoneRadiusPx, zonesToGeoJSON } from './zones.js'

const PUNE = [73.8567, 18.5204]
const REFRESH_MS = 30000
const STYLE_URL =
  'https://maps.geo.ap-south-1.amazonaws.com/v2/styles/Monochrome/descriptor' +
  `?key=${import.meta.env.VITE_LOCATION_API_KEY}&color-scheme=Light`

function minutesAgo(ts) {
  const m = Math.round((Date.now() / 1000 - ts) / 60)
  return m < 1 ? 'just now' : `${m} min ago`
}

export default function App() {
  const mapEl = useRef(null)
  const map = useRef(null)
  const labels = useRef([])
  const me = useRef(null)
  const [zones, setZones] = useState([])
  const [offline, setOffline] = useState(false)
  const [position, setPosition] = useState(null)
  const [gpsError, setGpsError] = useState('')
  const [mapReady, setMapReady] = useState(false)

  // Map setup
  useEffect(() => {
    const m = new maplibregl.Map({ container: mapEl.current, style: STYLE_URL, center: PUNE, zoom: 12.5 })
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    m.on('load', () => {
      m.addSource('zones', { type: 'geojson', data: zonesToGeoJSON([]) })
      m.addLayer({
        id: 'zones', type: 'circle', source: 'zones',
        paint: {
          'circle-radius': zoneRadiusPx,
          'circle-color': fillColor,
          'circle-opacity': 0.4,
          'circle-stroke-color': fillColor,
          'circle-stroke-width': ['case', ['==', ['get', 'type'], 'string'], 3, 1.5],
        },
      })
      setMapReady(true)
    })
    map.current = m
    return () => m.remove()
  }, [])

  // Load zones now and every 30 s; keep the last list if the network drops
  useEffect(() => {
    let alive = true
    const load = () =>
      fetchZones()
        .then((z) => alive && (setZones(z), setOffline(false)))
        .catch(() => alive && setOffline(true))
    load()
    const timer = setInterval(load, REFRESH_MS)
    return () => { alive = false; clearInterval(timer) }
  }, [])

  // Draw zones: circles in the GeoJSON layer, icon + count as HTML labels
  useEffect(() => {
    if (!mapReady) return
    map.current.getSource('zones').setData(zonesToGeoJSON(zones))
    labels.current.forEach((l) => l.remove())
    labels.current = zones.map((z) => {
      const el = document.createElement('div')
      el.className = `zone-label ${z.type}${z.type === 'kite' && z.count >= 4 ? ' hot' : ''}`
      el.textContent = zoneLabel(z)
      const what = z.type === 'string' ? 'String on road' : 'Kites flying'
      const popup = new maplibregl.Popup({ offset: 14, closeButton: false }).setHTML(
        `<strong>${what}</strong><br>${z.count} report${z.count > 1 ? 's' : ''} · last ${minutesAgo(z.updated_at)}` +
          (z.demo ? '<br><em>Demo data</em>' : ''),
      )
      return new maplibregl.Marker({ element: el }).setLngLat([z.lng, z.lat]).setPopup(popup).addTo(map.current)
    })
  }, [zones, mapReady])

  // Rider's position (blue dot)
  const [gpsTry, setGpsTry] = useState(0)
  useEffect(() => {
    const id = navigator.geolocation.watchPosition(
      (p) => { setGpsError(''); setPosition([p.coords.longitude, p.coords.latitude]) },
      (e) => setGpsError(e.code === e.PERMISSION_DENIED
        ? 'Location is blocked. Allow it in your browser settings, then retry.'
        : 'Could not get your location.'),
      { enableHighAccuracy: true, maximumAge: 5000 },
    )
    return () => navigator.geolocation.clearWatch(id)
  }, [gpsTry])

  useEffect(() => {
    if (!position || !mapReady) return
    if (!me.current) {
      const el = document.createElement('div')
      el.className = 'me'
      me.current = new maplibregl.Marker({ element: el }).setLngLat(position).addTo(map.current)
      map.current.flyTo({ center: position, zoom: 14 })
    } else {
      me.current.setLngLat(position)
    }
  }, [position, mapReady])

  const near = position
    ? zones.filter((z) => distanceM(position[1], position[0], z.lat, z.lng) <= NEAR_M).length
    : null
  const hasDemo = zones.some((z) => z.demo)

  let status
  if (gpsError) status = gpsError
  else if (near === null) status = `${zones.length} active zone${zones.length === 1 ? '' : 's'} in Pune`
  else if (near === 0) status = 'No kite zones near you. Ride safe.'
  else status = `${near} zone${near === 1 ? '' : 's'} near you`

  return (
    <div className="app">
      <div ref={mapEl} className="map" />
      <header className="topbar">
        <div className="brand">
          <span className="logo" aria-hidden>🪁</span>
          <div>
            <h1>Dor Alert</h1>
            <p>See the dor before it sees you</p>
          </div>
        </div>
        {hasDemo && <span className="pill">Demo data</span>}
      </header>
      {offline && <div className="notice">No internet, showing last known zones</div>}
      <footer className="sheet">
        <div className="status">
          <span>{status}</span>
          {gpsError && <button className="retry" onClick={() => setGpsTry((n) => n + 1)}>Retry</button>}
        </div>
        <div className="legend">
          <span><i className="dot kite" /> Kites flying</span>
          <span><i className="dot string" /> String on road</span>
        </div>
      </footer>
    </div>
  )
}
