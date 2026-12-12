/**
 * Procedural arcade audio. Every sound is synthesized with Web Audio; there
 * are no audio files in the package. Two independent buses (music and SFX)
 * let the settings sheet control them separately. The context is only created
 * from a user gesture, which keeps browser autoplay policies happy.
 */

const SFX_RATE_LIMIT = {
  flipper: 0.035,
  bumper: 0.028,
  target: 0.025,
  drop: 0.03,
  sling: 0.045,
  mini: 0.03,
  star: 0.05,
  chain: 0.08,
  post: 0.05,
  lane: 0.04,
  spinner: 0.05,
  wall: 0.06,
  combo: 0.06,
};

function midiToFrequency(note) {
  return 440 * Math.pow(2, (note - 69) / 12);
}

export class AudioEngine {
  constructor({ music = true, sfx = true } = {}) {
    this.musicEnabled = music;
    this.sfxEnabled = sfx;
    this.context = null;
    this.master = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.compressor = null;
    this.theme = { root: 55, scale: [0, 3, 5, 7, 10], tempo: 112, wave: 'triangle' };
    this.musicTimer = 0;
    this.musicStep = 0;
    this.nextNoteTime = 0;
    this.musicWanted = false;
    this.paused = false;
    this.lastPlayed = new Map();
    this.noiseBuffer = null;
    this.unlocked = false;
  }

  createContext() {
    if (this.context) return this.context;
    const Ctor = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;
    if (!Ctor) return null;
    const context = new Ctor();
    this.context = context;
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 18;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.22;
    compressor.connect(context.destination);
    this.compressor = compressor;

    const master = context.createGain();
    master.gain.value = 0.8;
    master.connect(compressor);
    this.master = master;

    const music = context.createGain();
    music.gain.value = this.musicEnabled ? 0.17 : 0;
    const musicFilter = context.createBiquadFilter();
    musicFilter.type = 'lowpass';
    musicFilter.frequency.value = 2200;
    music.connect(musicFilter);
    musicFilter.connect(master);
    this.musicGain = music;
    this.musicFilter = musicFilter;

    const sfx = context.createGain();
    sfx.gain.value = this.sfxEnabled ? 0.75 : 0;
    sfx.connect(master);
    this.sfxGain = sfx;

    const length = Math.round(context.sampleRate * 0.8);
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      last = last * 0.86 + white * 0.14;
      data[i] = last;
    }
    this.noiseBuffer = buffer;
    return context;
  }

  async unlock() {
    const context = this.createContext();
    if (!context) return false;
    if (context.state === 'suspended') {
      try {
        await context.resume();
      } catch {
        return false;
      }
    }
    this.unlocked = true;
    if (this.musicWanted && !this.paused) this.startMusic();
    return true;
  }

  setTheme(theme) {
    if (!theme) return;
    const changed =
      !this.theme ||
      this.theme.root !== theme.root ||
      this.theme.tempo !== theme.tempo ||
      this.theme.wave !== theme.wave;
    this.theme = { ...theme };
    if (changed && this.musicTimer) {
      this.stopScheduler();
      this.startMusic();
    }
  }

  setMusicEnabled(enabled) {
    this.musicEnabled = Boolean(enabled);
    if (this.musicGain && this.context) {
      const now = this.context.currentTime;
      this.musicGain.gain.cancelScheduledValues(now);
      this.musicGain.gain.setTargetAtTime(this.musicEnabled ? 0.17 : 0, now, 0.08);
    }
    if (this.musicEnabled) {
      this.musicWanted = true;
      if (this.context && !this.paused) this.startMusic();
    } else {
      this.stopScheduler();
    }
  }

  setSfxEnabled(enabled) {
    this.sfxEnabled = Boolean(enabled);
    if (this.sfxGain && this.context) {
      const now = this.context.currentTime;
      this.sfxGain.gain.cancelScheduledValues(now);
      this.sfxGain.gain.setTargetAtTime(this.sfxEnabled ? 0.75 : 0, now, 0.04);
    }
  }

  startMusic() {
    if (!this.context || !this.musicEnabled || this.paused) return;
    this.musicWanted = true;
    if (this.musicTimer) return;
    this.musicStep = 0;
    this.nextNoteTime = this.context.currentTime + 0.12;
    this.musicTimer = window.setInterval(() => this.scheduleMusic(), 180);
    this.scheduleMusic();
  }

  stopMusic() {
    this.musicWanted = false;
    this.stopScheduler();
  }

  stopScheduler() {
    if (this.musicTimer) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = 0;
    }
  }

  pause() {
    this.paused = true;
    this.stopScheduler();
    if (this.context && this.context.state === 'running') this.context.suspend().catch(() => {});
  }

  resume() {
    this.paused = false;
    if (!this.context) return;
    if (this.context.state === 'suspended') this.context.resume().catch(() => {});
    if (this.musicWanted && this.musicEnabled) this.startMusic();
  }

  scheduleMusic() {
    if (!this.context || this.paused || !this.musicEnabled) return;
    const step = 30 / (this.theme.tempo || 112);
    while (this.nextNoteTime < this.context.currentTime + 0.4) {
      this.scheduleStep(this.musicStep, this.nextNoteTime);
      this.musicStep += 1;
      this.nextNoteTime += step;
    }
  }

  scheduleStep(index, time) {
    const root = this.theme.root || 55;
    const scale = this.theme.scale && this.theme.scale.length ? this.theme.scale : [0, 3, 5, 7, 10];
    const bar = Math.floor(index / 8);
    const step = index % 8;
    const chordRoot = root + (bar % 4 === 3 ? scale[3] : bar % 4 === 2 ? scale[2] : 0);
    const arp = [0, 2, 4, 3, 1, 4, 2, 3][step];
    const note = chordRoot + 12 + scale[arp % scale.length] + (arp >= 5 ? 12 : 0);
    if (step === 0 || step === 5) {
      this.musicTone(midiToFrequency(chordRoot - 12), midiToFrequency(chordRoot - 12), 0.52, 0.22, time, 'triangle');
    }
    if (step % 2 === 0 || step === 3) {
      this.musicTone(midiToFrequency(note), midiToFrequency(note), 0.22, 0.08, time, this.theme.wave || 'triangle');
    }
    if (step === 2 || step === 6) {
      const fifth = chordRoot + 12 + scale[2];
      this.musicTone(midiToFrequency(fifth), midiToFrequency(fifth), 0.42, 0.045, time, 'sine');
    }
    if (step === 0 && bar % 4 === 0) {
      // A slow pad underneath the arpeggio.
      for (const interval of [0, scale[2], scale[4]]) {
        const freq = midiToFrequency(root + interval);
        this.musicTone(freq, freq, 3.2, 0.025, time, 'sine');
      }
    }
  }

  musicTone(freq, endFreq, duration, gain, time, type) {
    const ctx = this.context;
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const envelope = ctx.createGain();
    osc.type = type || 'triangle';
    osc.frequency.setValueAtTime(Math.max(30, freq), time);
    if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), time + duration);
    envelope.gain.setValueAtTime(0, time);
    envelope.gain.linearRampToValueAtTime(gain, time + 0.02);
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    osc.connect(envelope);
    envelope.connect(this.musicGain);
    osc.start(time);
    osc.stop(time + duration + 0.05);
    osc.onended = () => {
      osc.disconnect();
      envelope.disconnect();
    };
  }

  tone({ freq, endFreq = freq, type = 'sine', duration = 0.12, gain = 0.2, delay = 0, filter = null }) {
    if (!this.context || this.paused || !this.sfxEnabled) return;
    const ctx = this.context;
    const time = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const envelope = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), time);
    if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), time + duration);
    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.linearRampToValueAtTime(gain, time + 0.006);
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    let destination = envelope;
    if (filter) {
      const node = ctx.createBiquadFilter();
      node.type = filter.type || 'lowpass';
      node.frequency.value = filter.frequency || 1800;
      node.Q.value = filter.q || 0.7;
      envelope.connect(node);
      node.connect(this.sfxGain);
    } else {
      envelope.connect(this.sfxGain);
    }
    osc.connect(envelope);
    osc.start(time);
    osc.stop(time + duration + 0.04);
    osc.onended = () => {
      osc.disconnect();
      envelope.disconnect();
    };
    return osc;
  }

  noise({ duration = 0.18, gain = 0.12, filterFrom = 3400, filterTo = 700, type = 'lowpass', delay = 0 }) {
    if (!this.context || this.paused || !this.sfxEnabled) return;
    const ctx = this.context;
    const time = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(filterFrom, time);
    filter.frequency.exponentialRampToValueAtTime(Math.max(80, filterTo), time + duration);
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.linearRampToValueAtTime(gain, time + 0.008);
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(this.sfxGain);
    source.start(time);
    source.stop(time + duration + 0.03);
    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      envelope.disconnect();
    };
  }

  play(name, options = {}) {
    if (!this.context || this.paused || !this.sfxEnabled) return;
    const now = this.context.currentTime;
    const limit = SFX_RATE_LIMIT[name];
    if (limit) {
      const last = this.lastPlayed.get(name) || 0;
      if (now - last < limit) return;
      this.lastPlayed.set(name, now);
    }
    const pitch = options.pitch || 1;
    switch (name) {
      case 'flipper':
        this.tone({ freq: 190 * pitch, endFreq: 85, type: 'square', duration: 0.05, gain: 0.09 });
        this.noise({ duration: 0.025, gain: 0.02, filterFrom: 3200, filterTo: 1200 });
        break;
      case 'launch':
        this.noise({ duration: 0.42, gain: 0.16, filterFrom: 500, filterTo: 4200, type: 'bandpass' });
        this.tone({ freq: 120 * pitch, endFreq: 640, type: 'triangle', duration: 0.4, gain: 0.16 });
        break;
      case 'bumper':
        this.tone({ freq: (520 + (options.index || 0) * 80) * pitch, endFreq: 300, type: 'triangle', duration: 0.14, gain: 0.2 });
        this.tone({ freq: (1050 + (options.index || 0) * 120) * pitch, endFreq: 720, type: 'sine', duration: 0.08, gain: 0.07 });
        this.noise({ duration: 0.05, gain: 0.045, filterFrom: 5200, filterTo: 1600 });
        break;
      case 'mini':
        this.tone({ freq: (760 + (options.index || 0) * 110) * pitch, endFreq: 520, type: 'triangle', duration: 0.09, gain: 0.13 });
        this.noise({ duration: 0.03, gain: 0.03, filterFrom: 5600, filterTo: 2200 });
        break;
      case 'star':
        this.tone({ freq: 1320 * pitch, endFreq: 1320, type: 'sine', duration: 0.12, gain: 0.1 });
        this.tone({ freq: 1980 * pitch, endFreq: 1980, type: 'sine', duration: 0.1, gain: 0.05, delay: 0.04 });
        break;
      case 'chain':
        // A rising arpeggio: the longer the chain, the higher it climbs.
        [0, 4, 7, 12].forEach((semi, i) => {
          this.tone({ freq: 523 * Math.pow(2, (semi + (options.step || 0) * 2) / 12) * pitch, type: 'triangle', duration: 0.11, gain: 0.1, delay: i * 0.045 });
        });
        break;
      case 'post':
        this.tone({ freq: 240, endFreq: 150, type: 'triangle', duration: 0.05, gain: 0.07 });
        break;
      case 'sling':
        this.tone({ freq: 330, endFreq: 180, type: 'square', duration: 0.07, gain: 0.09 });
        this.noise({ duration: 0.06, gain: 0.04, filterFrom: 2800, filterTo: 900 });
        break;
      case 'target':
        this.tone({ freq: 880 * pitch, endFreq: 1180, type: 'square', duration: 0.07, gain: 0.1 });
        break;
      case 'drop':
        this.tone({ freq: 620 * pitch, endFreq: 280, type: 'sawtooth', duration: 0.11, gain: 0.08 });
        this.noise({ duration: 0.08, gain: 0.035, filterFrom: 2600, filterTo: 600 });
        break;
      case 'lane':
        this.tone({ freq: 1170 * pitch, endFreq: 1170, type: 'sine', duration: 0.16, gain: 0.14 });
        this.tone({ freq: 1755 * pitch, endFreq: 1755, type: 'sine', duration: 0.1, gain: 0.05, delay: 0.02 });
        break;
      case 'spinner':
        {
          const count = Math.min(6, Math.max(2, options.revs || 3));
          for (let i = 0; i < count; i += 1) {
            this.tone({ freq: 1500 - i * 110, endFreq: 1000 - i * 80, type: 'square', duration: 0.035, gain: 0.045, delay: i * 0.035 });
          }
        }
        break;
      case 'orbit':
        [0, 4, 7, 12].forEach((semi, i) => {
          this.tone({ freq: midiToFrequency(64 + semi), endFreq: midiToFrequency(64 + semi), type: 'triangle', duration: 0.16, gain: 0.09, delay: i * 0.055 });
        });
        break;
      case 'skill':
        [0, 7, 12, 19, 24].forEach((semi, i) => {
          this.tone({ freq: midiToFrequency(72 + semi), endFreq: midiToFrequency(72 + semi), type: 'sine', duration: 0.22, gain: 0.1, delay: i * 0.06 });
        });
        this.noise({ duration: 0.3, gain: 0.03, filterFrom: 6000, filterTo: 1600 });
        break;
      case 'jackpot':
        [0, 4, 7, 12, 16].forEach((semi, i) => {
          this.tone({ freq: midiToFrequency(60 + semi), endFreq: midiToFrequency(60 + semi), type: 'square', duration: 0.34, gain: 0.1, delay: i * 0.075 });
        });
        this.noise({ duration: 0.55, gain: 0.08, filterFrom: 7200, filterTo: 900 });
        break;
      case 'multiball':
      case 'gameStart':
        [0, 3, 7, 10, 12].forEach((semi, i) => {
          this.tone({ freq: midiToFrequency(52 + semi), endFreq: midiToFrequency(52 + semi), type: 'triangle', duration: 0.55, gain: 0.09, delay: i * 0.03 });
        });
        break;
      case 'mission':
        [0, 5, 9, 12].forEach((semi, i) => {
          this.tone({ freq: midiToFrequency(67 + semi), endFreq: midiToFrequency(67 + semi), type: 'sine', duration: 0.3, gain: 0.1, delay: i * 0.07 });
        });
        break;
      case 'multiplier':
        this.tone({ freq: 440, endFreq: 880, type: 'triangle', duration: 0.2, gain: 0.11 });
        break;
      case 'combo':
        this.tone({ freq: 700 + Math.min(10, options.combo || 1) * 55, endFreq: 950 + Math.min(10, options.combo || 1) * 55, type: 'square', duration: 0.08, gain: 0.06 });
        break;
      case 'saucer':
        this.noise({ duration: 0.7, gain: 0.1, filterFrom: 1600, filterTo: 120, type: 'lowpass' });
        this.tone({ freq: 140, endFreq: 55, type: 'sine', duration: 0.75, gain: 0.15 });
        break;
      case 'drain':
        this.tone({ freq: 240, endFreq: 55, type: 'sawtooth', duration: 0.7, gain: 0.13 });
        this.noise({ duration: 0.4, gain: 0.04, filterFrom: 1200, filterTo: 160 });
        break;
      case 'gameOver':
        [0, -3, -7, -12].forEach((semi, i) => {
          this.tone({ freq: midiToFrequency(60 + semi), endFreq: midiToFrequency(60 + semi - 2), type: 'triangle', duration: 0.8, gain: 0.09, delay: i * 0.12 });
        });
        break;
      case 'extraBall':
        [0, 4, 7, 12].forEach((semi, i) => {
          this.tone({ freq: midiToFrequency(72 + semi), endFreq: midiToFrequency(72 + semi), type: 'triangle', duration: 0.24, gain: 0.1, delay: i * 0.06 });
        });
        break;
      case 'ballSave':
        this.tone({ freq: 660, endFreq: 990, type: 'sine', duration: 0.24, gain: 0.1 });
        break;
      case 'wall':
        this.noise({ duration: 0.03, gain: 0.015, filterFrom: 2200, filterTo: 700 });
        break;
      case 'ui':
        this.tone({ freq: 520, endFreq: 620, type: 'triangle', duration: 0.05, gain: 0.05 });
        break;
      default:
        break;
    }
  }

  dispose() {
    this.stopScheduler();
    this.musicWanted = false;
    if (this.context) {
      this.context.close().catch(() => {});
      this.context = null;
    }
  }
}

export class Haptics {
  constructor(enabled = true) {
    this.enabled = enabled;
    this.last = 0;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
  }

  play(pattern = 'light') {
    if (!this.enabled) return;
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    if (now - this.last < 28) return;
    this.last = now;
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    if (!nav || typeof nav.vibrate !== 'function') return;
    const patterns = {
      light: 8,
      medium: 16,
      heavy: 26,
      double: [12, 30, 18],
      success: [10, 24, 10, 24, 30],
    };
    try {
      nav.vibrate(patterns[pattern] ?? 10);
    } catch {
      // Haptics are a bonus; never let them break input.
    }
  }
}
