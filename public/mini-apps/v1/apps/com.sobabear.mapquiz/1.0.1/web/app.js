import { createI18n, h, header, host, openSheet, render } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  buildMap,
  countryView,
  isTargetCountry,
  needsRing,
  ringRadius,
} from './map.js';
import {
  ALL_CONTINENTS,
  CONTINENTS,
  MISSED_CAP,
  MODES,
  ROUND_LENGTH,
  answer,
  cleanRound,
  countryName,
  nextMissed,
  startRound,
} from './quiz.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');
const lang = t.locale === 'ko' ? 'ko' : 'en';
const root = document.getElementById('app');
const SVG_NS = 'http://www.w3.org/2000/svg';

const CONTINENT_OPTIONS = [ALL_CONTINENTS, ...CONTINENTS];
const CONTINENT_KEYS = {
  all: 'continentAll',
  Africa: 'continentAfrica',
  Asia: 'continentAsia',
  Europe: 'continentEurope',
  'North America': 'continentNorthAmerica',
  'South America': 'continentSouthAmerica',
  Oceania: 'continentOceania',
};

async function fetchJson(file) {
  const response = await fetch(new URL(file, document.baseURI), { cache: 'force-cache' });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${file}`);
  return response.json();
}

const [geojson, capitals] = await Promise.all([fetchJson('data/countries.json'), fetchJson('data/capitals.json')]);
const map = buildMap(geojson);
const countryByIso = new Map(map.countries.filter((country) => country.iso).map((country) => [country.iso, country]));
const store = await openStore({ schema: 1, keys: ['round', 'best', 'missed', 'settings'] });

async function readStore(key) {
  try {
    return await store.get(key);
  } catch {
    return undefined;
  }
}

function persist(key, value) {
  return Promise.resolve(store.set(key, value)).catch(() => {});
}

function remove(key) {
  return Promise.resolve(store.delete(key)).catch(() => {});
}

function cleanSettings(raw) {
  const mode = raw && MODES.includes(raw.mode) ? raw.mode : 'map';
  const continent =
    raw && (raw.continent === ALL_CONTINENTS || CONTINENTS.includes(raw.continent)) ? raw.continent : ALL_CONTINENTS;
  return { mode, continent };
}

function cleanBest(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const mode of MODES) {
    for (const continent of CONTINENT_OPTIONS) {
      const key = `${mode}:${continent}`;
      const value = raw[key];
      if (Number.isInteger(value) && value >= 0 && value <= ROUND_LENGTH) out[key] = value;
    }
  }
  return out;
}

function cleanMissed(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const clean = (list) => {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const iso of list) {
      if (typeof iso !== 'string' || !Object.hasOwn(capitals, iso) || seen.has(iso)) continue;
      seen.add(iso);
      out.push(iso);
      if (out.length >= MISSED_CAP) break;
    }
    return out;
  };
  return { map: clean(source.map), capital: clean(source.capital) };
}

function makeSeed() {
  try {
    const buffer = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buffer);
    return buffer[0];
  } catch {
    return Math.floor(Math.random() * 0xffffffff);
  }
}

const continentLabel = (continent) => t(CONTINENT_KEYS[continent] || 'continentAll');
const modeLabel = (mode) => t(mode === 'capital' ? 'modeCapital' : 'modeMap');

function localizedCountryName(iso) {
  const country = countryByIso.get(iso);
  return countryName(iso, lang, country ? country.name : iso);
}

function capitalName(iso) {
  const entry = capitals[iso];
  if (!entry) return iso;
  return lang === 'ko' ? entry.ko : entry.en;
}

function choiceLabel(iso, mode) {
  return mode === 'capital' ? capitalName(iso) : localizedCountryName(iso);
}

function svgEl(name, attrs = {}) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

let settings = cleanSettings(await readStore('settings'));
let best = cleanBest(await readStore('best'));
let missed = cleanMissed(await readStore('missed'));
let round = cleanRound(await readStore('round'));
let finished = null;
let feedback = null;

if (!round) {
  round = startRound({
    countries: map.countries,
    capitals,
    mode: settings.mode,
    continent: settings.continent,
    missed: missed[settings.mode],
    seed: makeSeed(),
  });
  persist('round', round);
  persist('settings', settings);
}

const statusLine = h('p', { class: 'status-line', role: 'status', 'aria-live': 'polite' });
const stage = h('div', { class: 'stage' });
const newRoundButton = h(
  'button',
  { type: 'button', class: 'pill-button', onclick: openNewRoundSheet },
  t('newRound'),
);

render(
  root,
  header(t('title'), t('subtitle')),
  h(
    'div',
    { class: 'quiz' },
    h('div', { class: 'status-row' }, statusLine, newRoundButton),
    stage,
    h(
      'details',
      { class: 'rules' },
      h('summary', null, t('howToPlay')),
      h(
        'ul',
        null,
        h('li', null, t('ruleMap')),
        h('li', null, t('ruleCapital')),
        h('li', null, t('ruleMissed')),
        h('li', null, t('ruleRound')),
      ),
      h('p', { class: 'source' }, t('source')),
    ),
  ),
);

function currentConfig() {
  if (finished) return { mode: finished.mode, continent: finished.continent };
  if (round) return { mode: round.mode, continent: round.continent };
  return settings;
}

function renderMapCard(question) {
  const answerCountry = countryByIso.get(question.iso);
  if (!answerCountry) return;
  const view = countryView(answerCountry);
  const [vx, vy, vw, vh] = view;
  const svg = svgEl('svg', {
    class: 'map-svg',
    viewBox: `${vx} ${vy} ${vw} ${vh}`,
    role: 'img',
    'aria-label': t('mapLabel', { continent: continentLabel(round.continent) }),
    preserveAspectRatio: 'xMidYMid meet',
  });
  for (const country of map.countries) {
    let className = 'map-country is-muted';
    if (country.iso && country.iso === answerCountry.iso) className = 'map-country is-answer';
    else if (isTargetCountry(country, capitals)) className = 'map-country is-land';
    svg.append(svgEl('path', { d: country.d, class: className, 'fill-rule': 'evenodd', 'clip-rule': 'evenodd' }));
  }
  const frame = h('div', { class: 'map-frame' }, svg);
  stage.replaceChildren(h('section', { class: 'mk-card question-card map-card' }, frame));

  const mapPx = svg.getBoundingClientRect().width || 326;
  if (needsRing(answerCountry, view, mapPx)) {
    const point = answerCountry.label || [
      (answerCountry.focusBBox[0] + answerCountry.focusBBox[2]) / 2,
      (answerCountry.focusBBox[1] + answerCountry.focusBBox[3]) / 2,
    ];
    svg.append(
      svgEl('circle', {
        cx: point[0],
        cy: point[1],
        r: ringRadius(view, mapPx),
        class: 'map-answer-ring',
      }),
    );
  }
}

function renderCapitalCard(question) {
  stage.replaceChildren(
    h(
      'section',
      { class: 'mk-card question-card capital-card' },
      h('p', { class: 'prompt-label' }, t('capitalPrompt')),
      h('h2', { class: 'country-name' }, localizedCountryName(question.iso)),
    ),
  );
}

function choose(choiceIso) {
  if (!round || finished || feedback) return;
  const question = round.questions[round.index];
  if (!question || !question.choices.includes(choiceIso)) return;
  feedback = { choiceIso };
  paint();
}

function advance() {
  if (!round || !feedback) return;
  const next = answer(round, feedback.choiceIso);
  feedback = null;
  if (next.index >= next.questions.length) {
    finishRound(next);
    return;
  }
  round = next;
  persist('round', round);
  paint();
  const firstChoice = stage.querySelector('.choice');
  if (firstChoice) firstChoice.focus();
}

function finishRound(state) {
  const wrong = [...state.wrong];
  const correctIsos = state.questions.map((question) => question.iso).filter((iso) => !wrong.includes(iso));
  const { mode, continent, score } = state;
  missed = { ...missed, [mode]: nextMissed(missed[mode], wrong, correctIsos) };
  const key = `${mode}:${continent}`;
  const previousBest = best[key];
  const newBest = previousBest === undefined || score > previousBest;
  if (newBest) best = { ...best, [key]: score };
  finished = {
    mode,
    continent,
    score,
    total: state.questions.length,
    wrong,
    newBest,
    best: best[key],
  };
  round = null;
  settings = cleanSettings({ mode, continent });
  persist('missed', missed);
  persist('best', best);
  persist('settings', settings);
  remove('round');
  paint();
}

function renderResult() {
  const { mode, continent, score, total, wrong, newBest, best: bestScore } = finished;
  const wrongList = wrong.length
    ? h(
        'ul',
        { class: 'mistake-list' },
        wrong.map((iso) =>
          h(
            'li',
            null,
            h('span', { class: 'mistake-country' }, localizedCountryName(iso)),
            h('span', { class: 'mistake-arrow', 'aria-hidden': 'true' }, '→'),
            h('span', { class: 'mistake-capital' }, capitalName(iso)),
          ),
        ),
      )
    : h('p', { class: 'no-mistakes' }, t('noMistakes'));
  stage.replaceChildren(
    h(
      'section',
      { class: 'mk-card result-card' },
      h('h2', null, t('roundComplete')),
      h('p', { class: 'result-score' }, `${score} / ${total}`),
      h(
        'p',
        { class: `result-best${newBest ? ' is-new' : ''}` },
        t(newBest ? 'bestNew' : 'best', { best: bestScore, total }),
      ),
      h('h3', null, t('mistakes')),
      wrongList,
      h(
        'button',
        { type: 'button', class: 'mk-button block', onclick: () => beginRound(mode, continent) },
        t('playAgain'),
      ),
    ),
  );
}

function renderQuestion() {
  const question = round.questions[round.index];
  if (!question) return;
  if (round.mode === 'capital') renderCapitalCard(question);
  else renderMapCard(question);

  const choices = h('div', { class: 'choices', role: 'group', 'aria-label': t('choicesLabel') });
  const answered = Boolean(feedback);
  for (const choiceIso of question.choices) {
    const label = choiceLabel(choiceIso, round.mode);
    const isCorrect = answered && choiceIso === question.iso;
    const isWrong = answered && feedback.choiceIso === choiceIso && choiceIso !== question.iso;
    const className = `choice${isCorrect ? ' is-correct' : ''}${isWrong ? ' is-wrong' : ''}`;
    const ariaLabel = isCorrect
      ? `${label}, ${t('correctTag')}`
      : isWrong
        ? `${label}, ${t('wrongTag')}`
        : label;
    const mark = isCorrect ? '✓' : isWrong ? '✗' : '';
    choices.append(
      h(
        'button',
        {
          type: 'button',
          class: className,
          disabled: answered,
          'aria-label': ariaLabel,
          onclick: () => choose(choiceIso),
        },
        mark ? h('span', { class: 'choice-mark', 'aria-hidden': 'true' }, mark) : null,
        h('span', { class: 'choice-label' }, label),
      ),
    );
  }
  stage.append(choices);

  if (feedback) {
    const correct = feedback.choiceIso === question.iso;
    const answerLabel = choiceLabel(question.iso, round.mode);
    const note = h(
      'p',
      { class: `answer-note ${correct ? 'is-correct' : 'is-wrong'}`, role: 'status', 'aria-live': 'polite' },
      correct ? t('correctFeedback') : t('wrongFeedback', { answer: answerLabel }),
    );
    const nextButton = h('button', { type: 'button', class: 'mk-button block next-button', onclick: advance }, t('next'));
    stage.append(note, nextButton);
    requestAnimationFrame(() => nextButton.focus());
  }
}

function paint() {
  const config = currentConfig();
  const progress = finished
    ? `${finished.score} / ${finished.total}`
    : round
      ? `${round.index + 1} / ${round.questions.length}`
      : '';
  statusLine.textContent = `${modeLabel(config.mode)} · ${continentLabel(config.continent)} · ${progress}`;
  if (finished) {
    renderResult();
    return;
  }
  if (round) renderQuestion();
}

async function beginRound(mode, continent) {
  settings = cleanSettings({ mode, continent });
  round = startRound({
    countries: map.countries,
    capitals,
    mode: settings.mode,
    continent: settings.continent,
    missed: missed[settings.mode],
    seed: makeSeed(),
  });
  feedback = null;
  finished = null;
  persist('settings', settings);
  persist('round', round);
  paint();
  const firstChoice = stage.querySelector('.choice');
  if (firstChoice) firstChoice.focus();
}

async function openNewRoundSheet() {
  const current = currentConfig();
  let draftMode = current.mode;
  const inProgress = Boolean(round) && !finished && round.index > 0;
  const modeRow = h('div', { class: 'mk-segments', role: 'tablist', 'aria-label': t('mode') });
  for (const mode of MODES) {
    const button = h(
      'button',
      {
        type: 'button',
        role: 'tab',
        'aria-selected': mode === draftMode ? 'true' : 'false',
        onclick: () => {
          draftMode = mode;
          for (const child of modeRow.children) {
            child.setAttribute('aria-selected', child.dataset.mode === mode ? 'true' : 'false');
          }
        },
      },
      t(mode === 'map' ? 'modeMap' : 'modeCapital'),
    );
    button.dataset.mode = mode;
    modeRow.append(button);
  }
  const continentSelect = h(
    'select',
    { class: 'mk-select', 'aria-label': t('continent') },
    CONTINENT_OPTIONS.map((option) =>
      h('option', { value: option, selected: option === current.continent }, continentLabel(option)),
    ),
  );
  continentSelect.value = current.continent;

  const result = await openSheet({
    title: t('newRound'),
    cancel: t('cancel'),
    confirm: t('start'),
    body: h(
      'div',
      { class: 'new-round-body' },
      h('div', { class: 'mk-field' }, h('span', null, t('mode')), modeRow),
      h('label', { class: 'mk-field' }, h('span', null, t('continent')), continentSelect),
      inProgress ? h('p', { class: 'mk-note' }, t('replace')) : null,
    ),
    onConfirm: () => ({ mode: draftMode, continent: continentSelect.value }),
  });
  if (!result) return;
  await beginRound(result.mode, result.continent);
}

paint();
host.ready();
