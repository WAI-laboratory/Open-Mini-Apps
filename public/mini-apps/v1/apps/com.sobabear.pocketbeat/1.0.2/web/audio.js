/**
 * Pocket Beat voices: kick, snare, hat and bleep synthesized through Web Audio.
 * No samples, no network. The AudioContext is created on the first start() call
 * from a real gesture so autoplay policy is respected.
 */

import { bleepNote } from './beat.js';

const MASTER_GAIN = 0.72;

function shapeGain(gain, time, peak, attack, decay) {
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), time + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + attack + decay);
}

export function createDrummer() {
  let context = null;
  let master = null;
  let noise = null;

  function makeNoise(ctx) {
    const length = Math.max(1, Math.floor(ctx.sampleRate * 0.4));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  async function start() {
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
      noise = makeNoise(context);
    }
    try {
      await context.resume();
    } catch {
      // If resume fails the context is still returned; playback stays silent.
    }
    return context;
  }

  function kick(time) {
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, time);
    osc.frequency.exponentialRampToValueAtTime(46, time + 0.11);
    shapeGain(gain, time, 0.95, 0.003, 0.24);
    osc.connect(gain);
    gain.connect(master);
    osc.start(time);
    osc.stop(time + 0.32);
  }

  function snare(time) {
    const source = context.createBufferSource();
    source.buffer = noise;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1900, time);
    filter.Q.value = 0.7;
    const body = context.createGain();
    shapeGain(body, time, 0.5, 0.002, 0.16);
    source.connect(filter);
    filter.connect(body);
    body.connect(master);
    source.start(time);
    source.stop(time + 0.22);
    const osc = context.createOscillator();
    const tone = context.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(185, time);
    shapeGain(tone, time, 0.3, 0.002, 0.08);
    osc.connect(tone);
    tone.connect(master);
    osc.start(time);
    osc.stop(time + 0.14);
  }

  function hat(time) {
    const source = context.createBufferSource();
    source.buffer = noise;
    const filter = context.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(6500, time);
    const gain = context.createGain();
    shapeGain(gain, time, 0.24, 0.001, 0.045);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    source.start(time);
    source.stop(time + 0.07);
  }

  function bleep(time, frequency) {
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(frequency, time);
    shapeGain(gain, time, 0.3, 0.004, 0.2);
    osc.connect(gain);
    gain.connect(master);
    osc.start(time);
    osc.stop(time + 0.26);
  }

  function play(trackId, time, step) {
    if (!context || !master) return;
    const when = Math.max(time, context.currentTime);
    if (trackId === 'kick') kick(when);
    else if (trackId === 'snare') snare(when);
    else if (trackId === 'hat') hat(when);
    else if (trackId === 'bleep') bleep(when, bleepNote(step));
  }

  return {
    start,
    play,
    now() {
      return context ? context.currentTime : 0;
    },
    async preview(trackId) {
      const ctx = await start();
      if (ctx) play(trackId, ctx.currentTime + 0.01, 0);
    },
  };
}
