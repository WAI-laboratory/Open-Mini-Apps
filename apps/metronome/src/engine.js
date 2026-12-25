/**
 * Metronome playback loop. A 25 ms timer looks 0.1 s ahead and schedules
 * clicks on the AudioContext clock; requestAnimationFrame delivers the beat
 * markers to the screen as their time arrives.
 */

import { nextClicks } from './metronome.js';

const LOOKAHEAD = 0.1;
const START_DELAY = 0.05;
const TICK_MS = 25;

export function createEngine({ clicker, getSettings, onBeat }) {
  let playing = false;
  let cursor = null;
  let timer = null;
  let frame = null;
  const queue = [];

  // shortcut: main-thread timer; if a host throttles it while visible, move the tick into a Worker.

  function tick() {
    if (!playing) return;
    const now = clicker.now();
    const result = nextClicks(getSettings(), cursor, now, now + LOOKAHEAD);
    cursor = result.cursor;
    for (const click of result.clicks) {
      if (click.level !== 'mute') clicker.play(click.time, click.level);
      if (click.sub === 0) queue.push({ time: click.time, beat: click.beat });
    }
  }

  function pump() {
    if (!playing) return;
    const now = clicker.now();
    while (queue.length && queue[0].time <= now) {
      const item = queue.shift();
      onBeat(item.beat);
    }
    frame = requestAnimationFrame(pump);
  }

  async function start() {
    if (playing) return true;
    const context = await clicker.start();
    if (!context) return false;
    cursor = { time: clicker.now() + START_DELAY, index: 0 };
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
    onBeat(-1);
  }

  function restartBar() {
    if (!cursor) return;
    cursor = { time: cursor.time, index: 0 };
  }

  return {
    start,
    stop,
    restartBar,
    get playing() {
      return playing;
    },
  };
}
