// How good a location has to be. Phones can share only an "approximate" location (about 2 km off,
// updated every few minutes), which looks fine to the app but makes reports and alerts wrong.
export const EXACT_M = 150 // a zone covers 150 m, so anything worse can't place a report or an alert
export const APPROX_M = 1000 // worse than this is a permission setting, not weak GPS

/** '' when the accuracy is good enough, 'approx' for an approximate-only permission, 'weak' for poor GPS. */
export function locationProblem(accuracy) {
  if (!(accuracy > EXACT_M)) return ''
  return accuracy >= APPROX_M ? 'approx' : 'weak'
}
