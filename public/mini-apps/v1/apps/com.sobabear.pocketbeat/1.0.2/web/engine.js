/**
 * Pocket Beat playback loop. A 25 ms timer looks 0.12 s ahead and schedules
 * voices on the AudioContext clock; requestAnimationFrame delivers the step
 * numbers to the screen as their time arrives.
 */

import { activeTracks, nextSteps } from './beat.js';

const LOOKAHEAD = 0.12;
const START_DELAY = 0.06;
const TICK_MS = 25;

export function createEngine({ drummer, getState, onStep }) {
  let playing = false;
  let cursor = null;
  let timer = null;
  let frame = null;
  const queue = [];

  // shortcut: main-thread timer; if a host throttles it while visible, move the tick into a Worker.

  function tick() {
    if (!playing) return;
    const now = drummer.now();
    const state = getState();
    const result = nextSteps(cursor, now, now + LOOKAHEAD, state.bpm, state.swing);
    cursor = result.cursor;
    for (const event of result.events) {
      const tracks = activeTracks(state.pattern, event.step);
      for (const id of tracks) drummer.play(id, event.time, event.step);
      queue.push({ time: event.time, step: event.step });
    }
  }

  function pump() {
    if (!playing) return;
    const now = drummer.now();
    while (queue.length && queue[0].time <= now) {
      const item = queue.shift();
      onStep(item.step);
    }
    frame = requestAnimationFrame(pump);
  }

  async function start() {
    if (playing) return true;
    const context = await drummer.start();
    if (!context) return false;
    cursor = { time: drummer.now() + START_DELAY, step: 0 };
    queue.length = 0;
    playing = true;
    tick();
    timer = setInterval(tick, TICK_MS);
    frame = requestAnimationFrame(pump);
    return true;
  }

  function stop() {
    if (!playing) return;
    playing = false;
    clearInterval(timer);
    timer = null;
    cancelAnimationFrame(frame);
    frame = null;
    cursor = null;
    queue.length = 0;
    onStep(-1);
  }

  return {
    start,
    stop,
    get playing() {
      return playing;
    },
  };
}
