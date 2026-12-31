/**
 * Line and word diff. Pure functions; the UI caps input size before calling.
 * Ops are { type: 'same'|'remove'|'add', a, b, text } where a/b are 0-based
 * indexes in the original/changed line arrays (null for the other side).
 */

export function splitLines(text) {
  const value = String(text ?? '');
  if (!value) return [];
  return value.replace(/\r\n?/g, '\n').split('\n');
}

export function normalizeLine(line, { ignoreWhitespace = false, ignoreCase = false } = {}) {
  let value = line;
  if (ignoreWhitespace) value = value.replace(/\s+/g, ' ').trim();
  if (ignoreCase) value = value.toLocaleLowerCase();
  return value;
}

function lcsTable(a, b) {
  const n = a.length;
  const m = b.length;
  const width = m + 1;
  const table = new Uint16Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i * width + j] = a[i] === b[j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  return table;
}

export function diffLines(aText, bText, options = {}) {
  const a = splitLines(aText);
  const b = splitLines(bText);
  const aa = a.map((line) => normalizeLine(line, options));
  const bb = b.map((line) => normalizeLine(line, options));
  const table = lcsTable(aa, bb);
  const width = bb.length + 1;
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (aa[i] === bb[j]) {
      ops.push({ type: 'same', a: i, b: j, text: a[i] });
      i += 1;
      j += 1;
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
      ops.push({ type: 'remove', a: i, b: null, text: a[i] });
      i += 1;
    } else {
      ops.push({ type: 'add', a: null, b: j, text: b[j] });
      j += 1;
    }
  }
  while (i < a.length) {
    ops.push({ type: 'remove', a: i, b: null, text: a[i] });
    i += 1;
  }
  while (j < b.length) {
    ops.push({ type: 'add', a: null, b: j, text: b[j] });
    j += 1;
  }
  return { ops, counts: counts(ops) };
}

export function counts(ops) {
  return ops.reduce(
    (result, op) => {
      result[op.type] += 1;
      return result;
    },
    { same: 0, remove: 0, add: 0 },
  );
}

/** Tokens keep whitespace so the inline view can reproduce the line. */
export function tokenizeWords(text) {
  return String(text ?? '').match(/\s+|[\p{L}\p{N}_]+|[^\s]/gu) || [];
}

export function diffWords(aText, bText, options = {}) {
  const a = tokenizeWords(aText);
  const b = tokenizeWords(bText);
  const aa = a.map((token) => normalizeLine(token, options));
  const bb = b.map((token) => normalizeLine(token, options));
  const table = lcsTable(aa, bb);
  const width = bb.length + 1;
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (aa[i] === bb[j]) {
      ops.push({ type: 'same', text: a[i] });
      i += 1;
      j += 1;
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
      ops.push({ type: 'remove', text: a[i] });
      i += 1;
    } else {
      ops.push({ type: 'add', text: b[j] });
      j += 1;
    }
  }
  while (i < a.length) ops.push({ type: 'remove', text: a[i++] });
  while (j < b.length) ops.push({ type: 'add', text: b[j++] });
  return ops;
}

/**
 * Pairs a single removed line with a single added line so the UI can show
 * word-level changes. Returns null for blocks it cannot pair.
 */
export function wordPair(ops, start, end, options = {}) {
  const block = ops.slice(start, end);
  const removes = block.filter((op) => op.type === 'remove');
  const adds = block.filter((op) => op.type === 'add');
  if (removes.length !== 1 || adds.length !== 1) return null;
  return {
    remove: diffWords(removes[0].text, adds[0].text, options).map((op) => ({ ...op, side: 'remove' })),
    add: diffWords(removes[0].text, adds[0].text, options).map((op) => ({ ...op, side: 'add' })),
  };
}

function changedIndexes(ops) {
  const indexes = [];
  ops.forEach((op, index) => {
    if (op.type !== 'same') indexes.push(index);
  });
  return indexes;
}

/** Unified diff text with `context` unchanged lines around each hunk. */
export function unified(ops, { context = 3, aLabel = 'original', bLabel = 'changed' } = {}) {
  const changed = changedIndexes(ops);
  if (!changed.length) return '';
  const ranges = [];
  for (const index of changed) {
    const start = Math.max(0, index - context);
    const end = Math.min(ops.length - 1, index + context);
    const last = ranges[ranges.length - 1];
    if (last && start <= last.end + 1) last.end = Math.max(last.end, end);
    else ranges.push({ start, end });
  }
  const lines = [`--- ${aLabel}`, `+++ ${bLabel}`];
  for (const range of ranges) {
    const slice = ops.slice(range.start, range.end + 1);
    const aBefore = ops.slice(0, range.start).filter((op) => op.type !== 'add').length;
    const bBefore = ops.slice(0, range.start).filter((op) => op.type !== 'remove').length;
    const aCount = slice.filter((op) => op.type !== 'add').length;
    const bCount = slice.filter((op) => op.type !== 'remove').length;
    lines.push(`@@ -${aBefore + 1},${aCount} +${bBefore + 1},${bCount} @@`);
    for (const op of slice) {
      lines.push(`${op.type === 'same' ? ' ' : op.type === 'remove' ? '-' : '+'}${op.text}`);
    }
  }
  return lines.join('\n');
}
