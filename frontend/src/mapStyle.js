// Amazon Location Service map style (Maps v2, Monochrome), light for the home map, dark for ride mode.
export function styleUrl(scheme = 'Light') {
  return 'https://maps.geo.ap-south-1.amazonaws.com/v2/styles/Monochrome/descriptor' +
    `?key=${import.meta.env.VITE_LOCATION_API_KEY}&color-scheme=${scheme}`
}
