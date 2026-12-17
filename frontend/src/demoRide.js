// A sped-up, scripted ride for judges and the demo video: no GPS or travel needed.
// Rides south down Shivaji Road past a kite zone and then a manja zone, then the ride ends
// and asks about the zones, so every ride-mode state shows in under a minute.

const START = { lat: 18.5295, lng: 73.8553 }
const END_LAT = 18.5140 // just past the manja zone, so the demo ends soon after its alert
const STEP_M = 45 // metres per tick: about 160 km/h, so the 1.7 km ride takes about 40 s
const TICK_MS = 1000
const STOP_TICKS = 2 // stand still briefly at the end, then the ride ends
const M_PER_DEG_LAT = 111320

/** The demo's road, drawn as the route in ride mode. */
export const DEMO_ROUTE = [[START.lng, START.lat], [START.lng, END_LAT]]

export const DEMO_ZONES = [
  { id: 'demo-ride-kite', type: 'kite', lat: 18.5245, lng: 73.8553, count: 5, demo: true },
  { id: 'demo-ride-manja', type: 'string', lat: 18.5165, lng: 73.8553, count: 2, demo: true },
]

/** Calls onFix with a fake position each second and onDone when the ride is over. Returns a stop function. */
export function startDemoRide(onFix, onDone) {
  let lat = START.lat
  let still = 0
  const timer = setInterval(() => {
    const moving = lat > END_LAT
    if (moving) lat -= STEP_M / M_PER_DEG_LAT
    else still += 1
    if (still > STOP_TICKS) {
      clearInterval(timer)
      onDone?.()
      return
    }
    onFix({
      coords: { latitude: lat, longitude: START.lng, speed: moving ? STEP_M : 0, heading: moving ? 180 : null },
      timestamp: Date.now(),
    })
  }, TICK_MS)
  return () => clearInterval(timer)
}
