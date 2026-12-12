/**
 * Synthesized sound for Merge Drop. No audio files, no network.
 *
 * The AudioContext is created on the first real gesture so autoplay policy is
 * respected. Voices are capped, percussive hits are throttled, and a merge
 * stack plays at most a handful of tones even during a large chain.
 */

const VOICE_LIMIT = 14;

const SOUND_STYLES = {
  crystal: { main: 'triangle', accent: 'sine', drop: 'sine', detune: 0, sparkle: 19, duration: 0.12, long: 0.18 },
  bell: { main: 'sine', accent: 'sine', drop: 'sine', detune: 4, sparkle: 24, duration: 0.18, long: 0.28 },
  mallet: { main: 'triangle', accent: 'triangle', drop: 'triangle', detune: -3, sparkle: 12, duration: 0.095, long: 0.15 },
};

export function createAudio({ enabled = true } = {}) {
  let context = null;
  let master = null;
  let noiseBuffer = null;
  let soundOn = enabled !== false;
  let style = 'crystal';
  let voices = 0;
  let lastImpact = 0;
  let lastMerge = 0;

  function makeContext() {
    if (context) return context;
    const Ctor = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;
    if (!Ctor) return null;
    context = new Ctor();
    master = context.createGain();
    master.gain.value = soundOn ? 0.7 : 0.0001;
    master.connect(context.destination);
    const length = Math.max(1, Math.floor(context.sampleRate * 0.1));
    noiseBuffer = context.createBuffer(1, length, context.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    return context;
  }

  function ready() {
    return soundOn && context && context.state === 'running' && voices < VOICE_LIMIT;
  }

  function track(source) {
    voices += 1;
    source.addEventListener('ended', () => {
      voices = Math.max(0, voices - 1);
    });
  }

  function tone({ freq, end = freq, type = 'sine', start = 0, duration = 0.12, gain = 0.1, attack = 0.008, detune = 0 }) {
    if (!ready()) return;
    const ctx = context;
    const when = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), when);
    if (end !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, end), when + duration);
    osc.detune.value = detune;
    env.gain.setValueAtTime(0.0001, when);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), when + Math.min(attack, duration * 0.4));
    env.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    osc.connect(env);
    env.connect(master);
    osc.start(when);
    osc.stop(when + duration + 0.03);
    track(osc);
  }

  function noise({ start = 0, duration = 0.06, gain = 0.08, frequency = 700, type = 'highpass', q = 0.8 }) {
    if (!ready() || !noiseBuffer) return;
    const ctx = context;
    const when = ctx.currentTime + start;
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const env = ctx.createGain();
    env.gain.setValueAtTime(gain, when);
    env.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    source.connect(filter);
    filter.connect(env);
    env.connect(master);
    source.start(when);
    source.stop(when + duration + 0.01);
    track(source);
  }

  const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

  return {
    /** Call from a pointer or key gesture. */
    unlock() {
      const ctx = makeContext();
      if (!ctx) return;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      if (master) master.gain.setTargetAtTime(soundOn ? 0.7 : 0.0001, ctx.currentTime, 0.02);
    },

    setEnabled(value) {
      soundOn = Boolean(value);
      if (!context || !master) return;
      master.gain.setTargetAtTime(soundOn ? 0.7 : 0.0001, context.currentTime, 0.025);
      if (soundOn && context.state === 'suspended') context.resume().catch(() => {});
    },

    setStyle(value) {
      style = SOUND_STYLES[value] ? value : 'crystal';
    },

    get enabled() {
      return soundOn;
    },

    drop() {
      if (!ready()) return;
      const timbre = SOUND_STYLES[style];
      tone({ freq: 300, end: 140, type: timbre.drop, duration: 0.13, gain: 0.075, detune: timbre.detune });
      noise({ duration: 0.035, gain: 0.03, frequency: 2200 });
    },

    impact(speed = 300) {
      if (!ready()) return;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now - lastImpact < 55) return;
      lastImpact = now;
      const power = Math.min(1, Math.max(0.15, speed / 1200));
      noise({ duration: 0.035 + power * 0.025, gain: 0.015 + power * 0.055, frequency: 900 + power * 1300 });
      if (power > 0.55) tone({ freq: 95 + power * 40, end: 70, type: 'sine', duration: 0.07, gain: 0.03 + power * 0.045 });
    },

    merge(value = 4, combo = 1) {
      if (!ready()) return;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now - lastMerge < 38) return;
      lastMerge = now;
      const timbre = SOUND_STYLES[style];
      const level = Math.max(1, Math.round(Math.log2(Math.max(2, value))));
      const note = 60 + Math.min(22, level) + Math.min(8, (combo - 1) * 3);
      tone({ freq: midi(note), end: midi(note + 3), type: timbre.main, duration: timbre.duration, gain: 0.075, detune: timbre.detune });
      tone({ freq: midi(note + 7), type: timbre.accent, duration: timbre.long, gain: 0.045, start: 0.035 });
      if (combo >= 2) tone({ freq: midi(note + 12 + Math.min(5, combo)), type: timbre.accent, duration: timbre.long, gain: 0.045, start: 0.07 });
      if (value >= 256) tone({ freq: midi(note + timbre.sparkle), type: timbre.accent, duration: timbre.long + 0.06, gain: 0.035, start: 0.09 });
      noise({ duration: 0.03, gain: 0.025, frequency: 3000 });
    },

    combo(multiplier = 2) {
      if (!ready()) return;
      const base = 72 + Math.min(12, multiplier * 2);
      for (let i = 0; i < Math.min(3, multiplier); i += 1) {
        tone({ freq: midi(base + i * 4), type: 'sine', duration: 0.13, gain: 0.03, start: i * 0.045 });
      }
    },

    warning() {
      if (!ready()) return;
      tone({ freq: 520, end: 430, type: 'sine', duration: 0.1, gain: 0.045 });
    },

    record() {
      if (!ready()) return;
      [72, 76, 79, 84].forEach((note, index) => {
        tone({ freq: midi(note), type: 'sine', duration: 0.24, gain: 0.055, start: index * 0.075 });
      });
    },

    gameOver() {
      if (!ready()) return;
      [69, 64, 60].forEach((note, index) => {
        tone({ freq: midi(note), end: midi(note - 2), type: 'triangle', duration: 0.32, gain: 0.06, start: index * 0.13 });
      });
      noise({ start: 0.02, duration: 0.3, gain: 0.018, frequency: 500, type: 'lowpass' });
    },

    clear2048() {
      if (!ready()) return;
      const timbre = SOUND_STYLES[style];
      [72, 76, 79, 84, 88, 91].forEach((note, index) => {
        tone({ freq: midi(note), type: timbre.main, duration: timbre.long + 0.2, gain: 0.055, start: index * 0.065, detune: timbre.detune });
      });
      tone({ freq: 110, end: 55, type: 'triangle', duration: 0.6, gain: 0.08 });
    },

    suspend() {
      if (context && context.state === 'running') context.suspend().catch(() => {});
    },

    resume() {
      if (!soundOn || !context) return;
      if (context.state === 'suspended') context.resume().catch(() => {});
    },
  };
}
