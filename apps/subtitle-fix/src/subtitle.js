/**
 * Pure subtitle parsing, QA and repair helpers for SRT and WebVTT.
 * No DOM or browser APIs are used here so Jest can test every rule directly.
 */

export const PRESETS = {
  standard: { maxCps: 17, maxLineWidth: 42, maxLines: 2, minDurationMs: 800, maxDurationMs: 7000, minGapMs: 80 },
  relaxed: { maxCps: 15, maxLineWidth: 38, maxLines: 2, minDurationMs: 1000, maxDurationMs: 7000, minGapMs: 80 },
  fast: { maxCps: 20, maxLineWidth: 42, maxLines: 2, minDurationMs: 800, maxDurationMs: 7000, minGapMs: 80 },
};

export const RULE_ORDER = [
  'timing',
  'order',
  'overlap',
  'empty',
  'duplicate',
  'cps',
  'lineWidth',
  'lineCount',
  'short',
  'long',
  'gap',
  'markup',
];

const TIMESTAMP = /(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})[,.](\d{1,3})/;
const MARKUP_TAG = /<\/?[a-zA-Z][^>]*>|<(?:\d)[^>]*>|\{[^}]*\}/;
const WIDE_RANGES = [
  [0x1100, 0x115f],
  [0x2e80, 0xa4cf],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe10, 0xfe19],
  [0xfe30, 0xfe6f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
  [0x1f300, 0x1faff],
  [0x20000, 0x3fffd],
];
const WIDE_CLASS = '\\u1100-\\u115f\\u2e80-\\ua4cf\\uac00-\\ud7a3\\uf900-\\ufaff\\ufe10-\\ufe19\\ufe30-\\ufe6f\\uff00-\\uff60\\uffe0-\\uffe6';
const WRAP_UNITS = new RegExp(`\\s+|[${WIDE_CLASS}]|[^\\s${WIDE_CLASS}]+`, 'gu');

function isWide(cp) {
  return WIDE_RANGES.some(([lo, hi]) => cp >= lo && cp <= hi);
}

/** Parse one timestamp such as 00:01:02,500, 0:02.500 or 01:02.500 into milliseconds. */
export function parseTime(value) {
  const match = TIMESTAMP.exec(String(value ?? '').trim());
  if (!match) return null;
  const hours = match[1] === undefined ? 0 : Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const fraction = match[4];
  const millis = fraction.length === 1 ? Number(fraction) * 100 : fraction.length === 2 ? Number(fraction) * 10 : Number(fraction.slice(0, 3));
  if (![hours, minutes, seconds, millis].every(Number.isFinite)) return null;
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + millis;
}

/** Format milliseconds as HH:MM:SS,mmm (SRT) or HH:MM:SS.mmm (WebVTT). */
export function formatTime(ms, separator = ',') {
  const safe = Math.max(0, Math.round(Number(ms) || 0));
  const millis = safe % 1000;
  const totalSeconds = Math.floor(safe / 1000);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);
  const pad = (value, size = 2) => String(value).padStart(size, '0');
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}${separator}${pad(millis, 3)}`;
}

function parseTimingLine(line) {
  const arrow = String(line).indexOf('-->');
  if (arrow === -1) return null;
  const left = line.slice(0, arrow);
  const right = line.slice(arrow + 3);
  const start = parseTime(left);
  const end = parseTime(right);
  if (start === null || end === null) return null;
  return { start, end };
}

/**
 * Parse an SRT or WebVTT document. Tolerant of BOM, CRLF, VTT headers/settings,
 * NOTE/STYLE/REGION blocks, missing cue ids, and multiple cues in one block.
 * @returns {{ format: 'srt'|'vtt', cues: {start:number,end:number,text:string}[], skipped:number }}
 */
export function parseSubtitles(input) {
  const source = String(input ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const trimmed = source.trim();
  if (!trimmed) return { format: 'srt', cues: [], skipped: 0 };
  const firstLine = trimmed.split('\n').find((line) => line.trim() !== '') || '';
  const format = /^WEBVTT(?:[ \t]|$)/.test(firstLine.trim()) ? 'vtt' : 'srt';
  const blocks = source.split(/\n[ \t]*\n+/);
  const cues = [];
  let skipped = 0;
  for (const rawBlock of blocks) {
    const lines = rawBlock.split('\n');
    const first = (lines.find((line) => line.trim() !== '') || '').trim();
    if (!first) continue;
    if (format === 'vtt') {
      if (/^WEBVTT(?:[ \t]|$)/.test(first) && !lines.some((line) => line.includes('-->'))) continue;
      if (/^(NOTE|STYLE|REGION)(?:[ \t]|$)/.test(first)) continue;
    }
    const timingIndices = [];
    lines.forEach((line, index) => {
      if (line.includes('-->')) timingIndices.push(index);
    });
    if (timingIndices.length === 0) {
      skipped += 1;
      continue;
    }
    for (let k = 0; k < timingIndices.length; k += 1) {
      const timingIndex = timingIndices[k];
      const timing = parseTimingLine(lines[timingIndex]);
      if (!timing) {
        skipped += 1;
        continue;
      }
      const nextTimingIndex = timingIndices[k + 1];
      let endIndex = nextTimingIndex === undefined ? lines.length : nextTimingIndex;
      if (nextTimingIndex !== undefined && endIndex > timingIndex + 1 && /^\s*\d+\s*$/.test(lines[endIndex - 1])) {
        endIndex -= 1;
      }
      const text = lines
        .slice(timingIndex + 1, endIndex)
        .map((line) => line.replace(/[ \t]+$/g, ''))
        .join('\n')
        .replace(/^\n+|\n+$/g, '')
        .trim();
      cues.push({ start: timing.start, end: timing.end, text });
    }
  }
  return { format, cues, skipped };
}

/** Remove HTML/SRT/ASS markup and normalize ASS line breaks. */
export function stripMarkup(text) {
  return String(text ?? '')
    .replace(/<\/?[a-zA-Z][^>]*>|<(?:\d)[^>]*>|\{[^}]*\}/g, '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/\\N/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\h/g, ' ')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .trim();
}

/** True when the text contains subtitle formatting tags or ASS override blocks. */
export function hasMarkup(text) {
  return MARKUP_TAG.test(String(text ?? ''));
}

/** Visible characters, ignoring markup and line breaks (spaces inside lines still count). */
export function visibleChars(text) {
  const clean = stripMarkup(text)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join(' ');
  return Array.from(clean).length;
}

/** Approximate display columns: full-width CJK and emoji count 2, combining marks count 0. */
export function textWidth(text) {
  let width = 0;
  for (const char of String(text ?? '')) {
    const cp = char.codePointAt(0);
    if (cp === undefined) continue;
    if (/\p{Mark}/u.test(char)) continue;
    width += isWide(cp) ? 2 : 1;
  }
  return width;
}

/** Wrap one subtitle line to the given display width, preferring spaces and allowing CJK breaks. */
export function wrapLine(line, maxWidth) {
  const source = String(line ?? '').trim();
  if (!source || textWidth(source) <= maxWidth) return source ? [source] : [''];
  const units = source.match(WRAP_UNITS) || [source];
  const lines = [];
  let current = '';
  let currentWidth = 0;
  const push = () => {
    lines.push(current.replace(/\s+$/g, ''));
    current = '';
    currentWidth = 0;
  };
  const addChars = (unit) => {
    for (const char of unit) {
      const width = textWidth(char);
      if (current !== '' && currentWidth + width > maxWidth) push();
      current += char;
      currentWidth += width;
    }
  };
  for (const unit of units) {
    const isSpace = /^\s+$/.test(unit);
    const width = textWidth(unit);
    if (isSpace) {
      if (current === '') continue;
      if (currentWidth + width > maxWidth) {
        push();
      } else {
        current += unit;
        currentWidth += width;
      }
      continue;
    }
    if (current !== '' && currentWidth + width > maxWidth) push();
    if (width > maxWidth) addChars(unit);
    else {
      current += unit;
      currentWidth += width;
    }
  }
  if (current !== '' || lines.length === 0) push();
  return lines.length ? lines : [''];
}

/** Rewrap long lines and try to bring more than maxLines back down to maxLines. */
export function wrapLongLines(cues, rules = PRESETS.standard) {
  const list = Array.isArray(cues) ? cues : [];
  return list.map((cue) => {
    const text = String(cue.text ?? '');
    if (hasMarkup(text)) return { ...cue };
    const rawLines = text.split('\n');
    const maxWidth = rawLines.some((line) => textWidth(line) > rules.maxLineWidth);
    if (!maxWidth && rawLines.length <= rules.maxLines) return { ...cue };
    let wrapped = [];
    rawLines.forEach((line) => {
      wrapped.push(...wrapLine(line, rules.maxLineWidth));
    });
    if (wrapped.length > rules.maxLines) {
      const reflowed = wrapLine(wrapped.join(' '), rules.maxLineWidth);
      if (reflowed.length <= rules.maxLines) wrapped = reflowed;
    }
    return { ...cue, text: wrapped.join('\n') };
  });
}

/** Remove markup from every cue. */
export function stripAllMarkup(cues) {
  const list = Array.isArray(cues) ? cues : [];
  return list.map((cue) => ({ ...cue, text: stripMarkup(cue.text) }));
}

/** Sort by start time and repair invalid durations, overlaps, and tiny positive gaps. */
export function fixTimings(cues, rules = PRESETS.standard) {
  const list = (Array.isArray(cues) ? cues : [])
    .map((cue, index) => ({
      start: Number(cue.start),
      end: Number(cue.end),
      text: String(cue.text ?? ''),
      _order: index,
    }))
    .sort((a, b) => a.start - b.start || a._order - b._order);
  const out = [];
  let prev = null;
  for (const item of list) {
    let start = Number.isFinite(item.start) ? Math.max(0, Math.round(item.start)) : 0;
    let end = Number.isFinite(item.end) ? Math.round(item.end) : start;
    if (end <= start) end = start + rules.minDurationMs;
    if (prev) {
      if (start < prev.end) {
        const wantedPrevEnd = start - rules.minGapMs;
        if (wantedPrevEnd - prev.start >= rules.minDurationMs) {
          prev.end = wantedPrevEnd;
        } else {
          const duration = Math.max(end - start, rules.minDurationMs);
          start = prev.end + rules.minGapMs;
          end = start + duration;
        }
      } else if (start > prev.end && start - prev.end < rules.minGapMs) {
        const wantedPrevEnd = start - rules.minGapMs;
        if (wantedPrevEnd - prev.start >= rules.minDurationMs) prev.end = wantedPrevEnd;
      }
    }
    const cue = { start, end, text: item.text };
    prev = cue;
    out.push(cue);
  }
  return out;
}

/** Extend cues shorter than minDurationMs into available space before the next cue. */
export function extendShortCues(cues, rules = PRESETS.standard) {
  const list = Array.isArray(cues) ? cues : [];
  return list.map((cue, index) => {
    const start = Number(cue.start) || 0;
    const end = Number(cue.end) || 0;
    if (end - start >= rules.minDurationMs) return { ...cue };
    const next = list[index + 1];
    const limit = next ? Number(next.start) - rules.minGapMs : Infinity;
    const target = Math.min(start + rules.minDurationMs, limit);
    return { ...cue, start, end: Math.max(end, target) };
  });
}

/** Shift every cue by offsetMs, clamping at zero while keeping each cue's duration. */
export function shiftTimings(cues, offsetMs) {
  const shift = Math.round(Number(offsetMs) || 0);
  const list = Array.isArray(cues) ? cues : [];
  return list.map((cue) => {
    const start = Number(cue.start) || 0;
    const end = Number(cue.end) || 0;
    const duration = Math.max(0, end - start);
    const nextStart = Math.max(0, start + shift);
    return { ...cue, start: nextStart, end: nextStart + duration };
  });
}

/** Check all cues against the selected preset and return structured issues. */
export function analyze(cues, rules = PRESETS.standard) {
  const list = Array.isArray(cues) ? cues : [];
  const issues = [];
  let errors = 0;
  let warnings = 0;
  const add = (cueIndex, rule, severity, data = {}) => {
    issues.push({ cueIndex, rule, severity, data });
    if (severity === 'error') errors += 1;
    else warnings += 1;
  };
  let prev = null;
  for (let index = 0; index < list.length; index += 1) {
    const cue = list[index] || {};
    const start = Number(cue.start);
    const end = Number(cue.end);
    const duration = end - start;
    const text = String(cue.text ?? '');
    const invalid = !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start;
    if (invalid) add(index, 'timing', 'error');
    if (prev) {
      const prevStart = Number(prev.start);
      const prevEnd = Number(prev.end);
      if (Number.isFinite(prevStart) && start < prevStart) add(index, 'order', 'error');
      if (Number.isFinite(prevEnd) && start < prevEnd) {
        add(index, 'overlap', 'error', { ms: Math.max(0, Math.round(prevEnd - start)) });
      } else if (Number.isFinite(prevEnd) && start > prevEnd) {
        const gap = start - prevEnd;
        if (gap > 0 && gap < rules.minGapMs) add(index, 'gap', 'warning', { ms: Math.round(gap), limit: rules.minGapMs });
      }
    }
    const visible = stripMarkup(text);
    if (!visible) add(index, 'empty', 'error');
    if (!invalid && Number.isFinite(duration) && duration > 0) {
      const chars = visibleChars(text);
      const cps = chars / (duration / 1000);
      if (cps > rules.maxCps) {
        add(index, 'cps', 'warning', { cps: Math.round(cps * 10) / 10, chars, limit: rules.maxCps, durationMs: Math.round(duration) });
      }
      if (duration < rules.minDurationMs) add(index, 'short', 'warning', { ms: Math.round(duration), limit: rules.minDurationMs });
      if (duration > rules.maxDurationMs) add(index, 'long', 'warning', { ms: Math.round(duration), limit: rules.maxDurationMs });
    }
    const rawLines = text.split('\n');
    const widths = rawLines.map((line) => textWidth(stripMarkup(line)));
    const widest = widths.reduce((best, width, lineIndex) => (width > widths[best] ? lineIndex : best), 0);
    if (widths.length && widths[widest] > rules.maxLineWidth) {
      add(index, 'lineWidth', 'warning', { line: widest + 1, width: widths[widest], limit: rules.maxLineWidth });
    }
    if (rawLines.length > rules.maxLines) {
      add(index, 'lineCount', 'warning', { lines: rawLines.length, limit: rules.maxLines });
    }
    if (hasMarkup(text)) add(index, 'markup', 'warning');
    if (visible && prev) {
      const prevVisible = stripMarkup(prev.text);
      if (prevVisible && prevVisible === visible) add(index, 'duplicate', 'warning');
    }
    prev = cue;
  }
  issues.sort((a, b) => a.cueIndex - b.cueIndex || RULE_ORDER.indexOf(a.rule) - RULE_ORDER.indexOf(b.rule));
  return { issues, counts: { cues: list.length, errors, warnings } };
}

/** Apply all safe repairs, in an order that keeps text wrapping and timing consistent. */
export function fixAll(cues, rules = PRESETS.standard) {
  const cleaned = stripAllMarkup(cues);
  const nonEmpty = cleaned.filter((cue) => stripMarkup(cue.text) !== '');
  const wrapped = wrapLongLines(nonEmpty, rules);
  const timed = fixTimings(wrapped, rules);
  return extendShortCues(timed, rules);
}

/** Serialize cues as SRT or WebVTT. Cue numbers are regenerated from 1. */
export function stringifySubtitles(cues, format = 'srt') {
  const list = Array.isArray(cues) ? cues : [];
  const outputFormat = format === 'vtt' ? 'vtt' : 'srt';
  const separator = outputFormat === 'vtt' ? '.' : ',';
  const blocks = list.map((cue, index) => {
    const time = `${formatTime(cue.start, separator)} --> ${formatTime(cue.end, separator)}`;
    const text = String(cue.text ?? '').replace(/\r\n?/g, '\n').trim();
    if (outputFormat === 'vtt') return `${time}\n${text}`;
    return `${index + 1}\n${time}\n${text}`;
  });
  if (outputFormat === 'vtt') return `WEBVTT\n\n${blocks.join('\n\n')}${blocks.length ? '\n' : ''}`;
  return `${blocks.join('\n\n')}${blocks.length ? '\n' : ''}`;
}
