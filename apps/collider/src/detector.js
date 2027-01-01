/**
 * The tappable detector: a cross-section of a collider experiment drawn on a
 * dark event-display panel, with glowing particle tracks that fade after each
 * collision. Layer order follows Particle Clicker's event display.
 */

const LAYERS = {
  tracker: { fill: 'rgba(255, 213, 107, 0.14)', line: '#edc45e' },
  ecal: { fill: 'rgba(76, 190, 150, 0.22)', line: 'rgba(126, 226, 186, 0.58)' },
  hcal: { fill: 'rgba(236, 160, 72, 0.2)', line: 'rgba(247, 192, 108, 0.52)' },
  magnet: { fill: 'rgba(103, 136, 199, 0.3)', line: '#84a1d8' },
  muon: { fill: 'rgba(184, 96, 82, 0.26)', line: 'rgba(236, 132, 114, 0.62)' },
  muonGap: { fill: 'rgba(112, 132, 170, 0.1)', line: 'rgba(156, 176, 209, 0.34)' },
};

const TRACKS = [
  { kind: 'electron', color: '#7cc4ff', glow: '#3a9cff', reach: 0.5, width: 1.6 },
  { kind: 'jet', color: '#7be3bd', glow: '#2fc397', reach: 0.74, width: 1.8 },
  { kind: 'muon', color: '#ffc978', glow: '#ff9a3c', reach: 1.04, width: 1.8 },
];

const FADE_MS = 1100;
const MAX_TRACKS = 160;
const PANEL_GAP = '#0b1322';

export function createDetector(canvas, { surface = () => PANEL_GAP, reducedMotion = false } = {}) {
  const ctx = canvas.getContext('2d');
  let size = 0;
  let ratio = 1;
  let base = null;
  let tracks = [];
  let frame = 0;
  let last = 0;

  function resize() {
    const css = canvas.clientWidth || 280;
    ratio = Math.min(window.devicePixelRatio || 1, 3);
    if (css === size && canvas.width === Math.round(css * ratio)) return;
    size = css;
    canvas.width = Math.round(css * ratio);
    canvas.height = Math.round(css * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    base = null;
    paint();
  }

  /** The static layers, drawn once to an offscreen canvas. */
  function drawBase() {
    const off = document.createElement('canvas');
    off.width = canvas.width;
    off.height = canvas.height;
    const c = off.getContext('2d');
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    const cx = size / 2;
    const cy = size / 2;
    const r = size / 2 - 2;
    const gap = surface() || PANEL_GAP;

    const disk = c.createRadialGradient(cx, cy, r * 0.05, cx, cy, r);
    disk.addColorStop(0, '#162540');
    disk.addColorStop(0.62, '#0e192c');
    disk.addColorStop(1, '#080f1c');
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.fillStyle = disk;
    c.fill();

    const ring = (radius, layer) => {
      c.beginPath();
      c.arc(cx, cy, radius, 0, Math.PI * 2);
      c.fillStyle = layer.fill;
      c.fill();
      c.strokeStyle = layer.line;
      c.lineWidth = 1;
      c.stroke();
    };
    const polygon = (radius, sides, rotation, layer) => {
      c.beginPath();
      for (let i = 0; i <= sides; i += 1) {
        const a = rotation + (i / sides) * Math.PI * 2;
        const x = cx + radius * Math.cos(a);
        const y = cy + radius * Math.sin(a);
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.fillStyle = layer.fill;
      c.fill();
      c.strokeStyle = layer.line;
      c.lineWidth = 1;
      c.stroke();
    };
    const fillOnly = (radius, sides, rotation, color) => {
      c.beginPath();
      for (let i = 0; i <= sides; i += 1) {
        const a = rotation + (i / sides) * Math.PI * 2;
        const x = cx + radius * Math.cos(a);
        const y = cy + radius * Math.sin(a);
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.fillStyle = color;
      c.fill();
    };

    // Muon system: alternating dodecagons from the outside in.
    for (let k = 3; k >= 1; k -= 1) {
      polygon(r * (0.78 + k * 0.073), 12, Math.PI / 12, LAYERS.muon);
      fillOnly(r * (0.78 + k * 0.073 - 0.05), 12, Math.PI / 12, gap);
      polygon(r * (0.78 + k * 0.073 - 0.05), 12, Math.PI / 12, LAYERS.muonGap);
    }
    polygon(r * 0.78, 12, Math.PI / 12, LAYERS.muonGap);

    // Magnet.
    ring(r * 0.742, { fill: gap, line: gap });
    ring(r * 0.728, LAYERS.magnet);
    ring(r * 0.686, { fill: gap, line: gap });
    ring(r * 0.672, LAYERS.magnet);
    ring(r * 0.652, { fill: gap, line: gap });

    // Calorimeters: 20 wedges each.
    const wedges = (inner, outer, layer) => {
      for (let i = 0; i < 20; i += 1) {
        const a0 = (i / 20) * Math.PI * 2;
        const a1 = ((i + 1) / 20) * Math.PI * 2;
        c.beginPath();
        c.arc(cx, cy, outer, a0, a1);
        c.arc(cx, cy, inner, a1, a0, true);
        c.closePath();
        c.fillStyle = i % 2 === 0 ? layer.fill : layer.fill.replace(/0\.\d+\)/, '0.15)');
        c.fill();
        c.strokeStyle = layer.line;
        c.lineWidth = 0.9;
        c.stroke();
      }
    };
    wedges(r * 0.4, r * 0.63, LAYERS.hcal);
    wedges(r * 0.28, r * 0.4, LAYERS.ecal);

    // Tracker.
    ring(r * 0.24, LAYERS.tracker);
    ring(r * 0.14, { fill: 'rgba(255, 213, 107, 0.06)', line: 'rgba(237, 196, 94, 0.42)' });
    ring(r * 0.075, { fill: gap, line: LAYERS.tracker.line });
    ring(r * 0.032, LAYERS.tracker);

    // Fine tick marks around the rim give it the feel of an instrument dial.
    c.strokeStyle = 'rgba(214, 228, 255, 0.22)';
    c.lineWidth = 1;
    for (let i = 0; i < 60; i += 1) {
      const a = (i / 60) * Math.PI * 2;
      const inner = r * (i % 5 === 0 ? 0.955 : 0.968);
      c.beginPath();
      c.moveTo(cx + inner * Math.cos(a), cy + inner * Math.sin(a));
      c.lineTo(cx + (r - 1.5) * Math.cos(a), cy + (r - 1.5) * Math.sin(a));
      c.stroke();
    }
    c.beginPath();
    c.arc(cx, cy, r - 1.2, 0, Math.PI * 2);
    c.strokeStyle = 'rgba(198, 218, 255, 0.28)';
    c.lineWidth = 1.2;
    c.stroke();

    const core = c.createRadialGradient(cx, cy, 0, cx, cy, r * 0.075);
    core.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    core.addColorStop(0.4, 'rgba(150, 200, 255, 0.55)');
    core.addColorStop(1, 'rgba(120, 180, 255, 0)');
    c.fillStyle = core;
    c.beginPath();
    c.arc(cx, cy, r * 0.075, 0, Math.PI * 2);
    c.fill();

    // Round off the corners so the panel looks like a glass instrument face.
    c.globalCompositeOperation = 'destination-in';
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.fillStyle = '#000';
    c.fill();
    c.globalCompositeOperation = 'source-over';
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
      ctx.shadowColor = track.glow;
      ctx.shadowBlur = 7;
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
        ctx.arc(end[0], end[1], track.kind === 'jet' ? 3.6 : 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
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
