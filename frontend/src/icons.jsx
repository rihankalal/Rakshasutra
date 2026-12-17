// One small, consistent icon set (24x24, stroke icons) used on the map, buttons and ride screen.
// Kept as SVG strings so the same icon works in React (via <Icon>) and in MapLibre marker elements.

const svg = (body, fill = 'none') =>
  `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="${fill}" stroke="currentColor" ` +
  `stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`

export const ICONS = {
  // Diamond kite with a wavy tail
  kite: svg('<path d="M12 2 19 9 12 16 5 9Z"/><path d="M12 2v14M5 9h14"/><path d="M12 16c-1 2 1 3 0 5"/>'),
  // Warning triangle: string on the road
  string: svg('<path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>'),
  // Motorbike
  ride: svg('<circle cx="5.5" cy="16.5" r="3.5"/><circle cx="18.5" cy="16.5" r="3.5"/><path d="M5.5 16.5 9 9h5l4.5 7.5M14 9l-1.5-3H10M9 9l3.5 7.5h6"/>'),
  camera: svg('<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3Z"/><circle cx="12" cy="13" r="3"/>'),
  check: svg('<path d="M20 6 9 17l-5-5"/>'),
  locate: svg('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="7"/>'),
}

/** @param {{ name: keyof typeof ICONS, className?: string }} props */
export function Icon({ name, className = 'icon' }) {
  return <span className={className} dangerouslySetInnerHTML={{ __html: ICONS[name] }} />
}
