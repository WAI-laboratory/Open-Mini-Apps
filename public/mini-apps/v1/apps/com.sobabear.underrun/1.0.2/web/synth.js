/**
 * Sonant-X — reduced software synthesizer.
 *
 * Original Sonant-X Copyright (c) 2014 Nicolas Vanhoren.
 * Sonant-X is a fork of js-sonant by Marcus Geelnard and Jake Taylor, still
 * published under the zlib license:
 *
 * Copyright (c) 2011 Marcus Geelnard
 * Copyright (c) 2008-2009 Jake Taylor
 *
 * This software is provided 'as-is', without any express or implied warranty.
 * In no event will the authors be held liable for any damages arising from
 * the use of this software.
 *
 * Permission is granted to anyone to use this software for any purpose,
 * including commercial applications, and to alter it and redistribute it
 * freely, subject to the following restrictions:
 *
 * 1. The origin of this software must not be misrepresented; you must not
 *    claim that you wrote the original software. If you use this software in
 *    a product, an acknowledgment in the product documentation would be
 *    appreciated but is not required.
 * 2. Altered source versions must be plainly marked as such, and must not be
 *    misrepresented as being the original software.
 * 3. This notice may not be removed or altered from any source distribution.
 *
 * Reduced for js13k and modified to use Float32 buffers directly by Dominic
 * Szablewski (phoboslab.org), Sep 2018, for UNDERRUN (MIT License). This ES
 * module port keeps the same synthesis algorithm and adds Promise wrappers.
 */

const WAVE_SPS = 44100; // Samples per second
const MAX_TIME = 14; // Maximum time, in ms, the generator may work consecutively

function oscSin(value) {
  return Math.sin(value * 6.283184);
}

function oscSquare(value) {
  return oscSin(value) < 0 ? -1 : 1;
}

function oscSaw(value) {
  return (value % 1) - 0.5;
}

function oscTri(value) {
  const v2 = (value % 1) * 4;
  return v2 < 2 ? v2 - 1 : 3 - v2;
}

const OSCILLATORS = [oscSin, oscSquare, oscSaw, oscTri];

function noteFrequency(n) {
  return 0.00390625 * Math.pow(1.059463094, n - 128);
}

function generateBuffer(samples) {
  return {
    left: new Float32Array(samples),
    right: new Float32Array(samples),
  };
}

function applyDelay(channelBuffer, waveSamples, instrument, rowLen) {
  const p1 = (instrument.fx_delay_time * rowLen) >> 1;
  const t1 = instrument.fx_delay_amt / 255;
  let n1 = 0;
  while (n1 < waveSamples - p1) {
    const b1 = n1;
    const l = n1 + p1;
    channelBuffer.left[l] += channelBuffer.right[b1] * t1;
    channelBuffer.right[l] += channelBuffer.left[b1] * t1;
    n1 += 1;
  }
}

function toAudioBuffer(context, mixBuffer) {
  const buffer = context.createBuffer(2, mixBuffer.left.length, WAVE_SPS);
  buffer.getChannelData(0).set(mixBuffer.left);
  buffer.getChannelData(1).set(mixBuffer.right);
  return buffer;
}

class SoundGenerator {
  constructor(context, instrument, rowLen) {
    this.context = context;
    this.instrument = instrument;
    this.rowLen = rowLen || 5605;
    this.oscLfo = OSCILLATORS[instrument.lfo_waveform];
    this.osc1 = OSCILLATORS[instrument.osc1_waveform];
    this.osc2 = OSCILLATORS[instrument.osc2_waveform];
    this.attack = instrument.env_attack;
    this.sustain = instrument.env_sustain;
    this.release = instrument.env_release;
    this.panFreq = Math.pow(2, instrument.fx_pan_freq - 8) / this.rowLen;
    this.lfoFreq = Math.pow(2, instrument.lfo_freq - 8) / this.rowLen;
  }

  genSound(n, channelBuffer, currentPos) {
    let c1 = 0;
    let c2 = 0;
    const instr = this.instrument;

    const o1t = noteFrequency(n + (instr.osc1_oct - 8) * 12 + instr.osc1_det) * (1 + 0.0008 * instr.osc1_detune);
    const o2t = noteFrequency(n + (instr.osc2_oct - 8) * 12 + instr.osc2_det) * (1 + 0.0008 * instr.osc2_detune);

    const q = instr.fx_resonance / 255;
    let low = 0;
    let band = 0;

    const bufferLength = channelBuffer.left.length;
    const numSamples = this.attack + this.sustain + this.release - 1;

    for (let j = numSamples; j >= 0; j -= 1) {
      const k = j + currentPos;
      const lfor = this.oscLfo(k * this.lfoFreq) * instr.lfo_amt / 512 + 0.5;

      let e = 1;
      if (j < this.attack) e = j / this.attack;
      else if (j >= this.attack + this.sustain) e -= (j - this.attack - this.sustain) / this.release;

      let t = o1t;
      if (instr.lfo_osc1_freq) t += lfor;
      if (instr.osc1_xenv) t *= e * e;
      c1 += t;
      let sample = this.osc1(c1) * instr.osc1_vol;

      t = o2t;
      if (instr.osc2_xenv) t *= e * e;
      c2 += t;
      sample += this.osc2(c2) * instr.osc2_vol;

      if (instr.noise_fader) {
        sample += (2 * Math.random() - 1) * instr.noise_fader * e;
      }

      sample *= e / 255;

      let f = instr.fx_freq;
      if (instr.lfo_fx_freq) f *= lfor;
      f = 1.5 * Math.sin(f * 3.141592 / WAVE_SPS);
      low += f * band;
      const high = q * (sample - band) - low;
      band += f * high;
      if (instr.fx_filter === 1) sample = high;
      else if (instr.fx_filter === 2) sample = low;
      else if (instr.fx_filter === 3) sample = band;
      else if (instr.fx_filter === 4) sample = low + high;

      t = oscSin(k * this.panFreq) * instr.fx_pan_amt / 512 + 0.5;
      sample *= 0.00476 * instr.env_master;

      if (k < bufferLength) {
        channelBuffer.left[k] += sample * (1 - t);
        channelBuffer.right[k] += sample * t;
      }
    }
  }

  createAudioBuffer(n, callback) {
    const bufferSize = (this.attack + this.sustain + this.release - 1) + 32 * this.rowLen;
    const buffer = generateBuffer(bufferSize);
    this.genSound(n, buffer, 0);
    applyDelay(buffer, bufferSize, this.instrument, this.rowLen);
    callback(toAudioBuffer(this.context, buffer));
  }
}

class MusicGenerator {
  constructor(context, song) {
    this.context = context;
    this.song = song;
    this.waveSize = WAVE_SPS * song.songLen;
  }

  generateTrack(instrument, mixBuffer, callback) {
    const channelBuffer = generateBuffer(this.waveSize);
    const waveSamples = this.waveSize;
    const { rowLen, endPattern } = this.song;
    const soundGen = new SoundGenerator(this.context, instrument, rowLen);
    let currentPos = 0;
    let p = 0;
    let row = 0;

    const finalize = () => {
      applyDelay(channelBuffer, waveSamples, instrument, rowLen);
      for (let b = 0; b < waveSamples; b += 1) {
        mixBuffer.left[b] += channelBuffer.left[b];
      }
      for (let b = 0; b < waveSamples; b += 1) {
        mixBuffer.right[b] += channelBuffer.right[b];
      }
      callback();
    };

    const recordSounds = () => {
      const beginning = Date.now();
      while (true) {
        if (row === 32) {
          row = 0;
          p += 1;
          continue;
        }
        if (p === endPattern - 1) {
          finalize();
          return;
        }
        const chord = instrument.p[p];
        if (chord) {
          const note = instrument.c[chord - 1].n[row];
          if (note) soundGen.genSound(note, channelBuffer, currentPos);
        }
        currentPos += rowLen;
        row += 1;
        if (Date.now() - beginning > MAX_TIME) {
          setTimeout(recordSounds, 0);
          return;
        }
      }
    };

    recordSounds();
  }

  createAudioBuffer(callback) {
    const mixBuffer = generateBuffer(this.waveSize);
    let track = 0;
    const nextTrack = () => {
      if (track < this.song.songData.length) {
        track += 1;
        this.generateTrack(this.song.songData[track - 1], mixBuffer, nextTrack);
      } else {
        callback(toAudioBuffer(this.context, mixBuffer));
      }
    };
    nextTrack();
  }
}

export function generateSong(audioContext, songData) {
  return new Promise((resolve) => {
    const generator = new MusicGenerator(audioContext, songData);
    generator.createAudioBuffer(resolve);
  });
}

export function generateSound(audioContext, instrument, note) {
  return new Promise((resolve) => {
    const generator = new SoundGenerator(audioContext, instrument);
    generator.createAudioBuffer(note, resolve);
  });
}
