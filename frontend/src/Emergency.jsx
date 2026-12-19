/**
 * Opens the dialler on 108, Maharashtra's free ambulance number. Nothing is dialled until the person
 * presses call, and it needs no network of ours. The spot is shown to read out to the operator.
 * @param {{ t: object, spot?: { lat: number, lng: number } | null }} props
 */
export default function Emergency({ t, spot }) {
  return (
    <a className="emergency" href="tel:108">
      <strong>{t.emergency}</strong>
      {spot && <span>{t.yourSpot(`${spot.lat.toFixed(5)}, ${spot.lng.toFixed(5)}`)}</span>}
    </a>
  )
}
