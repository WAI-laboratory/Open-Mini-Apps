/**
 * The tappable detector: a cross-section of a collider experiment drawn on a
 * canvas, with particle tracks that fade after each collision. Layer colors
 * follow Particle Clicker's event display.
 */

const LAYERS = {
  tracker: ['#fff371', '#eac918'],
  ecal: ['#c5ff82', '#9eff28'],
  hcal: ['#e1ff79', '#c9ff2d'],
  magnet: ['#a0b3ff', '#7280b8'],
  muon: ['#ea301f', '#c5291a'],
};

const TRACKS = [
  { kind: 'electron', color: '#2f5bff', reach: 0.47, width: 1.6 },
  { kind: 'jet', color: '#14a34a', reach: 0.72, width: 1.8 },
  { kind: 'muon', color: '#b7791f', reach: 1.06, width: 1.8 },
];

const FADE_MS = 1100;
const MAX_TRACKS = 160;

export function createDetector(canvas, { surface = () => '#ffffff', reducedMotion = false } = {}) {
  const ctx = canvas.getContext('2d');
  let size = 0;
  let base = null;
  let tracks = [];
  let frame = 0;
  let last = 0;

  function resize() {
    const css = canvas.clientWidth || 280;
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    if (css === size && canvas.width === Math.round(css * ratio)) return;
    size = css;
    canvas.width = Math.round(css * ratio);
    canvas.height = Math.round(css * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    base = null;
    paint();
  }

  /** The static rings, drawn once to an offscreen canvas. */
  function drawBase() {
    const ratio = canvas.width / size;
    const off = document.createElement('canvas');
    off.width = canvas.width;
    off.height = canvas.height;
    const c = off.getContext('2d');
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    const cx = size / 2;
    const r = size / 2 - 2;
    const gap = surface();
    const ring = (radius, [fill, line]) => {
      c.beginPath();
      c.arc(cx, cx, radius, 0, Math.PI * 2);
      c.fillStyle = fill;
      c.fill();
      c.strokeStyle = line;
      c.lineWidth = 1;
      c.stroke();
    };
    const polygon = (radius, sides, rotation, [fill, line]) => {
      c.beginPath();
      for (let i = 0; i <= sides; i += 1) {
        const a = rotation + (i / sides) * Math.PI * 2;
        const x = cx + radius * Math.cos(a);
        const y = cx + radius * Math.sin(a);
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.fillStyle = fill;
      c.fill();
      c.strokeStyle = line;
      c.lineWidth = 1;
      c.stroke();
    };
    // Muon system: alternating dodecagons from the outside in.
    for (let k = 3; k >= 1; k -= 1) {
      polygon(r * (0.78 + k * 0.073), 12, Math.PI / 12, LAYERS.muon);
      polygon(r * (0.78 + k * 0.073 - 0.05), 12, Math.PI / 12, ['#ffdfb7', '#f5c48f']);
    }
    polygon(r * 0.78, 12, Math.PI / 12, [gap, LAYERS.muon[1]]);
    // Magnet.
    ring(r * 0.73, LAYERS.magnet);
    ring(r * 0.69, [gap, gap]);
    ring(r * 0.675, [LAYERS.magnet[0], LAYERS.magnet[0]]);
    ring(r * 0.655, [gap, gap]);
    // Calorimeters: 20 wedges each.
    const wedges = (inner, outer, colors) => {
      for (let i = 0; i < 20; i += 1) {
        const a0 = (i / 20) * Math.PI * 2;
        const a1 = ((i + 1) / 20) * Math.PI * 2;
        c.beginPath();
        c.arc(cx, cx, outer, a0, a1);
        c.arc(cx, cx, inner, a1, a0, true);
        c.closePath();
        c.fillStyle = colors[0];
        c.fill();
        c.strokeStyle = colors[1];
        c.stroke();
      }
    };
    wedges(r * 0.4, r * 0.63, LAYERS.hcal);
    wedges(r * 0.28, r * 0.4, LAYERS.ecal);
    // Tracker.
    ring(r * 0.24, LAYERS.tracker);
    ring(r * 0.08, [gap, LAYERS.tracker[1]]);
    ring(r * 0.035, LAYERS.tracker);
    base = off;
  }

  function paint() {
    if (!size) return;
    if (!base) drawBase();
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(base, 0, 0);
    ctx.restore();
    const cx = size / 2;
    const r = size / 2 - 2;
    const now = performance.now();
    ctx.lineCap = 'round';
    for (const track of tracks) {
      const alpha = 1 - (now - track.born) / FADE_MS;
      if (alpha <= 0) continue;
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = track.color;
      ctx.lineWidth = track.width;
      ctx.beginPath();
      // A charged track curls in the magnetic field: an arc through the center.
      const length = r * track.reach;
      const end = [cx + length * Math.cos(track.angle), cx + length * Math.sin(track.angle)];
      const bend = track.curve * length;
      const mid = [
        cx + (length / 2) * Math.cos(track.angle) - bend * Math.sin(track.angle),
        cx + (length / 2) * Math.sin(track.angle) + bend * Math.cos(track.angle),
      ];
      ctx.moveTo(cx, cx);
      ctx.quadraticCurveTo(mid[0], mid[1], end[0], end[1]);
      ctx.stroke();
      if (track.kind === 'jet' || track.kind === 'electron') {
        // An energy deposit where the particle stopped.
        ctx.fillStyle = track.color;
        ctx.beginPath();
        ctx.arc(end[0], end[1], track.kind === 'jet' ? 4 : 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  function loop(time) {
    if (time - last > 15) {
      last = time;
      const now = performance.now();
      tracks = tracks.filter((t) => now - t.born < FADE_MS);
      paint();
    }
    frame = tracks.length ? requestAnimationFrame(loop) : 0;
  }

  /** Adds `count` tracks: one collision. */
  function burst(count = 3 + Math.floor(Math.random() * 10)) {
    if (reducedMotion) count = Math.min(count, 4);
    const now = performance.now();
    for (let i = 0; i < count; i += 1) {
      const type = TRACKS[Math.floor(Math.random() * TRACKS.length)];
      tracks.push({ ...type, born: now, angle: Math.random() * Math.PI * 2, curve: (Math.random() - 0.5) * 0.9 });
    }
    if (tracks.length > MAX_TRACKS) tracks = tracks.slice(-MAX_TRACKS);
    if (!frame) frame = requestAnimationFrame(loop);
  }

  function refresh() {
    base = null;
    paint();
  }

  resize();
  return { burst, resize, refresh };
}
