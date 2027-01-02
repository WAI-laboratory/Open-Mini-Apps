/**
 * Pure Fountain screenplay parser, layout node builder and estimator.
 * No DOM or browser APIs are used here so Jest can test the parser directly.
 */

const SCENE_PREFIX = /^(?:INT|EXT|EST|INT\.?\/EXT|I\/E)\.?\s+/i;
const CHARACTER_RE = /^[A-Z0-9][A-Z0-9 .'()\-]*$/;

function stripInlineNotes(line) {
  return String(line ?? '').replace(/\[\[[^\]]*\]\]/g, '').replace(/\s+$/g, '');
}

function isTransition(text) {
  if (text.startsWith('>')) return !text.endsWith('<');
  if (!/[A-Z]/.test(text)) return false;
  if (/[a-z]/.test(text)) return false;
  if (text.length > 45) return false;
  return /TO:$/.test(text) || /^FADE (?:IN|OUT|TO BLACK)\.?$/.test(text);
}

function isSceneHeading(text) {
  if (text.startsWith('.') && !text.startsWith('..') && text.length > 1 && !/\s/.test(text[1])) return true;
  return SCENE_PREFIX.test(text);
}

function isCharacterCue(text) {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('@')) return trimmed.length > 1;
  const withoutCaret = trimmed.endsWith('^') ? trimmed.slice(0, -1).trim() : trimmed;
  if (!withoutCaret || withoutCaret.length > 45) return false;
  if (!/[A-Z]/.test(withoutCaret)) return false;
  if (/[a-z]/.test(withoutCaret)) return false;
  if (/^(?:INT|EXT|EST|INT\.?\/EXT|I\/E)\.?\s+/i.test(withoutCaret)) return false;
  if (withoutCaret.startsWith('.') || withoutCaret.startsWith('#') || withoutCaret.startsWith('=') || withoutCaret.startsWith('>') || withoutCaret.startsWith('!')) return false;
  if (isTransition(withoutCaret)) return false;
  return CHARACTER_RE.test(withoutCaret);
}

function parseCharacter(raw) {
  let text = raw.trim();
  if (text.endsWith('^')) text = text.slice(0, -1).trim();
  let forced = false;
  if (text.startsWith('@')) {
    forced = true;
    text = text.slice(1).trim();
  }
  const extMatch = /^(.*?)\s*(\([^()]*\))\s*$/.exec(text);
  const name = (extMatch ? extMatch[1] : text).trim();
  const extension = extMatch ? extMatch[2] : '';
  return { type: 'character', text: raw.trim().replace(/\^$/, '').trim(), name: name || text, extension, forced };
}

const TITLE_PAGE_KEYS = new Set(['title', 'credit', 'author', 'authors', 'source', 'draft date', 'contact', 'copyright', 'notes']);

function parseTitlePage(lines) {
  let first = 0;
  while (first < lines.length && lines[first].trim() === '') first += 1;
  const firstMatch = first < lines.length ? /^([A-Za-z][A-Za-z0-9 .-]*):[ \t]*(.*)$/.exec(lines[first]) : null;
  if (!firstMatch || !TITLE_PAGE_KEYS.has(firstMatch[1].trim().toLowerCase())) {
    return { titlePage: [], startIndex: 0 };
  }
  const titlePage = [];
  let index = first;
  while (index < lines.length) {
    const line = lines[index];
    if (line.trim() === '') {
      index += 1;
      break;
    }
    const match = /^([A-Za-z][A-Za-z0-9 .-]*):[ \t]*(.*)$/.exec(line);
    if (!match) break;
    titlePage.push({ key: match[1].trim(), value: match[2].trim() });
    index += 1;
  }
  return { titlePage, startIndex: index };
}

function parseSceneHeading(raw) {
  let text = raw.trim();
  if (text.startsWith('.') && !text.startsWith('..') && !SCENE_PREFIX.test(text)) text = text.slice(1).trim();
  let number = '';
  const numberMatch = /#\s*([^#]+?)\s*#\s*$/.exec(text);
  if (numberMatch) {
    number = numberMatch[1].trim();
    text = text.slice(0, numberMatch.index).trim();
  }
  return { type: 'scene', text: text.toUpperCase(), number };
}

/** Parse a Fountain document into title page entries and ordered layout nodes. */
export function parseFountain(source) {
  const raw = String(source ?? '').replace(/\r\n?/g, '\n');
  const lines = raw.split('\n');
  const { titlePage, startIndex } = parseTitlePage(lines);
  const nodes = [];
  let index = startIndex;
  while (index < lines.length) {
    let line = lines[index];
    let trimmed = stripInlineNotes(line).trim();
    if (!trimmed) {
      index += 1;
      continue;
    }
    if (trimmed.startsWith('/*')) {
      while (index < lines.length && !lines[index].includes('*/')) index += 1;
      index += 1;
      continue;
    }
    if (/^=+$/.test(trimmed)) {
      index += 1;
      continue;
    }
    if (trimmed.startsWith('#')) {
      index += 1;
      continue;
    }
    if (trimmed.startsWith('=')) {
      index += 1;
      continue;
    }
    if (trimmed.startsWith('>') && trimmed.endsWith('<')) {
      nodes.push({ type: 'centered', text: trimmed.slice(1, -1).trim() });
      index += 1;
      continue;
    }
    if (trimmed.startsWith('>')) {
      nodes.push({ type: 'transition', text: trimmed.slice(1).trim() });
      index += 1;
      continue;
    }
    if (isSceneHeading(trimmed)) {
      nodes.push(parseSceneHeading(trimmed));
      index += 1;
      continue;
    }
    if (isTransition(trimmed)) {
      nodes.push({ type: 'transition', text: trimmed });
      index += 1;
      continue;
    }
    if (isCharacterCue(trimmed)) {
      const next = index + 1 < lines.length ? stripInlineNotes(lines[index + 1]).trim() : '';
      if (next) {
        const character = parseCharacter(trimmed);
        nodes.push(character);
        index += 1;
        let dialogueBuffer = [];
        const flushDialogue = () => {
          if (!dialogueBuffer.length) return;
          nodes.push({ type: 'dialogue', text: dialogueBuffer.join('\n'), character: character.name });
          dialogueBuffer = [];
        };
        while (index < lines.length) {
          const nextLine = stripInlineNotes(lines[index]);
          const nextTrimmed = nextLine.trim();
          if (!nextTrimmed) break;
          if (/^\(.*\)$/.test(nextTrimmed)) {
            flushDialogue();
            nodes.push({ type: 'parenthetical', text: nextTrimmed, character: character.name });
            index += 1;
            continue;
          }
          dialogueBuffer.push(nextLine.trim());
          index += 1;
        }
        flushDialogue();
        continue;
      }
    }
    const actionLines = [];
    while (index < lines.length) {
      const actionLine = stripInlineNotes(lines[index]);
      const actionTrimmed = actionLine.trim();
      if (!actionTrimmed) break;
      if (/^=+$/.test(actionTrimmed)) break;
      if (actionTrimmed.startsWith('/*')) break;
      actionLines.push(actionLine.trim());
      index += 1;
    }
    if (actionLines.length) nodes.push({ type: 'action', text: actionLines.join('\n') });
    else index += 1;
  }
  return { titlePage, nodes };
}

function countWords(text) {
  const trimmed = String(text ?? '').trim();
  return trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
}

/** Scene count, word counts and cast word totals for parsed nodes. */
export function screenplayStats(nodes) {
  const list = Array.isArray(nodes) ? nodes : [];
  let scenes = 0;
  let actionWords = 0;
  let dialogueWords = 0;
  const cast = new Map();
  for (const node of list) {
    if (node.type === 'scene') scenes += 1;
    else if (node.type === 'action') actionWords += countWords(node.text);
    else if (node.type === 'character') {
      const key = String(node.name || '').toUpperCase();
      if (!cast.has(key)) cast.set(key, { name: node.name || '', words: 0 });
    } else if (node.type === 'dialogue') {
      const words = countWords(node.text);
      dialogueWords += words;
      const key = String(node.character || '').toUpperCase();
      if (key) {
        if (!cast.has(key)) cast.set(key, { name: node.character || '', words: 0 });
        cast.get(key).words += words;
      }
    }
  }
  const characters = [...cast.values()].sort((a, b) => b.words - a.words || a.name.localeCompare(b.name));
  return {
    scenes,
    actionWords,
    dialogueWords,
    totalWords: actionWords + dialogueWords,
    characters,
    characterCount: characters.length,
  };
}

function wrappedLines(text, width) {
  return String(text ?? '')
    .split('\n')
    .reduce((total, line) => {
      const length = Math.max(1, line.trim().length);
      return total + Math.max(1, Math.ceil(length / width));
    }, 0);
}

/**
 * Estimate screenplay length: 55 lines per page, with standard-width wraps
 * for action, dialogue and parentheticals. Screen time uses 1 page ≈ 1 minute.
 */
export function estimatePages(nodes) {
  const list = Array.isArray(nodes) ? nodes : [];
  let lines = 0;
  for (const node of list) {
    if (node.type === 'scene') lines += 2;
    else if (node.type === 'action') lines += wrappedLines(node.text, 60) + 1;
    else if (node.type === 'character') lines += 1;
    else if (node.type === 'parenthetical') lines += wrappedLines(node.text, 30);
    else if (node.type === 'dialogue') lines += wrappedLines(node.text, 35) + 1;
    else if (node.type === 'transition') lines += 2;
    else if (node.type === 'centered') lines += wrappedLines(node.text, 45) + 1;
  }
  if (!lines) return { lines: 0, pages: 0, minutes: 0 };
  const pages = Math.max(0.1, Math.round((lines / 55) * 10) / 10);
  return { lines, pages, minutes: pages };
}

/** Parse, measure and return everything the UI needs in one call. */
export function analyzeFountain(source) {
  const parsed = parseFountain(source);
  return {
    ...parsed,
    stats: screenplayStats(parsed.nodes),
    estimate: estimatePages(parsed.nodes),
  };
}
