import { createI18n, h, header, host, render, segments, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { createClicker } from './audio.js';
import { createEngine } from './engine.js';
import {
  BEATS_MAX, BEATS_MIN, BPM_MAX, BPM_MIN, SUBDIVISIONS,
  cleanSettings, cycleLevel, tapTempo,
} from './metronome.js';
import { STRINGS } from './strings.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const store = await openStore({ schema: 1, keys: ['settings'] });
let settings = cleanSettings(await store.get('settings'));
let taps = [];
let activeBeat = -1;
let starting = false;
let awake = false;
let wakeLock = null;
let howtoOpen = false;

const clicker = createClicker();
const root = document.getElementById('app');
const LEVEL_KEYS = { accent: 'levelAccent', normal: 'levelNormal', mute: 'levelMute' };
// A stepper button disables itself at its limit; focus moves to its partner instead of being lost.
const PARTNER_KEYS = { faster: 'slower', slower: 'faster', more: 'fewer', fewer: 'more' };

let bpmValueNode = null;
let playButtonNode = null;
let beatNodes = [];

function saveSettings() {
  store.set('settings', settings).catch(() => {});
}

function announceBpm() {
  const live = document.getElementById('bpm-live');
  if (live) live.textContent = `${settings.bpm} BPM`;
}

function setAwake(on) {
  const want = Boolean(on);
  awake = want;
  try {
    const native = window.SnapnoteMiniApp;
    if (native?.capabilities?.includes('screen.keepAwake')) {
      const result = native.screen.keepAwake({ enabled: want });
      if (result && typeof result.catch === 'function') result.catch(() => {});
      return;
    }
  } catch {
    // The host may not offer keep-awake; fall through to the web fallback.
  }
  try {
    if (want) {
      const request = navigator.wakeLock?.request('screen');
      if (request && typeof request.then === 'function') {
        request
          .then((sentinel) => {
            if (awake) {
              wakeLock = sentinel;
            } else if (sentinel && typeof sentinel.release === 'function') {
              const result = sentinel.release();
              if (result && typeof result.catch === 'function') result.catch(() => {});
            }
          })
          .catch(() => {});
      }
    } else if (wakeLock) {
      const sentinel = wakeLock;
      wakeLock = null;
      const result = sentinel.release();
      if (result && typeof result.catch === 'function') result.catch(() => {});
    }
  } catch {
    // Wake lock is best effort.
  }
}

function updatePlayButton() {
  if (!playButtonNode) return;
  playButtonNode.textContent = engine.playing ? t('stop') : t('start');
  playButtonNode.classList.toggle('playing', engine.playing);
}

function updateActiveBeat() {
  beatNodes.forEach((node, index) => {
    if (index === activeBeat) {
      node.classList.remove('active');
      void node.offsetWidth;
      node.classList.add('active');
    } else {
      node.classList.remove('active');
    }
  });
}

function onBeat(beat) {
  if (beat < 0) {
    activeBeat = -1;
    setAwake(false);
    updatePlayButton();
    updateActiveBeat();
    return;
  }
  activeBeat = beat;
  updateActiveBeat();
}

const engine = createEngine({
  clicker,
  getSettings: () => settings,
  onBeat,
});

function adjustBpm(delta) {
  settings = cleanSettings({ ...settings, bpm: settings.bpm + delta });
  announceBpm();
  saveSettings();
  draw();
}

function changeBeats(delta) {
  settings = cleanSettings({ ...settings, beats: settings.beats + delta });
  engine.restartBar();
  saveSettings();
  draw();
}

function tap() {
  const result = tapTempo([...taps, performance.now()]);
  taps = result.taps;
  if (result.bpm === null) return;
  settings = cleanSettings({ ...settings, bpm: result.bpm });
  announceBpm();
  saveSettings();
  draw();
}

async function togglePlay() {
  if (starting) return;
  if (engine.playing) {
    engine.stop();
    return;
  }
  starting = true;
  try {
    const ok = await engine.start();
    if (!ok) {
      toast(t('noAudio'));
      return;
    }
    setAwake(true);
    updatePlayButton();
  } finally {
    starting = false;
  }
}

function draw() {
  const focusKey = document.activeElement?.dataset?.key;
  bpmValueNode = null;
  playButtonNode = null;
  beatNodes = [];

  const bpmValue = h('span', { class: 'bpm-value' }, String(settings.bpm));
  bpmValueNode = bpmValue;

  const slider = h('input', {
    class: 'tempo-slider',
    type: 'range',
    min: BPM_MIN,
    max: BPM_MAX,
    step: 1,
    value: settings.bpm,
    'data-key': 'slider',
    'aria-label': t('tempo'),
    oninput: (event) => {
      settings = cleanSettings({ ...settings, bpm: Number(event.target.value) });
      if (bpmValueNode) bpmValueNode.textContent = String(settings.bpm);
    },
    onchange: (event) => {
      settings = cleanSettings({ ...settings, bpm: Number(event.target.value) });
      announceBpm();
      saveSettings();
      draw();
    },
  });

  const playButton = h(
    'button',
    {
      type: 'button',
      class: `mk-button block play-button${engine.playing ? ' playing' : ''}`,
      'data-key': 'play',
      onclick: togglePlay,
    },
    engine.playing ? t('stop') : t('start'),
  );
  playButtonNode = playButton;

  const beatButtons = Array.from({ length: settings.beats }, (_, index) => {
    const level = settings.accents[index];
    const button = h(
      'button',
      {
        type: 'button',
        class: `beat-dot level-${level}${index === activeBeat ? ' active' : ''}`,
        'data-key': `beat-${index}`,
        'aria-label': t('beatLabel', { n: index + 1, level: t(LEVEL_KEYS[level]) }),
        onclick: () => {
          const accents = settings.accents.map((value, position) =>
            position === index ? cycleLevel(value) : value,
          );
          settings = cleanSettings({ ...settings, accents });
          saveSettings();
          draw();
        },
      },
      h('span', { class: 'dot', 'aria-hidden': 'true' }),
    );
    beatNodes.push(button);
    return button;
  });

  const subdivisionRow = segments(
    SUBDIVISIONS.map((value) => ({ id: value, label: String(value) })),
    settings.subdivision,
    (id) => {
      settings = cleanSettings({ ...settings, subdivision: Number(id) });
      engine.restartBar();
      saveSettings();
      draw();
    },
    t('clicksPerBeat'),
  );
  subdivisionRow.querySelectorAll('button').forEach((button, index) => {
    button.setAttribute('aria-label', t(`sub${SUBDIVISIONS[index]}`));
    button.setAttribute('data-key', `sub-${SUBDIVISIONS[index]}`);
  });

  render(
    root,
    header(t('title'), t('subtitle')),
    h(
      'section',
      { class: 'mk-card tempo-card' },
      h('h2', { class: 'card-title' }, t('tempo')),
      h('div', { class: 'bpm-display' }, bpmValue, h('span', { class: 'bpm-unit' }, 'BPM')),
      h(
        'div',
        { class: 'tempo-row' },
        h(
          'button',
          {
            type: 'button',
            class: 'round-button',
            'data-key': 'slower',
            'aria-label': t('slower'),
            disabled: settings.bpm <= BPM_MIN,
            onclick: () => adjustBpm(-1),
          },
          '−',
        ),
        slider,
        h(
          'button',
          {
            type: 'button',
            class: 'round-button',
            'data-key': 'faster',
            'aria-label': t('faster'),
            disabled: settings.bpm >= BPM_MAX,
            onclick: () => adjustBpm(1),
          },
          '+',
        ),
      ),
      h(
        'button',
        { type: 'button', class: 'mk-button secondary block tap-button', 'data-key': 'tap', onclick: tap },
        t('tap'),
      ),
      h('p', { class: 'tap-hint' }, t('tapHint')),
    ),
    playButton,
    h(
      'section',
      { class: 'mk-card beats-card' },
      h('h2', { class: 'card-title' }, t('beats')),
      h('div', { class: 'beats-row' }, beatButtons),
    ),
    h(
      'section',
      { class: 'mk-card beats-settings-card' },
      h(
        'div',
        { class: 'setting-row' },
        h('span', { class: 'setting-label' }, t('beatsPerBar')),
        h(
          'div',
          { class: 'stepper' },
          h(
            'button',
            {
              type: 'button',
              class: 'round-button small',
              'data-key': 'fewer',
              'aria-label': t('fewerBeats'),
              disabled: settings.beats <= BEATS_MIN,
              onclick: () => changeBeats(-1),
            },
            '−',
          ),
          h('span', { class: 'stepper-value' }, String(settings.beats)),
          h(
            'button',
            {
              type: 'button',
              class: 'round-button small',
              'data-key': 'more',
              'aria-label': t('moreBeats'),
              disabled: settings.beats >= BEATS_MAX,
              onclick: () => changeBeats(1),
            },
            '+',
          ),
        ),
      ),
      h(
        'div',
        { class: 'setting-block' },
        h('span', { class: 'setting-label' }, t('clicksPerBeat')),
        subdivisionRow,
      ),
    ),
    h(
      'details',
      {
        class: 'mk-card howto-card',
        open: howtoOpen,
        ontoggle: (event) => {
          howtoOpen = event.target.open;
        },
      },
      h('summary', null, t('howTo')),
      h('p', null, t('howTo1')),
      h('p', null, t('howTo2')),
      h('p', null, t('howTo3')),
      h('p', null, t('howTo4')),
    ),
  );
  const target = root.querySelector(`[data-key="${focusKey}"]`);
  const focusable = target?.disabled ? root.querySelector(`[data-key="${PARTNER_KEYS[focusKey]}"]`) : target;
  focusable?.focus({ preventScroll: true });
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) engine.stop();
});
const native = window.SnapnoteMiniApp;
if (native?.on) native.on('pause', () => engine.stop());

draw();
host.ready();
