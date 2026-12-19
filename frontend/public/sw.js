// Offline support: the app, voice clips and recently seen map tiles keep working
// on a weak or lost connection. Zones are cached by the app itself (localStorage).
const CACHE = 'rakshasutra-v11'
const SHELL = ['/', '/manifest.webmanifest', '/icon-192.png',
  '/voice/kite-en.mp3', '/voice/kite-hi.mp3', '/voice/kite-mr.mp3', '/voice/string-en.mp3', '/voice/string-hi.mp3', '/voice/string-mr.mp3']

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

async function fromNetwork(request) {
  const res = await fetch(request)
  if (res.ok) (await caches.open(CACHE)).put(request, res.clone())
  return res
}

self.addEventListener('fetch', (e) => {
  const { request } = e
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  // Pages: network first, so a new deploy shows up; cached copy when offline
  if (request.mode === 'navigate') {
    e.respondWith(fromNetwork(request).catch(() => caches.match('/')))
    return
  }
  // Our own files (hashed JS/CSS, voice, icons) and map tiles/styles: cache first, then network
  const isMap = url.hostname.startsWith('maps.geo.')
  if (url.origin === location.origin || isMap) {
    e.respondWith(caches.match(request).then((hit) => hit || fromNetwork(request)))
  }
  // Everything else (the zones API, S3 photos) always goes to the network
})
