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

/** Sends a report. Resolves to { zone, merged }; rejects with a message fit to show the rider. */
export async function sendReport({ lat, lng, type }) {
  let res
  try {
    res = await fetch(`${API_URL}/reports`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ lat, lng, type, device_id: deviceId() }),
    })
  } catch {
    throw new Error('No internet. Try again in a moment.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Report failed (${res.status})`)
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
