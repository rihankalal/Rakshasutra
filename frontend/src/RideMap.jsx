import { useEffect, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import { Icon } from './icons.jsx'
import { compactAttribution, styleUrl } from './mapStyle.js'
import { fillColor, zoneRadiusPx, zonesToGeoJSON } from './zones.js'

const EMPTY = { type: 'FeatureCollection', features: [] }
const FOLLOW_ZOOM = 16
const CARD_PX = 130 // the calm card at the bottom; keeps the rider's arrow above it on small screens
const PUNE = [73.8567, 18.5204]
const BROWSE_MS = 15000 // after the rider moves the map, go back to following them by itself

/**
 * Navigation-style map for ride mode: dark, follows the rider and turns with the direction
 * of travel, with the route and the zones on it. Dragging or zooming pauses following; it comes
 * back after 15 s, on the button, or as soon as an alert shows, so a moving rider never has to tap.
 * @param {{ t: object, start?: { lng: number, lat: number } | null, zones: object[], fix: { lat: number, lng: number, heading: number | null } | null, routeLine?: number[][], alerting?: boolean, onReady?: () => void }} props
 */
export default function RideMap({ t, zones, fix, start, routeLine, alerting = false, onReady }) {
  const el = useRef(null)
  const map = useRef(null)
  const me = useRef(null)
  const [ready, setReady] = useState(false)
  const onReadyRef = useRef(onReady)
  const firstView = useRef(start ? [start.lng, start.lat] : routeLine?.[0] ?? PUNE)
  const [browsing, setBrowsing] = useState(false)

  useEffect(() => {
    const m = new maplibregl.Map({
      container: el.current, style: styleUrl('Dark'), center: firstView.current, zoom: 14,
      attributionControl: false,
    })
    m.addControl(compactAttribution(), 'top-right')
    let resume
    const browse = (e) => {
      if (!e.originalEvent) return // our own camera moves
      setBrowsing(true)
      clearTimeout(resume)
      resume = setTimeout(() => setBrowsing(false), BROWSE_MS)
    }
    for (const type of ['dragstart', 'drag', 'zoomstart', 'zoom']) m.on(type, browse)
    // the style alone is enough to draw the route and zones; don't wait for every tile on a slow network
    m.once('style.load', () => {
      m.addSource('route', { type: 'geojson', data: EMPTY })
      m.addLayer({
        id: 'route', type: 'line', source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#3b82f6', 'line-width': 9, 'line-opacity': 0.9 },
      })
      m.addSource('zones', { type: 'geojson', data: EMPTY })
      m.addLayer({
        id: 'zones', type: 'circle', source: 'zones',
        paint: {
          'circle-radius': zoneRadiusPx, 'circle-color': fillColor, 'circle-opacity': 0.2,
          'circle-stroke-color': fillColor, 'circle-stroke-width': 3,
        },
      })
      setReady(true)
      // the first view has fully drawn, so the demo never starts on a blank map
      m.once('idle', () => onReadyRef.current?.())
    })
    const arrow = Object.assign(document.createElement('div'), { className: 'ride-me' })
    me.current = new maplibregl.Marker({ element: arrow, rotationAlignment: 'map' })
    map.current = m
    return () => { clearTimeout(resume); m.remove() }
  }, [])

  useEffect(() => {
    if (!ready) return
    map.current.getSource('zones').setData(zonesToGeoJSON(zones))
  }, [zones, ready])

  useEffect(() => {
    if (!ready) return
    const line = routeLine?.length > 1 ? routeLine : null
    map.current.getSource('route').setData(
      line ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line } } : EMPTY,
    )
  }, [routeLine, ready])

  // No exact location yet: show the whole route instead of a fixed spot in the city
  const waiting = !fix
  useEffect(() => {
    if (!ready || !waiting || !(routeLine?.length > 1)) return
    const bounds = routeLine.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(routeLine[0], routeLine[0]))
    const h = el.current.clientHeight // padding taller than the map breaks it, so both follow its height
    map.current.fitBounds(bounds, { padding: { top: Math.min(60, h * 0.2), bottom: Math.min(CARD_PX, h * 0.4), left: 40, right: 40 }, maxZoom: 16, duration: 0 })
  }, [ready, waiting, routeLine])

  // Follow the rider: their arrow sits in the lower third, the road ahead fills the screen
  useEffect(() => {
    if (!ready || !fix) return
    const at = [fix.lng, fix.lat]
    me.current.setLngLat(at).setRotation(fix.heading ?? 0).addTo(map.current)
    if (browsing && !alerting) return
    const h = el.current.clientHeight // short on a sideways phone: padding taller than the map breaks it
    map.current.easeTo({
      center: at, zoom: FOLLOW_ZOOM, bearing: fix.heading ?? map.current.getBearing(), pitch: 45,
      padding: { top: h * (alerting ? 0.7 : 0.45), bottom: alerting ? 0 : Math.min(CARD_PX, h * 0.35), left: 0, right: 0 },
      duration: 900,
    })
  }, [fix, ready, alerting, browsing])

  return (
    <>
      <div ref={el} className={`ride-map${ready ? ' ready' : ''}`} />
      {browsing && fix && !alerting && (
        <button className="recentre" onClick={() => setBrowsing(false)}><Icon name="locate" /> {t.recentre}</button>
      )}
      {!ready && <div className="ride-map-loading" aria-hidden>…</div>}
    </>
  )
}
