/**
 * Synthesized metronome clicks through Web Audio. No audio files, no network.
 * The AudioContext is created on the first start() call from a real gesture so
 * autoplay policy is respected.
 */

const LENGTH = 0.04;
const ATTACK = 0.002;
const MASTER_GAIN = 0.8;

const VOICES = {
  accent: { freq: 1760, gain: 0.9 },
  normal: { freq: 1320, gain: 0.6 },
  sub: { freq: 880, gain: 0.35 },
};

export function createClicker() {
  let context = null;
  let master = null;

  function tone(time, voice) {
    if (!context || !master) return;
    const when = Math.max(time, context.currentTime);
    const osc = context.createOscillator();
    const envelope = context.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(voice.freq, when);
    envelope.gain.setValueAtTime(0.0001, when);
    envelope.gain.exponentialRampToValueAtTime(Math.max(0.0002, voice.gain), when + ATTACK);
    envelope.gain.exponentialRampToValueAtTime(0.0001, when + LENGTH);
    osc.connect(envelope);
    envelope.connect(master);
    osc.start(when);
    osc.stop(when + LENGTH);
  }

  return {
    async start() {
      try {
        if (typeof navigator !== 'undefined' && navigator.audioSession) {
          navigator.audioSession.type = 'playback';
        }
      } catch {
        // Not every WebView exposes the audio session; keep the default.
      }
      if (!context) {
        const Ctor = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;
        if (!Ctor) return null;
        try {
          context = new Ctor();
        } catch {
          context = null;
          return null;
        }
        master = context.createGain();
        master.gain.value = MASTER_GAIN;
        master.connect(context.destination);
      }
      try {
        await context.resume();
      } catch {
        // If resume fails the context is still returned; clicks stay silent.
      }
      return context;
    },

    play(time, level) {
      const voice = VOICES[level];
      if (!context || !voice) return;
      tone(time, voice);
    },

    now() {
      return context ? context.currentTime : 0;
    },
  };
}
