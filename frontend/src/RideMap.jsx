import { useEffect, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import { compactAttribution, styleUrl } from './mapStyle.js'
import { fillColor, zoneRadiusPx, zonesToGeoJSON } from './zones.js'

const EMPTY = { type: 'FeatureCollection', features: [] }
const FOLLOW_ZOOM = 16

/**
 * Navigation-style map for ride mode: dark, follows the rider and turns with the direction
 * of travel, with the route and the zones on it. Not touchable, so a stray tap does nothing.
 * @param {{ zones: object[], fix: { lat: number, lng: number, heading: number | null } | null, routeLine?: number[][], alerting?: boolean, onReady?: () => void }} props
 */
export default function RideMap({ zones, fix, routeLine, alerting = false, onReady }) {
  const el = useRef(null)
  const map = useRef(null)
  const me = useRef(null)
  const [ready, setReady] = useState(false)
  const onReadyRef = useRef(onReady)

  useEffect(() => {
    const m = new maplibregl.Map({
      container: el.current, style: styleUrl('Dark'), center: [73.8567, 18.5204], zoom: 14,
      interactive: false, attributionControl: false,
    })
    m.addControl(compactAttribution(), 'top-right')
    m.on('load', () => {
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
      // ready once the first view has fully drawn, so the ride never starts on a blank map
      m.once('idle', () => { setReady(true); onReadyRef.current?.() })
    })
    const arrow = Object.assign(document.createElement('div'), { className: 'ride-me' })
    me.current = new maplibregl.Marker({ element: arrow, rotationAlignment: 'map' })
    map.current = m
    return () => m.remove()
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

  // Follow the rider: their arrow sits in the lower third, the road ahead fills the screen
  useEffect(() => {
    if (!ready || !fix) return
    const at = [fix.lng, fix.lat]
    me.current.setLngLat(at).setRotation(fix.heading ?? 0).addTo(map.current)
    map.current.easeTo({
      center: at, zoom: FOLLOW_ZOOM, bearing: fix.heading ?? map.current.getBearing(), pitch: 45,
      padding: { top: el.current.clientHeight * (alerting ? 0.7 : 0.45), bottom: 0, left: 0, right: 0 },
      duration: 900,
    })
  }, [fix, ready, alerting])

  return (
    <>
      <div ref={el} className={`ride-map${ready ? ' ready' : ''}`} />
      {!ready && <div className="ride-map-loading" aria-hidden>…</div>}
    </>
  )
}
