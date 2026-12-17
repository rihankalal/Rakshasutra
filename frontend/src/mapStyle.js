import maplibregl from 'maplibre-gl'

// Amazon Location Service map style (Maps v2, Monochrome), light for the home map, dark for ride mode.
export function styleUrl(scheme = 'Light') {
  return 'https://maps.geo.ap-south-1.amazonaws.com/v2/styles/Monochrome/descriptor' +
    `?key=${import.meta.env.VITE_LOCATION_API_KEY}&color-scheme=${scheme}`
}

/** Map credits as a small (i) button that starts closed, so it never covers zones. */
export function compactAttribution() {
  const ctrl = new maplibregl.AttributionControl({ compact: true })
  const onAdd = ctrl.onAdd.bind(ctrl)
  ctrl.onAdd = (map) => {
    const el = onAdd(map)
    map.once('load', () => el.classList.remove('maplibregl-compact-show'))
    return el
  }
  return ctrl
}
