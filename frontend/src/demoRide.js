// A sped-up, scripted ride for judges and the demo video: no GPS or travel needed.
// Rides south down Shivaji Road past a kite zone and then a manja zone, then stops,
// so every ride-mode state shows in about a minute.

const START = { lat: 18.5310, lng: 73.8553 }
const END_LAT = 18.5115
const STEP_M = 45 // metres per tick: about 160 km/h, so the 2.2 km ride takes about 50 s
const TICK_MS = 1000
const STOP_TICKS = 20 // stand still at the end so "Still there?" appears
const M_PER_DEG_LAT = 111320

/** The demo's road, drawn as the route in ride mode. */
export const DEMO_ROUTE = [[START.lng, START.lat], [START.lng, END_LAT]]

export const DEMO_ZONES = [
  { id: 'demo-ride-kite', type: 'kite', lat: 18.5245, lng: 73.8553, count: 5, demo: true },
  { id: 'demo-ride-manja', type: 'string', lat: 18.5165, lng: 73.8553, count: 2, demo: true },
]

/** Calls onFix with a fake position each second. Returns a stop function. */
export function startDemoRide(onFix) {
  let lat = START.lat
  let still = 0
  const timer = setInterval(() => {
    const moving = lat > END_LAT
    if (moving) lat -= STEP_M / M_PER_DEG_LAT
    else still += 1
    if (still > STOP_TICKS) return
    onFix({
      coords: { latitude: lat, longitude: START.lng, speed: moving ? STEP_M : 0, heading: moving ? 180 : null },
      timestamp: Date.now(),
    })
  }, TICK_MS)
  return () => clearInterval(timer)
}
