// End-to-end checks of the real app in Edge. The zones API is faked, so tests
// never touch the live database; GPS is faked with Playwright's geolocation.
import { expect, test } from '@playwright/test'

const NOW = () => Math.floor(Date.now() / 1000)
const zone = (id, type, lat, lng, count = 1) =>
  ({ id, type, lat, lng, count, cleared: 0, updated_at: NOW(), expires_at: NOW() + 3 * 3600 })
// A kite zone and a manja zone on Shivaji Road, Pune
const ZONES = [zone('k1', 'kite', 18.5245, 73.8553, 3), zone('m1', 'string', 18.5165, 73.8553, 2)]
const START = { latitude: 18.5310, longitude: 73.8553 } // 720 m north of the kite zone

async function fakeApi(page, zones = ZONES) {
  const calls = { reports: [], votes: [] }
  // a blank map style, so tests don't depend on map tiles or the map key
  await page.route(/maps\.geo.*descriptor/, (r) => r.fulfill({ json: { version: 8, sources: {}, layers: [] } }))
  await page.route(/execute-api.*\/zones$/, (r) => r.fulfill({ json: { zones } }))
  await page.route(/execute-api.*\/reports$/, (r) => {
    calls.reports.push(r.request().postDataJSON())
    r.fulfill({ status: 201, json: { zone: zone('new', 'kite', 18.53, 73.85), merged: false } })
  })
  await page.route(/execute-api.*\/vote$/, (r) => {
    calls.votes.push(r.request().postDataJSON())
    r.fulfill({ json: { zone: ZONES[0] } })
  })
  return calls
}

test.use({ geolocation: START, permissions: ['geolocation'], viewport: { width: 390, height: 844 } })

// Every test except the first-run ones starts as a returning rider
test.beforeEach(async ({ page }, info) => {
  if (!info.title.startsWith('first run')) await page.addInitScript(() => localStorage.setItem('dor-intro-ok', '1'))
})

test('first run: safety notice first, location asked only after "Got it"', async ({ page }) => {
  await fakeApi(page)
  await page.goto('/')
  await expect(page.getByRole('dialog')).toContainText('may be wrong')
  await page.waitForTimeout(1500)
  await expect(page.locator('.status')).toContainText('finding you') // not asked yet
  await page.getByRole('button', { name: 'Got it, allow location' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.status')).toContainText('Nearest')
  await page.reload()
  await expect(page.getByRole('dialog')).toHaveCount(0) // shown once
})

test('first run: "Not now" keeps the app usable and lets you turn location on later', async ({ page }) => {
  await fakeApi(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Not now' }).click()
  await expect(page.locator('.status')).toContainText('Location is off')
  await page.getByRole('button', { name: 'Report kites' }).click()
  await expect(page.locator('.toast')).toContainText('Turn on location first') // no report from an unknown spot
  await page.getByRole('button', { name: 'Turn on' }).click()
  await expect(page.locator('.status')).toContainText('Nearest')
})

test.describe('location refused', () => {
  test.use({ permissions: [] })
  test('first run: saying no shows how to fix it', async ({ page }) => {
    await fakeApi(page)
    await page.goto('/')
    await page.getByRole('button', { name: 'Got it, allow location' }).click()
    await expect(page.locator('.status')).toContainText('Location is blocked')
    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
  })
})

test('home shows the nearest hazard and the legend', async ({ page }) => {
  await fakeApi(page)
  await page.goto('/')
  await expect(page.locator('.status')).toContainText('Manja on road · 1.6 km')
  await expect(page.locator('.demo-ride')).toHaveCount(0) // not on the normal link
  await page.locator('.handle').click()
  await expect(page.locator('.legend')).toContainText('Manja on road')
})

test('tapping a zone says how many reports it has', async ({ page }) => {
  await fakeApi(page)
  await page.goto('/')
  await page.locator('.zone-label.kite').click()
  await expect(page.locator('.popup')).toContainText('Kites flying · 3 reports')
  await expect(page.locator('.popup')).toContainText('150 m')
})

test('manja nearby is shown first, even if a kite zone is closer', async ({ page, context }) => {
  await context.setGeolocation({ latitude: 18.5195, longitude: 73.8553 }) // 300 m to manja, 500 m to kites
  await fakeApi(page)
  await page.goto('/')
  await expect(page.locator('.status')).toContainText('Manja on road · 330 m')
})

test('no zones nearby says so', async ({ page }) => {
  await fakeApi(page, [])
  await page.goto('/')
  await expect(page.locator('.status')).toContainText('No reports within 2 km')
})

test('language switch changes the text and is remembered', async ({ page }) => {
  await fakeApi(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'मरा' }).click()
  await expect(page.locator('.ride-btn')).toHaveText('राइड सुरू करा')
  await page.reload()
  await expect(page.locator('.ride-btn')).toHaveText('राइड सुरू करा')
  await page.getByRole('button', { name: 'हिं' }).click()
  await expect(page.locator('.ride-btn')).toHaveText('राइड शुरू करें')
})

test('a report can be undone and then is never sent', async ({ page }) => {
  const calls = await fakeApi(page)
  await page.goto('/')
  await expect(page.locator('.status')).toContainText('Nearest')
  await page.getByRole('button', { name: 'Report kites' }).click()
  await page.getByRole('button', { name: 'Undo' }).click()
  await page.waitForTimeout(6000)
  expect(calls.reports).toHaveLength(0)
})

test('a report is sent after 5 seconds with the rider position', async ({ page }) => {
  const calls = await fakeApi(page)
  await page.goto('/')
  await expect(page.locator('.status')).toContainText('Nearest')
  await page.getByRole('button', { name: 'Report manja' }).click()
  await expect(page.getByText('Zone added')).toBeVisible({ timeout: 8000 })
  expect(calls.reports).toHaveLength(1)
  expect(calls.reports[0]).toMatchObject({ type: 'string', lat: START.latitude, lng: START.longitude })
})

test('live ride: alert at 300 m, stronger at 100 m, clears after passing', async ({ page, context }) => {
  await fakeApi(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Start ride' }).click()
  const ride = page.locator('.ride')
  await expect(ride.locator('.calm')).toContainText('GPS OK')
  await expect(ride.locator('.ride-map canvas')).toBeVisible() // the road map under the status card
  // ride south towards the kite zone at 18.5245; direction is known after 25 m of movement
  await context.setGeolocation({ latitude: 18.5300, longitude: 73.8553 })
  await expect(ride.locator('.calm')).toContainText('Nearest zone ahead: 600 m')
  for (const lat of [18.5290, 18.5280]) {
    await context.setGeolocation({ latitude: lat, longitude: 73.8553 })
    await page.waitForTimeout(400)
  }
  await expect(ride.locator('.calm')).toContainText('Kites ahead') // heads-up under 500 m
  await context.setGeolocation({ latitude: 18.5270, longitude: 73.8553 })
  await expect(ride.locator('.ride-alert.kite')).toContainText('KITES FLYING')
  await expect(ride.locator('.ride-alert .then')).toContainText('Then manja in 1.2 km') // plan ahead
  const fill = () => ride.locator('.dist-bar span').evaluate((e) => parseFloat(e.style.width))
  const far = await fill()
  await context.setGeolocation({ latitude: 18.5253, longitude: 73.8553 })
  await expect(ride.locator('.ride-alert.kite.close')).toBeVisible()
  expect(await fill()).toBeGreaterThan(far) // the bar fills up as you get closer
  // ride on past the zone
  for (const lat of [18.5235, 18.5220]) {
    await context.setGeolocation({ latitude: lat, longitude: 73.8553 })
    await page.waitForTimeout(400)
  }
  await expect(ride.locator('.ride-alert')).toHaveCount(0)
  await expect(ride.locator('.calm')).toBeVisible()
})

test('ending a ride needs a 1 second hold, and asks about zones passed', async ({ page, context }) => {
  const calls = await fakeApi(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Start ride' }).click()
  // pass the kite zone and ride on more than 400 m beyond it
  for (const lat of [18.5300, 18.5270, 18.5245, 18.5220, 18.5195]) {
    await context.setGeolocation({ latitude: lat, longitude: 73.8553 })
    await page.waitForTimeout(400)
  }
  const end = page.locator('.end-ride')
  await end.click() // a tap is not enough
  await expect(page.locator('.ride')).toBeVisible()
  await end.dispatchEvent('pointerdown')
  await page.waitForTimeout(1300)
  await expect(page.locator('.ride .ask')).toContainText('Still kites here?')
  await page.getByRole('button', { name: 'Cleared' }).click()
  await expect.poll(() => calls.votes.length).toBe(1)
  expect(calls.votes[0].vote).toBe('cleared')
})

test('demo ride shows both alerts without GPS and sends no votes', async ({ page }) => {
  await page.clock.install()
  const calls = await fakeApi(page)
  await page.goto('/?demo')
  await page.locator('.handle').click() // the demo button sits in the expanded sheet
  await page.locator('.demo-ride').click()
  await expect(page.locator('.ride')).toContainText('Demo ride')
  const seen = new Set()
  for (let s = 0; s < 70; s++) {
    await page.clock.runFor(1000)
    const text = await page.locator('.ride').innerText()
    if (text.includes('KITES FLYING')) seen.add('kite')
    if (text.includes('MANJA ON ROAD')) seen.add('manja')
  }
  expect([...seen].sort()).toEqual(['kite', 'manja'])
  await expect(page.locator('.ride .ask')).toBeVisible()
  await page.getByRole('button', { name: 'Cleared' }).click()
  expect(calls.votes).toHaveLength(0)
})

test('opens offline with the last zones it saw', async ({ page, context }) => {
  await fakeApi(page)
  await page.goto('/')
  await expect(page.locator('.status')).toContainText('Nearest')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await page.unrouteAll()
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('.notice')).toContainText('zones may be out of date')
  await expect(page.locator('.status')).toContainText('Nearest: Manja on road · 1.6 km') // manja outranks closer kites
})

test('manja up to 2 km away outranks closer kites in the headline', async ({ page, context }) => {
  await context.setGeolocation({ latitude: 18.5270, longitude: 73.8553 }) // kites 280 m, manja 1.2 km
  await fakeApi(page)
  await page.goto('/')
  await expect(page.locator('.status')).toContainText('Nearest: Manja on road · 1.2 km')
})

test('where to: search a place in Pune, draw the route, count zones on it', async ({ page }) => {
  await fakeApi(page)
  let searched
  await page.route(/places\.geo.*search-text/, (r) => {
    searched = r.request().postDataJSON()
    r.fulfill({ json: { ResultItems: [{ PlaceId: 'p1', Title: 'Swargate, Pune, Maharashtra, India', Position: [73.8553, 18.5010], Address: { Label: 'Swargate, Pune' } }] } })
  })
  // straight south down Shivaji Road, past both zones
  await page.route(/routes\.geo/, (r) => r.fulfill({ json: { Routes: [{
    Summary: { Distance: 3300, Duration: 540 },
    Legs: [{ Geometry: { LineString: [[73.8553, 18.5310], [73.8553, 18.5010]] } }],
  }] } }))
  await page.goto('/')
  await expect(page.locator('.status')).toContainText('Nearest')
  await page.getByRole('searchbox').fill('Swargate')
  await page.getByRole('button', { name: 'Go' }).click()
  await page.getByRole('button', { name: /Swargate/ }).click()
  expect(searched.Filter.BoundingBox).toBeDefined() // limited to Pune
  const card = page.locator('.route-card')
  await expect(card).toContainText('To Swargate · 9 min · 3.3 km')
  await expect(card).toContainText('On your route: kites in 720 m, manja in 1.6 km')
  await expect(card).toHaveClass(/string/)
  await page.getByRole('button', { name: 'Clear route' }).click()
  await expect(card).toHaveCount(0)
})

test('route with no zones on it says so', async ({ page }) => {
  await fakeApi(page)
  await page.route(/places\.geo.*search-text/, (r) => r.fulfill({ json: { ResultItems: [
    { PlaceId: 'p2', Title: 'Shivajinagar', Position: [73.8470, 18.5310] }] } }))
  await page.route(/routes\.geo/, (r) => r.fulfill({ json: { Routes: [{
    Summary: { Distance: 900, Duration: 120 }, Legs: [{ Geometry: { LineString: [[73.8553, 18.5310], [73.8470, 18.5310]] } }],
  }] } }))
  await page.goto('/')
  await expect(page.locator('.status')).toContainText('Nearest')
  await page.getByRole('searchbox').fill('Shivajinagar')
  await page.getByRole('button', { name: 'Go' }).click()
  await page.getByRole('button', { name: /Shivajinagar/ }).click()
  await expect(page.locator('.route-card')).toContainText('No reports on your route')
})

test.describe('approximate location only', () => {
  test.use({ geolocation: { latitude: 18.5766, longitude: 73.8095, accuracy: 2000 } })

  test('says so, gives the fix, and never sends a report from the wrong place', async ({ page }) => {
    const calls = await fakeApi(page)
    await page.goto('/')
    await expect(page.locator('.status')).toContainText('approximate location')
    await expect(page.locator('.approx-fix')).toContainText('Precise')
    await page.getByRole('button', { name: 'Report manja' }).click()
    await expect(page.locator('.toast')).toContainText('the report was not sent')
    await page.waitForTimeout(5500)
    expect(calls.reports).toHaveLength(0)
  })

  test('ride says alerts cannot work, then recovers when the location becomes exact', async ({ page, context }) => {
    await fakeApi(page)
    await page.goto('/')
    await expect(page.locator('.status')).toContainText('approximate location')
    await page.getByRole('button', { name: 'Start ride' }).click()
    await expect(page.locator('.ride')).toContainText('LOCATION NOT EXACT', { timeout: 20000 })
    await context.setGeolocation({ ...START, accuracy: 10 })
    await expect(page.locator('.ride .calm')).toContainText('GPS OK · ±10 m')
  })
})

/** Note every spoken clip (the silent one only unlocks sound), using the plain audio element. */
const noteVoices = (page) => page.addInitScript(() => {
  window.AudioContext = undefined
  window.spoken = []
  HTMLMediaElement.prototype.play = function () {
    if (this.volume > 0) window.spoken.push(this.src.includes('string') ? 'manja' : 'kites')
    return Promise.resolve()
  }
})
const spoken = (page) => page.evaluate(() => window.spoken)

/** Ride in a straight line north or south, 100 m every 10 s (36 km/h), on a fast clock. */
async function rideTo(page, context, from, to) {
  const steps = Math.round((Math.abs(to - from) * 110540) / 100)
  for (let i = 1; i <= steps; i++) {
    await page.clock.fastForward(10000)
    await context.setGeolocation({ latitude: from + ((to - from) * i) / steps, longitude: 73.8553, accuracy: 12 })
    await page.waitForTimeout(120)
  }
}

// The ride that failed on the road: report at home, midway and near B, then ride A to B and back
test('3 km there and back: every reported zone is spoken twice both ways', async ({ page, context }) => {
  const [A, B] = [18.5600, 18.5330]
  await page.clock.install()
  await noteVoices(page)
  await context.setGeolocation({ latitude: A, longitude: 73.8553, accuracy: 12 })
  await fakeApi(page, [zone('home', 'string', A, 73.8553), zone('mid', 'kite', 18.5465, 73.8553), zone('nearB', 'string', 18.5345, 73.8553)])
  await page.goto('/')
  await expect(page.locator('.status')).toContainText('Nearest')
  await page.getByRole('button', { name: 'Start ride' }).click()
  const alert = page.locator('.ride-alert')
  await expect(alert).toContainText('MANJA ON ROAD') // standing still at the first zone is enough
  await page.clock.fastForward(11000)
  await context.setGeolocation({ latitude: A + 0.00005, longitude: 73.8553, accuracy: 12 })
  await expect.poll(() => spoken(page)).toEqual(['manja', 'manja'])
  await rideTo(page, context, A, B)
  expect(await spoken(page)).toEqual(['manja', 'manja', 'kites', 'kites', 'manja', 'manja'])
  // turning back 170 m past the last zone must warn about it again
  await rideTo(page, context, B, A)
  expect((await spoken(page)).slice(6)).toEqual(['manja', 'manja', 'kites', 'kites', 'manja', 'manja'])
  await expect(alert).toContainText('MANJA ON ROAD') // back home, standing at the first zone
})

// From a ride video: the voice said "kites" while the screen still showed manja
test('the voice always matches the alert on screen', async ({ page, context }) => {
  await page.clock.install()
  await noteVoices(page)
  await fakeApi(page, [zone('m', 'string', 18.5245, 73.8553), zone('k', 'kite', 18.5222, 73.8553)]) // kites 250 m after manja
  await page.goto('/')
  await expect(page.locator('.status')).toContainText('Nearest')
  await page.getByRole('button', { name: 'Start ride' }).click()
  const ride = page.locator('.ride')
  await expect(ride.locator('.calm')).toContainText('GPS OK')
  await rideTo(page, context, 18.5310, 18.5243) // at the manja, kites already within 300 m
  await expect(ride.locator('.ride-alert')).toContainText('MANJA ON ROAD')
  expect(await spoken(page)).toEqual(['manja', 'manja'])
  await rideTo(page, context, 18.5243, 18.5234) // manja behind: the screen turns to kites, and so does the voice
  await expect(ride.locator('.ride-alert')).toContainText('KITES FLYING')
  expect(await spoken(page)).toEqual(['manja', 'manja', 'kites'])
  await rideTo(page, context, 18.5234, 18.5213) // 100 m past the kites
  await expect(ride.locator('.calm')).toContainText('Still in a kite area') // not "No reports nearby"
})

test('alerts use the clips decoded at the start of the ride', async ({ page, context }) => {
  await page.addInitScript(() => {
    window.started = []
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) { window.started.push(this.buffer.duration); return start.apply(this, args) }
  })
  await fakeApi(page)
  await page.goto('/')
  await expect(page.locator('.status')).toContainText('Nearest')
  await page.getByRole('button', { name: 'Start ride' }).click()
  await expect(page.locator('.ride .calm')).toContainText('GPS OK')
  await page.waitForTimeout(1500) // clips load
  await context.setGeolocation({ latitude: 18.5265, longitude: 73.8553 })
  await expect(page.locator('.ride-alert')).toContainText('KITES FLYING')
  const lengths = await page.evaluate(() => window.started)
  expect(lengths).toHaveLength(1)
  expect(lengths[0]).toBeCloseTo(5.2, 0)
})

test('leaving the route draws a new one from where the rider is', async ({ page, context }) => {
  await fakeApi(page, [])
  const asked = []
  await page.route(/places\.geo.*search-text/, (r) => r.fulfill({ json: { ResultItems: [
    { PlaceId: 'p1', Title: 'Swargate', Position: [73.8553, 18.5010] }] } }))
  await page.route(/routes\.geo/, (r) => {
    const body = r.request().postDataJSON()
    asked.push(body)
    r.fulfill({ json: { Routes: [{ Summary: { Distance: 3300, Duration: 540 }, Legs: [{ Geometry: { LineString: [body.Origin, body.Destination] } }] }] } })
  })
  await page.goto('/')
  await expect(page.locator('.status')).toContainText('No reports within 2 km')
  await page.getByRole('searchbox').fill('Swargate')
  await page.getByRole('button', { name: 'Go' }).click()
  await page.getByRole('button', { name: /Swargate/ }).click()
  await expect(page.locator('.route-card')).toContainText('To Swargate')
  await page.getByRole('button', { name: 'Start ride' }).click()
  // on the route for 6 s: nothing is asked
  for (let i = 1; i <= 6; i++) {
    await context.setGeolocation({ latitude: 18.5310 - i * 0.0003, longitude: 73.8553, accuracy: 10 })
    await page.waitForTimeout(1000)
  }
  expect(asked).toHaveLength(1)
  // then east, off the route, like a rider taking their usual road
  for (let i = 1; i <= 9; i++) {
    await context.setGeolocation({ latitude: 18.5292, longitude: 73.8553 + i * 0.0006, accuracy: 10 })
    await page.waitForTimeout(1000)
  }
  await expect.poll(() => asked.length).toBe(2)
  expect(asked[1].Origin[0]).toBeGreaterThan(73.856)
  expect(asked[1].OriginOptions.Heading).toBeGreaterThan(80)
  expect(asked[1].OriginOptions.Heading).toBeLessThan(100)
})

test('ride map can be moved and goes back to the rider', async ({ page }) => {
  await fakeApi(page, [])
  await page.goto('/')
  await expect(page.locator('.status')).toContainText('No reports within 2 km')
  await page.getByRole('button', { name: 'Start ride' }).click()
  await expect(page.locator('.ride .calm')).toContainText('GPS OK')
  const me = page.locator('.ride-me')
  await expect(me).toBeVisible()
  await page.waitForTimeout(1200) // let the camera settle
  const before = await me.boundingBox()
  await page.mouse.move(200, 250)
  await page.mouse.down()
  await page.mouse.move(80, 330, { steps: 6 })
  await page.mouse.up()
  const back = page.getByRole('button', { name: 'Back to me' })
  await expect(back).toBeVisible()
  const moved = await me.boundingBox()
  expect(Math.hypot(moved.x - before.x, moved.y - before.y)).toBeGreaterThan(40)
  await back.click()
  await expect(back).toHaveCount(0)
  await expect.poll(async () => Math.abs((await me.boundingBox()).x - before.x)).toBeLessThan(5)
})

test('a photo that fails the check is reported as not used', async ({ page }) => {
  await fakeApi(page)
  await page.route(/execute-api.*\/reports$/, (r) =>
    r.fulfill({ status: 201, json: { zone: zone('new', 'kite', 18.53, 73.85), merged: false, photo_rejected: true } }))
  await page.goto('/')
  await expect(page.locator('.status')).toContainText('Nearest')
  await page.getByRole('button', { name: 'Report kites' }).click()
  await expect(page.locator('.toast')).toContainText('The photo could not be used', { timeout: 10000 })
})

test('the page language follows the chosen language', async ({ page }) => {
  await fakeApi(page)
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await page.locator('.lang-switch button').nth(2).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'mr')
})

test('on a ride, zones are fetched every 10 seconds', async ({ page }) => {
  await fakeApi(page)
  let fetches = 0
  page.on('request', (r) => { if (/execute-api.*\/zones$/.test(r.url())) fetches += 1 })
  await page.goto('/')
  await expect(page.locator('.status')).toContainText('Nearest')
  await page.getByRole('button', { name: 'Start ride' }).click()
  const atStart = fetches
  await page.waitForTimeout(12000)
  expect(fetches).toBeGreaterThan(atStart)
})

test('one tap to call an ambulance, and one to send the spot to someone', async ({ page }) => {
  await page.addInitScript(() => { window.shared = []; navigator.share = async (d) => window.shared.push(d.url) })
  await fakeApi(page)
  await page.goto('/')
  const call = page.getByRole('link', { name: /Ambulance 108/ })
  await expect(call).toHaveAttribute('href', 'tel:108')
  await page.getByRole('button', { name: 'Share my location' }).click()
  expect(await page.evaluate(() => window.shared)).toEqual(['https://maps.google.com/?q=18.53100,73.85530'])
  await page.getByRole('button', { name: 'Start ride' }).click()
  await expect(page.locator('.ride').getByRole('link', { name: /Ambulance 108/ })).toBeInViewport()
  await expect(page.locator('.ride').getByRole('button', { name: 'Share my location' })).toBeInViewport()
  await expect(page.getByRole('button', { name: 'Hold to end ride' })).toBeInViewport()
})

test('without a share sheet the location link is copied', async ({ page, context }) => {
  await context.grantPermissions(['geolocation', 'clipboard-read', 'clipboard-write'])
  await page.addInitScript(() => { navigator.share = undefined })
  await fakeApi(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Share my location' }).click()
  await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('?q=18.53100,73.85530')
})

// the floating ambulance button must not sit on anything, on small and large phones
for (const [width, height] of [[320, 568], [320, 540], [412, 915]]) {
  test(`ambulance button covers nothing at ${width}x${height}, with a route on screen`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await fakeApi(page)
    await page.route(/places\.geo.*search-text/, (r) => r.fulfill({ json: { ResultItems: [
      { PlaceId: 'p1', Title: 'Swargate', Position: [73.8630, 18.5010] }] } }))
    await page.route(/routes\.geo/, (r) => r.fulfill({ json: { Routes: [{ Summary: { Distance: 3300, Duration: 540 },
      Legs: [{ Geometry: { LineString: [[73.8553, 18.5310], [73.8630, 18.5010]] } }] }] } }))
    await page.goto('/')
    await page.getByRole('searchbox').fill('Swargate')
    await page.getByRole('searchbox').press('Enter')
    await page.locator('.places button').first().click()
    await page.locator('.dest-pin').waitFor()
    await page.locator('.handle').click() // the tallest the sheet gets
    await page.locator('.handle').click()
    await page.waitForTimeout(2000) // the map finishes moving
    const covered = await page.evaluate(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect()
      const a = box('.app > .emergency')
      if (a.left < 0 || a.right > innerWidth) return ['off screen']
      return ['.topbar', '.sheet', '.maplibregl-ctrl-top-right', '.maplibregl-ctrl-bottom-left', '.dest-pin'].filter((s) => {
        const b = box(s)
        return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
      })
    })
    expect(covered).toEqual([])
  })
}

// the alert is the point of the app: every part of it must be visible on short screens too
// Marathi has the longest words, English wraps differently at 360 wide
for (const [width, height, lang] of [[320, 568, 2], [360, 640, 2], [360, 640, 0], [844, 390, 2]]) {
  test(`ride alert fits whole at ${width}x${height}, language ${lang}`, async ({ page, context }) => {
    await page.setViewportSize({ width, height })
    await fakeApi(page)
    await page.goto('/')
    await page.locator('.lang-switch button').nth(lang).click()
    await page.locator('.ride-btn').click()
    for (const latitude of [18.5268, 18.5190]) { // kites ahead, then manja ahead
      await context.setGeolocation({ latitude, longitude: 73.8553 })
      const alert = page.locator(`.ride-alert.${latitude > 18.52 ? 'kite' : 'string'}`)
      await expect(alert).toBeVisible()
      const cut = await alert.evaluate((a) => {
        const box = a.getBoundingClientRect()
        return [...a.children].filter((c) => {
          const r = c.getBoundingClientRect()
          return r.height && (r.top < box.top - 1 || r.bottom > box.bottom + 1 || r.right > box.right + 1)
        }).map((c) => c.className || c.tagName)
      })
      expect(cut).toEqual([])
    }
    await expect(page.locator('.ride .emergency')).toBeInViewport()
    await expect(page.locator('.end-ride')).toBeInViewport()
  })
}

test('zone markers never draw over the ambulance pill', async ({ page }) => {
  await fakeApi(page)
  await page.goto('/')
  await page.locator('.zone-label').first().waitFor()
  // put a marker right under the pill, then ask what is on top there
  const top = await page.evaluate(() => {
    const pill = document.querySelector('.app > .emergency').getBoundingClientRect()
    const x = pill.x + 40, y = pill.y + pill.height / 2
    const marker = document.querySelector('.zone-label')
    marker.style.cssText += `;position:fixed;left:${x - 15}px;top:${y - 15}px;transform:none;visibility:visible`
    return !!document.elementFromPoint(x, y).closest('.emergency')
  })
  expect(top).toBe(true)
})

test('demo ride on a sideways phone keeps running and alerts', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 844, height: 390 })
  await fakeApi(page)
  await page.goto('/?at=18.5310,73.8553')
  await page.locator('.handle').click()
  await page.locator('.demo-ride').click()
  await expect(page.locator('.ride-alert')).toBeVisible({ timeout: 30000 })
  expect(errors).toEqual([])
})
