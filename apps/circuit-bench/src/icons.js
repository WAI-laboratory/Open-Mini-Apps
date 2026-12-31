/**
 * Small inline stroke icons for Circuit Bench. Static SVG strings only; the
 * helper wraps them in a decorative span so labels stay in the DOM text.
 */
const ICONS = {
  probe: '<path d="M5 3l6.6 16 2.3-6.1L20 10.6z"/>',
  wire: '<path d="M6 12h12"/><circle cx="5" cy="12" r="2"/><circle cx="19" cy="12" r="2"/>',
  battery: '<rect x="3" y="8" width="16" height="8" rx="2"/><path d="M21 11v2M7 11v2M11 10v4M15 10v4"/>',
  resistor: '<path d="M2 12h4l2-5 3 10 3-10 3 10 2-5h3"/>',
  led: '<path d="M2 12h6M16 12h6M8 7v10l8-5zM16 7v10"/><path d="M12 5l2.5-2.5M15 6l2.5-2.5"/>',
  switch: '<path d="M3 12h5M16 12h5"/><circle cx="8" cy="12" r="1.8"/><circle cx="16" cy="12" r="1.8"/><path d="M8 12l7-6"/>',
  trash: '<path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  reset: '<path d="M4 5v6h6"/><path d="M5.6 10.5A8 8 0 1 1 8 18.1"/>',
  check: '<path d="M5 12.5l4.2 4.2L19 6.8"/>',
  flow: '<path d="M3 12h13M12 7l5 5-5 5"/><circle cx="6.5" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
  volt: '<circle cx="12" cy="12" r="9"/><path d="M8 8.5l4 8 4-8"/>',
  alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  bookmark: '<path d="M6 4h12v16l-6-4-6 4z"/>',
  chevron: '<path d="M9 5l7 7-7 7"/>',
  blank: '<rect x="4" y="4" width="16" height="16" rx="3" stroke-dasharray="3 3"/><path d="M12 9v6M9 12h6"/>',
  parallel: '<path d="M4 5v14M20 5v14M4 8h16M4 16h16M9 8v8M15 8v8"/>',
  divider: '<path d="M5 4v16M5 7h9M5 17h9M14 7v4M14 13v4M17 12h4"/><circle cx="21" cy="12" r="1.2" fill="currentColor" stroke="none"/>',
  bridge: '<path d="M12 3l9 9-9 9-9-9z"/><path d="M12 3v18M3 12h18"/>',
  play: '<path d="M8 5l11 7-11 7z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none"/>',
  sound: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>',
  mute: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9l5 6M22 9l-5 6"/>',
  code: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M12 15h5"/>',
  chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/>',
  rgb: '<circle cx="9" cy="9" r="5"/><circle cx="15" cy="9" r="5"/><circle cx="12" cy="15" r="5"/>',
  button: '<rect x="4" y="8" width="16" height="11" rx="3"/><circle cx="12" cy="12.5" r="3"/><path d="M9 5h6"/>',
  pot: '<circle cx="12" cy="11" r="7"/><path d="M12 11l4.5-4.5"/><path d="M5 20h14"/>',
  ldr: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/>',
  temp: '<path d="M10 14V5a2 2 0 1 1 4 0v9a4 4 0 1 1-4 0z"/><path d="M12 9v7"/>',
  buzzer: '<circle cx="10" cy="12" r="6"/><circle cx="10" cy="12" r="1.5" fill="currentColor" stroke="none"/><path d="M17 8a6 6 0 0 1 0 8M20 5.5a10 10 0 0 1 0 13"/>',
  servo: '<rect x="4" y="10" width="12" height="8" rx="2"/><circle cx="10" cy="10" r="2.5"/><path d="M10 10l8-5"/><path d="M2 20h16"/>',
  motor: '<circle cx="12" cy="12" r="8"/><path d="M12 12l-1-7M12 12l6 4M12 12l-6 4"/>',
  sonar: '<circle cx="7" cy="14" r="4"/><circle cx="17" cy="14" r="4"/><path d="M8 6a6 6 0 0 1 8 0M10 8.5a3 3 0 0 1 4 0"/>',
  dht: '<rect x="6" y="3" width="12" height="14" rx="2"/><path d="M9 7h6M9 10h6M9 13h6M9 17v4M12 17v4M15 17v4"/>',
  pixels: '<rect x="2" y="8" width="20" height="8" rx="2"/><circle cx="6.5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="17.5" cy="12" r="1.6"/>',
  lcd: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 10h3M11 10h3M16 10h2M6 14h2M10 14h4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};

export function icon(name, size = 18) {
  const span = document.createElement('span');
  span.className = 'cb-icon';
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ICONS.info}</svg>`;
  return span;
}
