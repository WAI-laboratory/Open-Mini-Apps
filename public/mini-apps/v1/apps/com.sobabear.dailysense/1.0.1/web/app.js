import { copyText, createI18n, h, header, host, render, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import {
  CHALLENGE_EMOJI,
  MAX_TOTAL,
  cleanHistory,
  cleanSettings,
  colorScore,
  countScore,
  cssHsl,
  dailyPlan,
  formatShareCard,
  halfScore,
  nextReminderAt,
  recordResult,
  streakInfo,
  tierFor,
  timeScore,
  utcDateKey,
} from './daily.js';
import { STRINGS } from './strings.js';

const CH_KEYS = { time: 'chTime', half: 'chHalf', color: 'chColor', count: 'chCount' };
const HINT_KEYS = { time: 'chTimeHint', half: 'chHalfHint', color: 'chColorHint', count: 'chCountHint' };
const REMINDER_ID = 'daily-sense-reminder';
const COLOR_MEMORIZE_MS = 2300;
const DOTS_MEMORIZE_MS = 1600;

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const todayKey = utcDateKey();
const plan = dailyPlan(todayKey);
const store = await openStore({ schema: 1, keys: ['history', 'settings'] });
let history = cleanHistory(await store.get('history'));
let settings = cleanSettings(await store.get('settings'));

let view = 'home';
let attempt = null;
let timers = [];
let lastImproved = false;

const root = document.getElementById('app');

function nativeBridge() {
  return typeof window !== 'undefined' ? window.SnapnoteMiniApp : undefined;
}

function can(operation) {
  return Boolean(nativeBridge()?.capabilities?.includes(operation));
}

function clearTimers() {
  for (const id of timers) clearTimeout(id);
  timers = [];
}

function later(fn, ms) {
  const id = setTimeout(() => {
    timers = timers.filter((timer) => timer !== id);
    fn();
  }, ms);
  timers.push(id);
}

function buzz(style) {
  try {
    const native = nativeBridge();
    if (native?.capabilities?.includes('haptics.play')) {
      const result = native.haptics.play({ style });
      if (result && typeof result.catch === 'function') result.catch(() => {});
    } else if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(style === 'success' ? 24 : 8);
    }
  } catch {
    // Haptics are a nice extra, never a failure.
  }
}

function formatDay(dateKey, options = { month: 'short', day: 'numeric' }) {
  try {
    return new Intl.DateTimeFormat(t.locale, { ...options, timeZone: 'UTC' }).format(new Date(`${dateKey}T12:00:00Z`));
  } catch {
    return dateKey;
  }
}

function dateLabel() {
  return formatDay(todayKey, { weekday: 'long', month: 'long', day: 'numeric' });
}

function streakText(days) {
  return days === 1 ? t('streakOne') : t('streakMany', { n: days });
}

function saveHistory() {
  store.set('history', history).catch(() => {});
}

function saveSettings() {
  store.set('settings', settings).catch(() => {});
}

async function syncReminder() {
  const native = nativeBridge();
  if (!native?.capabilities?.includes('notifications.schedule')) return false;
  try {
    if (!settings.reminderEnabled) {
      await native.notifications.cancel({ id: REMINDER_ID });
      return true;
    }
    const [hour, minute] = settings.reminderTime.split(':').map(Number);
    const result = await native.notifications.schedule({
      id: REMINDER_ID,
      title: t('reminderTitle'),
      body: t('reminderBody'),
      at: nextReminderAt(Date.now(), hour, minute),
      repeat: 'daily',
    });
    return result?.status === 'ok';
  } catch {
    return false;
  }
}

// ------------------------------------------------------------ home

function drawHome() {
  const today = history[todayKey];
  const streak = streakInfo(history, todayKey);
  const bestTotal = Object.values(history).reduce((max, entry) => Math.max(max, entry.total), 0);
  const recent = Object.keys(history).sort().reverse().slice(0, 7);
  const canRemind = can('notifications.schedule');

  const hero = h(
    'section',
    { class: 'mk-card ds-hero' },
    h(
      'div',
      { class: 'ds-date-row' },
      h('span', { class: 'ds-date' }, dateLabel()),
      h('span', { class: 'ds-date-utc' }, t('dateSuffix')),
    ),
    h(
      'div',
      { class: 'ds-stats' },
      h('div', { class: 'ds-stat' }, h('span', { class: 'ds-stat-label' }, t('streak')), h('strong', null, streakText(streak.current)), h('span', { class: 'ds-stat-sub' }, streak.best > streak.current ? t('streakBest', { best: streakText(streak.best) }) : t('streakPersonalBest'))),
      h('div', { class: 'ds-stat' }, h('span', { class: 'ds-stat-label' }, t('best')), h('strong', null, t('bestValue', { total: bestTotal })), h('span', { class: 'ds-stat-sub' }, t('playedDays', { n: Object.keys(history).length }))),
    ),
    h(
      'div',
      { class: 'ds-chips' },
      plan.map((challenge) => h('span', { class: 'ds-chip' }, `${CHALLENGE_EMOJI[challenge.id]} ${t(CH_KEYS[challenge.id])}`)),
    ),
    today
      ? h(
          'div',
          { class: 'ds-today' },
          h('span', { class: 'ds-today-emojis' }, plan.map((challenge) => tierFor(today.scores[challenge.id] ?? 0).emoji).join(' ')),
          h('span', { class: 'ds-today-total' }, t('todayBest', { total: today.total })),
        )
      : null,
    h(
      'button',
      {
        type: 'button',
        class: 'mk-button block ds-primary',
        onclick: () => startAttempt(),
      },
      today ? t('playAgain') : t('playToday'),
    ),
  );

  const reminderOn = settings.reminderEnabled;
  const reminderSwitch = h(
    'button',
    {
      type: 'button',
      class: 'ds-switch',
      'aria-pressed': reminderOn ? 'true' : 'false',
      onclick: async () => {
        if (!canRemind) {
          toast(t('reminderUnsupported'));
          return;
        }
        settings = { ...settings, reminderEnabled: !settings.reminderEnabled };
        saveSettings();
        const ok = await syncReminder();
        if (!ok && settings.reminderEnabled) {
          settings = { ...settings, reminderEnabled: false };
          saveSettings();
          toast(t('reminderFailed'));
        }
        draw();
      },
    },
    reminderOn ? t('reminderOn') : t('reminderOff'),
  );

  const reminderCard = h(
    'section',
    { class: 'mk-card ds-reminder' },
    h(
      'div',
      { class: 'ds-reminder-row' },
      h('div', { class: 'ds-reminder-text' }, h('strong', null, t('reminder')), canRemind ? null : h('span', { class: 'ds-reminder-sub' }, t('reminderUnsupported'))),
      reminderSwitch,
    ),
    reminderOn && canRemind
      ? h(
          'label',
          { class: 'ds-time-field' },
          h('span', null, t('reminderTime')),
          h('input', {
            type: 'time',
            value: settings.reminderTime,
            onchange: async (event) => {
              const value = event.target.value;
              if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return;
              settings = { ...settings, reminderTime: value };
              saveSettings();
              const ok = await syncReminder();
              if (!ok) toast(t('reminderFailed'));
            },
          }),
        )
      : null,
  );

  const historyCard = h(
    'section',
    { class: 'mk-section ds-history' },
    h('h2', null, t('historyTitle')),
    recent.length
      ? h(
          'div',
          { class: 'mk-card ds-history-card' },
          recent.map((dateKey) => {
            const entry = history[dateKey];
            return h(
              'div',
              { class: 'ds-history-row' },
              h('span', { class: 'ds-history-date' }, formatDay(dateKey)),
              h('span', { class: 'ds-history-total' }, t('historyRow', { total: entry.total })),
            );
          }),
        )
      : h('div', { class: 'mk-card ds-empty' }, t('historyEmpty')),
  );

  render(
    root,
    header(t('title'), t('subtitle')),
    hero,
    reminderCard,
    historyCard,
    h('p', { class: 'mk-note ds-how' }, `${t('howTitle')} — ${t('howBody')}`),
  );
}

function startAttempt() {
  attempt = { index: 0, scores: {}, phase: 'ready', detail: '', reveal: null, startedAt: 0, guess: null };
  view = 'play';
  draw();
}

// ------------------------------------------------------------ play

function drawPlay() {
  clearTimers();
  const challenge = plan[attempt.index];
  const progress = h(
    'div',
    {
      class: 'ds-progress',
      role: 'progressbar',
      'aria-valuemin': 0,
      'aria-valuemax': plan.length,
      'aria-valuenow': attempt.index + 1,
      'aria-label': t('stepOf', { n: attempt.index + 1, total: plan.length }),
    },
    plan.map((item, index) => h('span', { class: `ds-progress-seg${index < attempt.index ? ' done' : ''}${index === attempt.index ? ' active' : ''}` })),
  );

  const submit = (score, detail, reveal = null) => {
    attempt.scores[challenge.id] = score;
    attempt.phase = 'result';
    attempt.detail = detail;
    attempt.reveal = reveal;
    buzz(score >= 70 ? 'success' : 'light');
    drawPlay();
  };

  const stage = h('div', { class: 'ds-stage' });
  if (attempt.phase === 'result') {
    drawResult(stage, challenge);
  } else {
    buildStage(stage, challenge, submit);
  }

  render(
    root,
    header(t('title'), t('subtitle')),
    h(
      'div',
      { class: 'ds-play-top' },
      progress,
      h(
        'button',
        {
          type: 'button',
          class: 'ds-exit',
          'aria-label': t('exitLabel'),
          onclick: () => {
            attempt = null;
            view = 'home';
            draw();
          },
        },
        t('exit'),
      ),
    ),
    h(
      'section',
      { class: 'mk-card ds-play-card' },
      h(
        'div',
        { class: 'ds-play-head' },
        h('span', { class: 'ds-play-count' }, t('stepOf', { n: attempt.index + 1, total: plan.length })),
        h('h2', null, `${CHALLENGE_EMOJI[challenge.id]} ${t(CH_KEYS[challenge.id])}`),
        attempt.phase === 'result' ? null : h('p', { class: 'ds-hint' }, t(HINT_KEYS[challenge.id])),
      ),
      stage,
    ),
  );
}

function buildStage(stage, challenge, submit) {
  switch (challenge.id) {
    case 'time':
      buildTime(stage, challenge, submit);
      break;
    case 'half':
      buildHalf(stage, challenge, submit);
      break;
    case 'color':
      buildColor(stage, challenge, submit);
      break;
    case 'count':
      buildCount(stage, challenge, submit);
      break;
    default:
      break;
  }
}

function buildTime(stage, challenge, submit) {
  if (attempt.phase === 'ready') {
    stage.append(
      h(
        'button',
        {
          type: 'button',
          class: 'ds-big-btn ds-time-btn',
          onclick: () => {
            attempt.startedAt = performance.now();
            attempt.phase = 'run';
            drawPlay();
          },
        },
        t('timeStart'),
      ),
    );
    return;
  }
  stage.append(
    h(
      'button',
      {
        type: 'button',
        class: 'ds-big-btn ds-time-btn running',
        onclick: () => {
          const elapsed = Math.max(0, performance.now() - attempt.startedAt);
          const score = timeScore(elapsed, challenge.targetMs);
          submit(score, t('timeResult', { target: (challenge.targetMs / 1000).toFixed(1), elapsed: (elapsed / 1000).toFixed(1) }));
        },
      },
      t('timeStop'),
    ),
    h('p', { class: 'ds-stage-note' }, t('timeRunning')),
  );
}

function buildHalf(stage, challenge, submit) {
  const initial = Math.round((challenge.startPos ?? 0.25) * 1000);
  const range = h('input', {
    type: 'range',
    class: 'ds-range ds-half-range',
    min: 0,
    max: 1000,
    step: 1,
    value: initial,
    'aria-label': t('chHalf'),
  });
  stage.append(
    h('div', { class: 'ds-half-wrap' }, range, h('div', { class: 'ds-half-edge', 'aria-hidden': 'true' }, h('span', null, '◀'), h('span', null, '▶'))),
    h(
      'button',
      {
        type: 'button',
        class: 'mk-button block ds-primary',
        onclick: () => {
          const position = Number(range.value) / 1000;
          const score = halfScore(position);
          const off = (Math.abs(position - 0.5) * 100).toFixed(1);
          submit(score, t('halfResult', { off }));
        },
      },
      t('halfLock'),
    ),
  );
}

function sliderRow({ label, key, min, max, step = 1, value, cls = '', onInput }) {
  const valueNode = h('span', { class: 'ds-slider-value' }, String(value));
  const input = h('input', {
    type: 'range',
    class: `ds-range ${cls}`,
    min,
    max,
    step,
    value,
    'aria-label': label,
    oninput: (event) => {
      const next = Number(event.target.value);
      valueNode.textContent = String(next);
      onInput(next);
    },
  });
  return {
    row: h(
      'label',
      { class: 'ds-slider-row' },
      h('span', { class: 'ds-slider-head' }, h('span', null, label), valueNode),
      input,
    ),
    input,
  };
}

function buildColor(stage, challenge, submit) {
  if (attempt.phase === 'ready') {
    stage.append(
      h('p', { class: 'ds-stage-note' }, t('colorMemorize')),
      h('div', { class: 'ds-color-memorize', style: `background:${cssHsl(challenge.target)}` }),
      h('div', { class: 'ds-timer', 'aria-hidden': 'true' }, h('span', { style: `animation-duration:${COLOR_MEMORIZE_MS}ms` })),
    );
    later(() => {
      if (attempt && attempt.phase === 'ready' && plan[attempt.index]?.id === 'color') {
        attempt.phase = 'input';
        attempt.guess = { ...challenge.start };
        drawPlay();
      }
    }, COLOR_MEMORIZE_MS);
    return;
  }

  if (!attempt.guess) attempt.guess = { ...challenge.start };
  const guess = attempt.guess;
  const preview = h('div', { class: 'ds-color-preview', style: `background:${cssHsl(guess)}`, 'aria-label': t('colorGuess') });
  const hueRow = sliderRow({ label: t('colorHue'), key: 'h', min: 0, max: 360, value: guess.h, cls: 'ds-hue', onInput: (value) => { guess.h = value; paint(); } });
  const satRow = sliderRow({ label: t('colorSat'), key: 's', min: 0, max: 100, value: guess.s, onInput: (value) => { guess.s = value; paint(); } });
  const lightRow = sliderRow({ label: t('colorLight'), key: 'l', min: 0, max: 100, value: guess.l, cls: 'ds-light', onInput: (value) => { guess.l = value; paint(); } });
  const paint = () => {
    preview.style.background = cssHsl(guess);
    satRow.input.style.background = `linear-gradient(90deg, hsl(${guess.h} 0% ${guess.l}%), hsl(${guess.h} 100% ${guess.l}%)) center / 100% 12px no-repeat`;
    lightRow.input.style.background = `linear-gradient(90deg, #050505, hsl(${guess.h} ${guess.s}% 50%), #ffffff) center / 100% 12px no-repeat`;
  };
  paint();
  stage.append(
    preview,
    hueRow.row,
    satRow.row,
    lightRow.row,
    h(
      'button',
      {
        type: 'button',
        class: 'mk-button block ds-primary',
        onclick: () => {
          const chosen = { ...guess };
          const score = colorScore(chosen, challenge.target);
          const reveal = h(
            'div',
            { class: 'ds-color-reveal' },
            h('div', { class: 'ds-reveal-col' }, h('span', null, t('colorTarget')), h('div', { class: 'ds-swatch', style: `background:${cssHsl(challenge.target)}` })),
            h('div', { class: 'ds-reveal-col' }, h('span', null, t('colorGuess')), h('div', { class: 'ds-swatch', style: `background:${cssHsl(chosen)}` })),
          );
          submit(score, t('colorResult'), reveal);
        },
      },
      t('colorLock'),
    ),
  );
}

function buildCount(stage, challenge, submit) {
  if (attempt.phase === 'ready') {
    stage.append(
      h(
        'button',
        {
          type: 'button',
          class: 'mk-button block ds-primary',
          onclick: () => {
            attempt.phase = 'memorize';
            drawPlay();
          },
        },
        t('countShow'),
      ),
    );
    return;
  }

  if (attempt.phase === 'memorize') {
    stage.append(
      h('p', { class: 'ds-stage-note' }, t('countMemorize')),
      h(
        'div',
        { class: 'ds-dots', 'aria-hidden': 'true' },
        challenge.dots.map((dot) => h('span', { class: 'ds-dot', style: `left:${dot.x * 100}%;top:${dot.y * 100}%` })),
      ),
      h('div', { class: 'ds-timer', 'aria-hidden': 'true' }, h('span', { style: `animation-duration:${DOTS_MEMORIZE_MS}ms` })),
    );
    later(() => {
      if (attempt && attempt.phase === 'memorize' && plan[attempt.index]?.id === 'count') {
        attempt.phase = 'input';
        attempt.guess = 50;
        drawPlay();
      }
    }, DOTS_MEMORIZE_MS);
    return;
  }

  const initial = Number.isFinite(attempt.guess) ? attempt.guess : 50;
  attempt.guess = initial;
  const valueNode = h('strong', { class: 'ds-count-value' }, String(initial));
  const range = h('input', {
    type: 'range',
    class: 'ds-range ds-count-range',
    min: 10,
    max: 140,
    step: 1,
    value: initial,
    'aria-label': t('countAsk'),
    oninput: (event) => {
      attempt.guess = Number(event.target.value);
      valueNode.textContent = String(attempt.guess);
    },
  });
  const stepBy = (delta) => {
    attempt.guess = Math.max(10, Math.min(140, (attempt.guess ?? initial) + delta));
    range.value = String(attempt.guess);
    valueNode.textContent = String(attempt.guess);
  };
  stage.append(
    h('p', { class: 'ds-stage-note' }, t('countAsk')),
    valueNode,
    range,
    h(
      'div',
      { class: 'ds-count-steps' },
      [[-50, '-50'], [-10, '−10'], [-1, '−1'], [1, '+1'], [10, '+10'], [50, '+50']].map(([delta, label]) =>
        h('button', { type: 'button', class: 'ds-step-btn', onclick: () => stepBy(delta) }, label),
      ),
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'mk-button block ds-primary',
        onclick: () => {
          const guess = Number.isFinite(attempt.guess) ? attempt.guess : initial;
          submit(countScore(guess, challenge.actual), t('countResult', { actual: challenge.actual }));
        },
      },
      t('countLock'),
    ),
  );
}

function drawResult(stage, challenge) {
  const score = attempt.scores[challenge.id] ?? 0;
  const tier = tierFor(score);
  const isLast = attempt.index === plan.length - 1;
  stage.append(
    h(
      'div',
      { class: 'ds-result' },
      h('div', { class: 'ds-result-score' }, h('span', { class: 'ds-result-num' }, String(score)), h('span', { class: 'ds-result-max' }, '/100')),
      h('p', { class: 'ds-result-emoji', 'aria-hidden': 'true' }, tier.emoji),
      h('p', { class: 'ds-result-feedback' }, t(tier.key)),
      attempt.detail ? h('p', { class: 'ds-stage-note' }, attempt.detail) : null,
      attempt.reveal || null,
      h(
        'button',
        {
          type: 'button',
          class: 'mk-button block ds-primary',
          onclick: () => {
            if (isLast) {
              finishAttempt();
              return;
            }
            attempt.index += 1;
            attempt.phase = 'ready';
            attempt.detail = '';
            attempt.reveal = null;
            attempt.startedAt = 0;
            attempt.guess = null;
            drawPlay();
          },
        },
        isLast ? t('seeResults') : t('next'),
      ),
    ),
  );
}

function finishAttempt() {
  const recorded = recordResult(history, todayKey, attempt.scores, Date.now());
  history = recorded.history;
  lastImproved = recorded.improved;
  saveHistory();
  buzz('success');
  attempt = null;
  view = 'done';
  draw();
}

// ------------------------------------------------------------ done

async function shareToday() {
  const entry = history[todayKey];
  if (!entry) return;
  const streak = streakInfo(history, todayKey).current;
  const card = formatShareCard({ dateKey: todayKey, entry, streak });
  const url = `${String(host.platformOrigin || 'https://sobabear.com').replace(/\/$/, '')}/mini-apps/daily-sense`;
  const text = `${card}\n${url}`;
  const native = nativeBridge();
  if (native?.capabilities?.includes('share.compose')) {
    try {
      const result = await native.share.compose({ text });
      if (result && (result.status === 'ok' || result.status === 'cancelled')) return;
    } catch {
      // fall through to the web paths
    }
  }
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ text });
      return;
    } catch (error) {
      if (error && error.name === 'AbortError') return;
    }
  }
  const ok = await copyText(text);
  toast(ok ? t('copied') : t('copyFailed'));
}

function drawDone() {
  const entry = history[todayKey];
  if (!entry) {
    view = 'home';
    drawHome();
    return;
  }
  const streak = streakInfo(history, todayKey);
  const average = Math.round(entry.total / plan.length);
  const tier = tierFor(average);

  const rows = plan.map((challenge) => {
    const score = entry.scores[challenge.id] ?? 0;
    const itemTier = tierFor(score);
    return h(
      'div',
      { class: 'ds-score-row' },
      h('span', { class: 'ds-score-emoji', 'aria-hidden': 'true' }, CHALLENGE_EMOJI[challenge.id]),
      h('span', { class: 'ds-score-name' }, t(CH_KEYS[challenge.id])),
      h('span', { class: 'ds-score-bar', 'aria-hidden': 'true' }, h('span', { style: `width:${score}%` })),
      h('span', { class: 'ds-score-num' }, String(score)),
      h('span', { class: 'ds-score-tier', 'aria-hidden': 'true' }, itemTier.emoji),
    );
  });

  const shareLine = formatShareCard({ dateKey: todayKey, entry, streak: streak.current });

  render(
    root,
    header(t('title'), t('subtitle')),
    h(
      'section',
      { class: 'mk-card ds-done' },
      h('span', { class: 'ds-done-kicker' }, t('resultTitle')),
      h(
        'div',
        { class: 'ds-done-total' },
        h('strong', null, String(entry.total)),
        h('span', null, `/${MAX_TOTAL}`),
        h('span', { class: 'ds-done-tier', 'aria-hidden': 'true' }, tier.emoji),
      ),
      h('div', { class: 'ds-score-list' }, rows),
      lastImproved ? h('p', { class: 'ds-new-best' }, t('newBest')) : null,
      h('pre', { class: 'ds-share-preview' }, shareLine),
    ),
    h(
      'div',
      { class: 'ds-actions' },
      h('button', { type: 'button', class: 'mk-button block ds-primary', onclick: () => shareToday() }, t('share')),
      h('button', { type: 'button', class: 'mk-button secondary block', onclick: () => startAttempt() }, t('playAgain2')),
      h('button', { type: 'button', class: 'mk-button secondary block', onclick: () => { view = 'home'; draw(); } }, t('home')),
    ),
    h('p', { class: 'mk-note ds-how' }, t('streakFooter', { current: streakText(streak.current), best: streakText(streak.best) })),
  );
}

// ------------------------------------------------------------ boot

function draw() {
  clearTimers();
  if (view === 'play') {
    drawPlay();
    return;
  }
  if (view === 'done') {
    drawDone();
    return;
  }
  drawHome();
}

draw();
host.ready();

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && utcDateKey() !== todayKey) {
    location.reload();
  }
});

window.addEventListener('pagehide', () => {
  clearTimers();
});
