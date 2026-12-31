/**
 * Synthesized end-of-timer chime through Web Audio. No audio files and no
 * network. The AudioContext is created on the first user gesture (starting a
 * timer) so autoplay policy is respected.
 */

export function createChime() {
  let context = null;
  let master = null;

  function tone(at, frequency, duration, gain) {
    if (!context || !master) return;
    const when = Math.max(at, context.currentTime);
    const osc = context.createOscillator();
    const envelope = context.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(frequency, when);
    envelope.gain.setValueAtTime(0.0001, when);
    envelope.gain.exponentialRampToValueAtTime(gain, when + 0.012);
    envelope.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    osc.connect(envelope);
    envelope.connect(master);
    osc.start(when);
    osc.stop(when + duration + 0.02);
  }

  return {
    async unlock() {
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
        master.gain.value = 0.7;
        master.connect(context.destination);
      }
      try {
        await context.resume();
      } catch {
        // If resume fails the context stays suspended and the chime is silent.
      }
      return context;
    },

    /** Three rising three-note chimes, about two seconds in total. */
    ring() {
      if (!context) return;
      const base = context.currentTime + 0.02;
      for (let round = 0; round < 3; round += 1) {
        const start = base + round * 0.65;
        tone(start, 880, 0.16, 0.5);
        tone(start + 0.2, 1175, 0.16, 0.55);
        tone(start + 0.4, 1568, 0.24, 0.5);
      }
    },
  };
}
