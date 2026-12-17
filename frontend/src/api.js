const API_URL = import.meta.env.VITE_API_URL

export async function fetchZones() {
  const res = await fetch(`${API_URL}/zones`)
  if (!res.ok) throw new Error(`Zones request failed (${res.status})`)
  return (await res.json()).zones
}
