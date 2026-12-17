const API_URL = import.meta.env.VITE_API_URL

// Anonymous id for this phone, used only for the spam limit and one vote per zone.
function deviceId() {
  let id = localStorage.getItem('dor-device-id')
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem('dor-device-id', id)
  }
  return id
}

export async function fetchZones() {
  const res = await fetch(`${API_URL}/zones`)
  if (!res.ok) throw new Error(`Zones request failed (${res.status})`)
  return (await res.json()).zones
}

/** Sends a report. Resolves to { zone, merged }; rejects with a key from strings.js (noInternet, tooSoon, reportFailed). */
export async function sendReport({ lat, lng, type, photoKey }) {
  let res
  try {
    res = await fetch(`${API_URL}/reports`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ lat, lng, type, device_id: deviceId(), photo_key: photoKey }),
    })
  } catch {
    throw new Error('noInternet')
  }
  const data = await res.json().catch(() => ({}))
  if (res.status === 429) throw new Error('tooSoon')
  if (!res.ok) throw new Error('reportFailed', { cause: data.error })
  return data
}

/** Records "still there" (active) or "cleared" for a zone. Duplicate votes are ignored. */
export async function sendVote(zoneId, vote) {
  const res = await fetch(`${API_URL}/zones/${zoneId}/vote`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ vote, device_id: deviceId() }),
  })
  if (!res.ok && res.status !== 409) throw new Error(`Vote failed (${res.status})`)
}

/** Shrinks a camera photo to a JPEG at most 1280 px wide. */
async function toSmallJpeg(file) {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8))
}

/** Uploads a photo straight to S3. Resolves to its key for sendReport. */
export async function uploadPhoto(file) {
  try {
    const res = await fetch(`${API_URL}/photos`, { method: 'POST' })
    if (!res.ok) throw new Error()
    const { key, url, fields } = await res.json()
    const form = new FormData()
    Object.entries(fields).forEach(([k, v]) => form.append(k, v))
    form.append('file', await toSmallJpeg(file))
    const up = await fetch(url, { method: 'POST', body: form })
    if (!up.ok) throw new Error()
    return key
  } catch {
    throw new Error('photoFailed')
  }
}
