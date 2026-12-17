import { useState } from 'react'
import { searchPlaces } from './route.js'

/**
 * "Where to?" box: searches places in Pune and hands the chosen one to onPick.
 * @param {{ t: object, onPick: (place: object) => void, onMessage: (text: string) => void }} props
 */
export default function RouteSearch({ t, onPick, onMessage }) {
  const [text, setText] = useState('')
  const [results, setResults] = useState(null)
  const [busy, setBusy] = useState(false)

  async function search(e) {
    e.preventDefault()
    if (!text.trim()) return
    setBusy(true)
    try {
      const found = await searchPlaces(text.trim())
      setResults(found)
      if (!found.length) onMessage(t.noPlaces)
    } catch (err) {
      onMessage(t[err.message] || t.routeFailed)
    } finally {
      setBusy(false)
    }
  }

  function pick(place) {
    setResults(null)
    setText(place.title)
    onPick(place)
  }

  return (
    <div className="route-search">
      <form onSubmit={search}>
        <input
          type="search" value={text} placeholder={t.whereTo} aria-label={t.whereTo} enterKeyHint="search"
          onChange={(e) => { setText(e.target.value); setResults(null) }}
        />
        <button type="submit" disabled={busy}>{busy ? '…' : t.go}</button>
      </form>
      {results?.length > 0 && (
        <ul className="places">
          {results.map((p) => (
            <li key={p.id}>
              <button onClick={() => pick(p)}><strong>{p.title}</strong><span>{p.address}</span></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
