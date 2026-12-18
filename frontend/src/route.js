// A-to-B in Pune: place search and scooter routes from Amazon Location Service (Places + Routes v2),
// called straight from the browser with the same restricted API key as the map.

const KEY = import.meta.env.VITE_LOCATION_API_KEY
const PLACES_URL = `https://places.geo.ap-south-1.amazonaws.com/v2/search-text?key=${KEY}`
const ROUTES_URL = `https://routes.geo.ap-south-1.amazonaws.com/v2/routes?key=${KEY}`
const PUNE_BOX = [73.6, 18.35, 74.1, 18.75] // west, south, east, north: Pune and PCMC
export const ON_ROUTE_M = 100 // a zone this close to the route line counts as "on your route"

async function post(url, body) {
  let res
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  } catch {
    throw new Error('noInternet')
  }
  if (!res.ok) throw new Error('routeFailed')
  return res.json()
}

/** Up to 5 places in Pune matching the text: [{ id, title, address, lng, lat }] */
export async function searchPlaces(text) {
  const data = await post(PLACES_URL, {
    QueryText: text,
    Filter: { BoundingBox: PUNE_BOX },
    MaxResults: 5,
    Language: 'en',
  })
  return (data.ResultItems || [])
    .filter((p) => p.Position)
    .map((p) => ({
      id: p.PlaceId,
      title: p.Title.replace(/, Pune.*$/, ''),
      address: p.Address?.Label ?? '',
      lng: p.Position[0],
      lat: p.Position[1],
    }))
}

/**
 * The fastest scooter route: { line: [[lng, lat], ...], metres, seconds }.
 * With a heading (degrees), it carries on in the direction of travel instead of asking for a U-turn.
 */
export async function getRoute(from, to, heading = null) {
  const data = await post(ROUTES_URL, {
    Origin: from,
    Destination: to,
    TravelMode: 'Scooter',
    LegGeometryFormat: 'Simple',
    ...(heading != null && { OriginOptions: { Heading: Math.round(heading) % 360, AvoidUTurns: true } }),
  })
  const route = data.Routes?.[0]
  if (!route) throw new Error('routeFailed')
  return {
    line: route.Legs.flatMap((leg) => leg.Geometry?.LineString ?? []),
    metres: route.Summary.Distance,
    seconds: route.Summary.Duration,
  }
}

/**
 * Where a point sits relative to a line of [lng, lat] points (flat-earth maths, fine within a city):
 * { off: metres from the line, along: metres from the line's start to the closest spot on it }
 */
export function placeOnLine(lng, lat, line) {
  const kx = 111320 * Math.cos((lat * Math.PI) / 180)
  const ky = 110540
  let best = { off: Infinity, along: 0 }
  let walked = 0
  for (let i = 1; i < line.length; i++) {
    const ax = (line[i - 1][0] - lng) * kx, ay = (line[i - 1][1] - lat) * ky
    const bx = (line[i][0] - lng) * kx, by = (line[i][1] - lat) * ky
    const dx = bx - ax, dy = by - ay
    const len = Math.hypot(dx, dy)
    const s = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (len * len))) : 0
    const off = Math.hypot(ax + s * dx, ay + s * dy)
    if (off < best.off) best = { off, along: walked + s * len }
    walked += len
  }
  return best
}

/** Zones within ON_ROUTE_M of the route, in the order you reach them, each with `along` in metres. */
export function zonesOnRoute(zones, line) {
  return zones
    .map((z) => ({ ...z, ...placeOnLine(z.lng, z.lat, line) }))
    .filter((z) => z.off <= ON_ROUTE_M)
    .sort((a, b) => a.along - b.along)
}
