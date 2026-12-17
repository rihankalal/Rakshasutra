// Zone helpers: geometry and the colour rule (amber = kites, red = string on road).

export const NEAR_M = 2000 // "zones near you" counts this far

export function distanceM(lat1, lng1, lat2, lng2) {
  const r = 6371000
  const rad = (d) => (d * Math.PI) / 180
  const dp = rad(lat2 - lat1)
  const dl = rad(lng2 - lng1)
  const a = Math.sin(dp / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dl / 2) ** 2
  return 2 * r * Math.asin(Math.sqrt(a))
}

const ZONE_LIFE_S = 3 * 60 * 60

/** 1 for a zone with its full 3 h ahead of it, falling to 0 as it is about to expire. */
export function freshness(zone) {
  return Math.max(0, Math.min(1, (zone.expires_at - Date.now() / 1000) / ZONE_LIFE_S))
}

export function zonesToGeoJSON(zones) {
  return {
    type: 'FeatureCollection',
    features: zones.map((z) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [z.lng, z.lat] },
      properties: { id: z.id, type: z.type, count: z.count, fresh: freshness(z) },
    })),
  }
}

// MapLibre expressions for the colour rule
export const fillColor = [
  'case',
  ['==', ['get', 'type'], 'string'], '#dc2626',
  ['step', ['get', 'count'], '#fbbf24', 2, '#f59e0b', 4, '#d97706'],
]

// Older reports fade: fill 0.35 when fresh down to 0.1 near expiry
export const fillOpacity = ['+', 0.08, ['*', 0.12, ['get', 'fresh']]] // at most 20%, so street names show through

// A zone covers 150 m around its spot (the API merge radius). In Pune one pixel is ~74200 / 2^zoom metres,
// so 150 m is 132 px at zoom 16. Below zoom 13, keep a minimum size so zones stay visible zoomed out.
export const zoneRadiusPx = ['interpolate', ['exponential', 2], ['zoom'], 10, 9, 13, 16.5, 16, 132, 20, 2112]
