/**
 * Underrun audio engine.
 *
 * Wraps the original Sonant-X generated soundtrack and sound effects in a
 * lazy Web Audio controller. Audio is only created and rendered after a user
 * gesture, so the first paint stays fast and autoplay policies are respected.
 */
import { generateSong, generateSound } from './synth.js';
import { SONG } from './music.js';
import { SOUND_EFFECTS } from './sound-effects.js';

// The original 101-second loop rendered ~36 MB of stereo PCM. Sixteen of its
// twenty-four patterns (about 64 seconds plus the original tail) keep every
// instrument and loop cleanly while using a third less memory on phones.
const MUSIC_LOOP = { ...SONG, endPattern: 17, songLen: 69 };

const SFX_NOTES = {
  terminal: 156,
  shoot: 140,
  hit: 134,
  beep: 173,
  hurt: 144,
  pickup: 156,
  explode: 114,
};

const MASTER_VOLUME = 0.85;
const MUSIC_VOLUME = 0.55;
const SFX_VOLUME = 0.8;

export class AudioEngine {
  constructor({ enabled = true } = {}) {
    this.enabled = Boolean(enabled);
    this.context = null;
    this.master = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.musicBuffer = null;
    this.sfxBuffers = Object.create(null);
    this.musicSource = null;
    this.musicWanted = false;
    this.paused = false;
    this.preparePromise = null;
  }

  get supported() {
    return typeof window !== 'undefined' && Boolean(window.AudioContext || window.webkitAudioContext);
  }

  /** Must be called from a user gesture at least once. */
  async unlock() {
    if (!this.supported) return false;
    if (!this.context) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      try {
        this.context = new AudioContextClass();
      } catch {
        return false;
      }
      this.master = this.context.createGain();
      this.master.gain.value = this.enabled ? MASTER_VOLUME : 0;
      this.master.connect(this.context.destination);

      this.musicGain = this.context.createGain();
      this.musicGain.gain.value = MUSIC_VOLUME;
      this.musicGain.connect(this.master);

      this.sfxGain = this.context.createGain();
      this.sfxGain.gain.value = SFX_VOLUME;
      this.sfxGain.connect(this.master);
    }
    if (!this.paused && this.context.state === 'suspended') {
      try {
        await this.context.resume();
      } catch {
        return false;
      }
    }
    return true;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (this.master) this.master.gain.value = this.enabled ? MASTER_VOLUME : 0;
    if (this.enabled && this.context) {
      this.prepare();
      if (this.musicWanted) this.startMusic();
    }
  }

  prepare() {
    if (!this.enabled || !this.context) return Promise.resolve(false);
    if (this.preparePromise) return this.preparePromise;
    const context = this.context;
    this.preparePromise = (async () => {
      const names = Object.keys(SFX_NOTES);
      const [music, ...sounds] = await Promise.all([
        generateSong(context, MUSIC_LOOP),
        ...names.map((name) => generateSound(context, SOUND_EFFECTS[name], SFX_NOTES[name])),
      ]);
      this.musicBuffer = music;
      names.forEach((name, index) => {
        this.sfxBuffers[name] = sounds[index];
      });
      if (this.musicWanted && this.enabled && !this.paused) this.startMusic();
      return true;
    })().catch(() => {
      this.preparePromise = null;
      return false;
    });
    return this.preparePromise;
  }

  startMusic() {
    this.musicWanted = true;
    if (!this.enabled || this.paused || !this.context) return;
    if (!this.musicBuffer) {
      this.prepare();
      return;
    }
    if (this.musicSource) return;
    try {
      const source = this.context.createBufferSource();
      source.buffer = this.musicBuffer;
      source.loop = true;
      source.connect(this.musicGain);
      source.start();
      this.musicSource = source;
    } catch {
      this.musicSource = null;
    }
  }

  stopMusic() {
    this.musicWanted = false;
    if (!this.musicSource) return;
    try {
      this.musicSource.stop();
    } catch {
      // already stopped
    }
    try {
      this.musicSource.disconnect();
    } catch {
      // ignore
    }
    this.musicSource = null;
  }

  pause() {
    this.paused = true;
    if (this.context && this.context.state === 'running') this.context.suspend().catch(() => {});
  }

  resume() {
    this.paused = false;
    if (!this.context) return;
    if (this.enabled && this.context.state === 'suspended') this.context.resume().catch(() => {});
    if (this.enabled && this.musicWanted) this.startMusic();
  }

  play(name) {
    if (!this.enabled || this.paused || !this.context) return;
    const buffer = this.sfxBuffers[name];
    if (!buffer) {
      if (this.musicWanted || this.enabled) this.prepare();
      return;
    }
    try {
      const source = this.context.createBufferSource();
      source.buffer = buffer;
      source.connect(this.sfxGain);
      source.start();
    } catch {
      // Audio can reject overlapping sources on some devices; ignore.
    }
  }
}
