/** Chess piece drawings, 45 × 45, drawn for this app. */

const NS = 'http://www.w3.org/2000/svg';

const BASE = 'M11.5 38.5h22v-2.2c0-1.8-1.4-3.3-3.2-3.3H14.7c-1.8 0-3.2 1.5-3.2 3.3z';

const SHAPES = {
  p: {
    body: [
      BASE,
      'M16.5 33c0-5 2.3-9 4.6-12.4h2.8c2.3 3.4 4.6 7.4 4.6 12.4z',
      'M17.3 18.6h10.4c.8 0 1.4.6 1.4 1.3s-.6 1.3-1.4 1.3H17.3c-.8 0-1.4-.6-1.4-1.3s.6-1.3 1.4-1.3z',
      'M22.5 7.8a5 5 0 1 1 0 10 5 5 0 0 1 0-10z',
    ],
    detail: [],
  },
  r: {
    body: [
      BASE,
      'M15.2 33l1.6-13.5h11.4l1.6 13.5z',
      'M13.8 19.5V10.5h3.8v3.2h3v-3.2h3.8v3.2h3v-3.2h3.8v9z',
    ],
    detail: ['M16.8 19.5h11.4', 'M16.2 28h12.6'],
  },
  b: {
    body: [
      BASE,
      'M17.2 33c.4-2.3 1.5-4.4 2.4-5.8h5.8c.9 1.4 2 3.5 2.4 5.8z',
      'M17.6 24.6h9.8c.8 0 1.4.6 1.4 1.3s-.6 1.3-1.4 1.3h-9.8c-.8 0-1.4-.6-1.4-1.3s.6-1.3 1.4-1.3z',
      'M22.5 8.6c-4 3.4-6.8 7.6-6.8 11.2 0 2.4 1.4 4 2.6 4.8h8.4c1.2-.8 2.6-2.4 2.6-4.8 0-3.6-2.8-7.8-6.8-11.2z',
      'M22.5 4.4a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6z',
    ],
    detail: ['M25 13.4l-4.6 4.6'],
  },
  n: {
    body: [
      BASE,
      'M15.6 33c-.3-4.6 1.3-7.6 4.4-10.2 1.6-1.4 2.3-3 2-4.4-1.4 1.6-3.4 2.2-5.6 2.4-1.4.2-2.6.9-3.5 2.1-1.2 1.3-3.3.6-3.4-1.2-.1-1 .3-1.9 1-2.7l5.4-6.4c.7-.8 1.1-1.8 1.3-2.8l.6-3 2.2 2.4 1.6-2.8 1.3 3.2c4.8 1.4 8.4 5.6 9.4 11.2.8 4.4.7 8.8.4 13.4z',
    ],
    detail: ['M17.8 13.2a1 1 0 1 1 0 .1', 'M22.8 9.6c3.6 1.8 5.8 5.4 6.4 9.6'],
  },
  q: {
    body: [
      BASE,
      'M15 33l2.2-11.8h10.6L30 33z',
      'M14.2 21.6L11.4 11.8l5.3 5 .6-8 4 7.2 1.2-8.6 1.2 8.6 4-7.2.6 8 5.3-5-2.8 9.8z',
      'M11.4 9.9a1.9 1.9 0 1 1 0 3.8 1.9 1.9 0 0 1 0-3.8z',
      'M17.3 6.9a1.9 1.9 0 1 1 0 3.8 1.9 1.9 0 0 1 0-3.8z',
      'M22.5 5.4a1.9 1.9 0 1 1 0 3.8 1.9 1.9 0 0 1 0-3.8z',
      'M27.7 6.9a1.9 1.9 0 1 1 0 3.8 1.9 1.9 0 0 1 0-3.8z',
      'M33.6 9.9a1.9 1.9 0 1 1 0 3.8 1.9 1.9 0 0 1 0-3.8z',
    ],
    detail: ['M16.6 27.5h11.8'],
  },
  k: {
    body: [
      BASE,
      'M15 33l2.2-11.8h10.6L30 33z',
      'M14.4 21.6c-2.6-3.4-2.9-8 .6-9.6 2.8-1.2 5.4.4 7.5 3.6 2.1-3.2 4.7-4.8 7.5-3.6 3.5 1.6 3.2 6.2.6 9.6z',
      'M21.3 4h2.4v2.6h2.6V9h-2.6v4.4h-2.4V9h-2.6V6.6h2.6z',
    ],
    detail: ['M22.5 15.6v6', 'M16.6 27.5h11.8'],
  },
};

/**
 * An SVG for a FEN piece letter. White pieces are light with a dark outline; Black pieces are
 * dark with a light inner line, so both read on light and dark squares.
 */
export function pieceSvg(letter) {
  const white = letter === letter.toUpperCase();
  const shape = SHAPES[letter.toLowerCase()];
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 45 45');
  svg.setAttribute('class', `piece ${white ? 'white' : 'black'}`);
  svg.setAttribute('aria-hidden', 'true');
  for (const d of shape.body) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('class', 'fill');
    svg.append(path);
  }
  for (const d of shape.detail) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('class', 'line');
    svg.append(path);
  }
  return svg;
}
