/**
 * Pixel Broker — tiny WebAudio synth for 8-bit blips, coins and the bell.
 * No audio files, nothing plays until the first tap unlocks the context.
 */

const SOUNDS = {
  tap: [{ note: 620, at: 0, length: 0.045, type: 'square', gain: 0.028 }],
  buy: [
    { note: 660, at: 0, length: 0.07, type: 'square', gain: 0.04 },
    { note: 990, at: 0.07, length: 0.11, type: 'square', gain: 0.04 },
  ],
  sell: [
    { note: 520, at: 0, length: 0.07, type: 'square', gain: 0.04 },
    { note: 392, at: 0.07, length: 0.12, type: 'square', gain: 0.04 },
  ],
  bell: [
    { note: 880, at: 0, length: 0.26, type: 'triangle', gain: 0.09 },
    { note: 1174.66, at: 0.1, length: 0.3, type: 'triangle', gain: 0.075 },
    { note: 1760, at: 0.2, length: 0.45, type: 'triangle', gain: 0.05 },
  ],
  win: [
    { note: 523.25, at: 0, length: 0.11, type: 'square', gain: 0.05 },
    { note: 659.25, at: 0.11, length: 0.11, type: 'square', gain: 0.05 },
    { note: 783.99, at: 0.22, length: 0.11, type: 'square', gain: 0.05 },
    { note: 1046.5, at: 0.33, length: 0.2, type: 'square', gain: 0.055 },
    { note: 1318.5, at: 0.52, length: 0.36, type: 'square', gain: 0.045 },
  ],
  lose: [
    { note: 220, at: 0, length: 0.18, type: 'sawtooth', gain: 0.035 },
    { note: 185, at: 0.18, length: 0.18, type: 'sawtooth', gain: 0.035 },
    { note: 146.83, at: 0.36, length: 0.4, type: 'sawtooth', gain: 0.03 },
  ],
  unlock: [
    { note: 783.99, at: 0, length: 0.08, type: 'square', gain: 0.04 },
    { note: 987.77, at: 0.08, length: 0.08, type: 'square', gain: 0.04 },
    { note: 1174.66, at: 0.16, length: 0.2, type: 'square', gain: 0.04 },
  ],
};

export function createAudio(initialEnabled = true, ContextClass = null) {
  let enabled = Boolean(initialEnabled);
  let context = null;
  let master = null;

  function ensureContext() {
    if (context) return context;
    const Ctor = ContextClass || (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext));
    if (!Ctor) return null;
    try {
      context = new Ctor();
      master = context.createGain();
      master.gain.value = 0.55;
      master.connect(context.destination);
    } catch {
      context = null;
      master = null;
    }
    return context;
  }

  function unlock() {
    if (!enabled) return;
    const ctx = ensureContext();
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  function tone(note) {
    const ctx = ensureContext();
    if (!ctx || !master) return;
    const now = ctx.currentTime + note.at;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = note.type || 'square';
    osc.frequency.setValueAtTime(note.note, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, note.gain || 0.04), now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.04, note.length));
    osc.connect(gain);
    gain.connect(master);
    osc.start(now);
    osc.stop(now + Math.max(0.06, note.length) + 0.03);
  }

  function play(name) {
    if (!enabled) return;
    unlock();
    const notes = SOUNDS[name];
    if (!notes) return;
    // If audio failed to start (no WebAudio), stay silent.
    if (!context) return;
    for (const note of notes) tone(note);
  }

  return {
    play,
    unlock,
    setEnabled(value) {
      enabled = Boolean(value);
      if (!enabled && context && context.state === 'running') {
        context.suspend().catch(() => {});
      }
    },
    isEnabled: () => enabled,
    get context() {
      return context;
    },
  };
}
