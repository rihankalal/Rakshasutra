// Zone helpers: geometry and the colour rule (purple = kites, red = string on road).

export const NEAR_M = 2000 // "zones near you" counts this far

export function distanceM(lat1, lng1, lat2, lng2) {
  const r = 6371000
  const rad = (d) => (d * Math.PI) / 180
  const dp = rad(lat2 - lat1)
  const dl = rad(lng2 - lng1)
  const a = Math.sin(dp / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dl / 2) ** 2
  return 2 * r * Math.asin(Math.sqrt(a))
}

export function zonesToGeoJSON(zones) {
  return {
    type: 'FeatureCollection',
    features: zones.map((z) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [z.lng, z.lat] },
      properties: { id: z.id, type: z.type, count: z.count },
    })),
  }
}

// MapLibre expressions for the colour rule
export const fillColor = [
  'case',
  ['==', ['get', 'type'], 'string'], '#dc2626',
  ['step', ['get', 'count'], '#c4b5fd', 2, '#a855f7', 4, '#6b21a8'],
]

export function zoneLabel(zone) {
  return zone.type === 'string' ? '⚠' : `🪁 ${zone.count}`
}

// A zone is ~200 m wide. In Pune one pixel is ~148450 / 2^zoom metres, so a 100 m radius
// is 44 px at zoom 16. Below that, keep a minimum size so zones stay visible zoomed out.
export const zoneRadiusPx = ['interpolate', ['exponential', 2], ['zoom'], 10, 16, 13, 28, 16, 44, 20, 704]
