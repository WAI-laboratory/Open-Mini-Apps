/**
 * Markdown rendering and editing helpers for Markdown Editor. Pure functions
 * with no DOM, so the parser and the toolbar math are unit-tested
 * (test/apps/markdown.test.ts). The renderer escapes every raw HTML character
 * and allows only http(s), mailto and # links, so its HTML is safe to place in
 * the preview.
 */

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ESCAPES[character]);
}

function safeUrl(url) {
  const value = String(url || '').trim();
  if (!value || /[\u0000-\u001f]/.test(value)) return '';
  if (/^(https?:|mailto:)/i.test(value) || value.startsWith('#')) return value;
  return '';
}

/** Renders inline Markdown to safe HTML. Input HTML is shown as text. */
export function renderInline(source) {
  let text = String(source ?? '').replace(/\u0000/g, '');
  const stash = [];
  const keep = (html) => {
    stash.push(html);
    return `\u0000${stash.length - 1}\u0000`;
  };

  // Inline code keeps its contents verbatim.
  text = text.replace(/`([^`\n]+)`/g, (_, code) => keep(`<code>${escapeHtml(code)}</code>`));
  // Everything else is escaped before any markup is generated.
  text = escapeHtml(text);

  text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (match, alt, url) => {
    const safe = safeUrl(url) || (/^data:image\//i.test(url) ? url : '');
    if (!safe) return match;
    if (/^data:image\//i.test(safe)) return keep(`<img src="${safe}" alt="${alt}">`);
    return `<a class="md-image" href="${safe}" target="_blank" rel="noopener noreferrer">${alt || safe}</a>`;
  });
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label, url) => {
    const safe = safeUrl(url);
    if (!safe) return match;
    return `<a href="${safe}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });

  text = text.replace(/\*\*(?=\S)([^*\n]*?\S)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/__(?=\S)([^_\n]*?\S)__/g, '<strong>$1</strong>');
  text = text.replace(/~~(?=\S)([^~\n]*?\S)~~/g, '<del>$1</del>');
  text = text.replace(/\*(?=\S)([^*\n]*?\S)\*/g, '<em>$1</em>');
  text = text.replace(/(^|[^\w])_(?=\S)([^_\n]*?\S)_(?=$|[^\w])/g, '$1<em>$2</em>');

  text = text.replace(/ {2,}\n/g, '<br>\n').replace(/\\\n/g, '<br>\n');
  return text.replace(/\u0000(\d+)\u0000/g, (_, index) => stash[Number(index)] || '');
}

const FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([A-Za-z0-9_+#.-]*)\s*$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const HR = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

function splitTableRow(line) {
  let text = String(line).trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|')) text = text.slice(0, -1);
  return text
    .replace(/\\\|/g, '\u0001')
    .split('|')
    .map((cell) => cell.replace(/\u0001/g, '|').trim());
}

function tableAlignments(line) {
  if (!line || !line.includes('-')) return null;
  const cells = splitTableRow(line);
  if (!cells.length) return null;
  const aligns = [];
  for (const cell of cells) {
    if (!/^:?-{3,}:?$/.test(cell)) return null;
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    aligns.push(left && right ? 'center' : right ? 'right' : left ? 'left' : '');
  }
  return aligns;
}

function cellHtml(tag, text, align) {
  const className = align ? ` class="align-${align}"` : '';
  return `<${tag}${className}>${renderInline(text)}</${tag}>`;
}

function renderTable(headerLine, aligns, rows) {
  const header = splitTableRow(headerLine);
  const head = header.map((cell, index) => cellHtml('th', cell, aligns[index])).join('');
  const body = rows
    .map((row) => {
      const cells = header.map((_, index) => cellHtml('td', row[index] || '', aligns[index])).join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');
  return `<div class="table-scroll"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

function parseListItems(lines, start) {
  const items = [];
  let index = start;
  while (index < lines.length) {
    const line = lines[index];
    const match = LIST_ITEM.exec(line);
    if (match) {
      items.push({
        indent: match[1].replace(/\t/g, '  ').length,
        ordered: /\d/.test(match[2]),
        content: match[3],
      });
      index += 1;
      continue;
    }
    if (line.trim() === '') break;
    if (/^\s{2,}\S/.test(line) && items.length) {
      items[items.length - 1].content += `\n${line.trim()}`;
      index += 1;
      continue;
    }
    break;
  }
  return { items, next: index };
}

function buildListTree(items) {
  const root = [];
  const stack = [{ indent: -1, children: root }];
  for (const item of items) {
    while (stack.length > 1 && item.indent <= stack[stack.length - 1].indent) stack.pop();
    const node = { ordered: item.ordered, content: item.content, children: [] };
    stack[stack.length - 1].children.push(node);
    stack.push({ indent: item.indent, children: node.children });
  }
  return root;
}

function renderListNodes(nodes) {
  let html = '';
  let index = 0;
  while (index < nodes.length) {
    const ordered = nodes[index].ordered;
    let group = '';
    while (index < nodes.length && nodes[index].ordered === ordered) {
      const node = nodes[index];
      const nested = node.children.length ? renderListNodes(node.children) : '';
      const task = /^\[([ xX])\]\s+([\s\S]*)$/.exec(node.content);
      if (task) {
        const checked = task[1].toLowerCase() === 'x' ? ' checked' : '';
        group += `<li class="md-task"><input type="checkbox" disabled${checked}> <span>${renderInline(task[2])}</span>${nested}</li>`;
      } else {
        group += `<li>${renderInline(node.content)}${nested}</li>`;
      }
      index += 1;
    }
    html += ordered ? `<ol>${group}</ol>` : `<ul>${group}</ul>`;
  }
  return html;
}

function isBlockStart(lines, index) {
  const line = lines[index];
  if (line === undefined) return true;
  if (FENCE.test(line) || HEADING.test(line) || HR.test(line) || QUOTE.test(line) || LIST_ITEM.test(line)) {
    return true;
  }
  if (line.includes('|')) {
    const aligns = tableAlignments(lines[index + 1] || '');
    if (aligns && splitTableRow(line).length === aligns.length) return true;
  }
  return false;
}

/** Renders a Markdown document to safe HTML. */
export function renderMarkdown(source) {
  const lines = String(source ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n');
  let html = '';
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (line.trim() === '') {
      index += 1;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const marker = fence[1].includes('`') ? '`' : '~';
      const closing = new RegExp(`^\\s{0,3}\\${marker}{${fence[1].length},}\\s*$`);
      const language = fence[2];
      const body = [];
      index += 1;
      while (index < lines.length) {
        if (closing.test(lines[index])) {
          index += 1;
          break;
        }
        body.push(lines[index]);
        index += 1;
      }
      const className = language ? ` class="language-${language}"` : '';
      html += `<pre><code${className}>${escapeHtml(body.join('\n'))}</code></pre>`;
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      const level = heading[1].length;
      html += `<h${level}>${renderInline(heading[2])}</h${level}>`;
      index += 1;
      continue;
    }

    if (HR.test(line)) {
      html += '<hr>';
      index += 1;
      continue;
    }

    if (QUOTE.test(line)) {
      const body = [];
      while (index < lines.length && QUOTE.test(lines[index])) {
        body.push(QUOTE.exec(lines[index])[1]);
        index += 1;
      }
      html += `<blockquote>${renderMarkdown(body.join('\n'))}</blockquote>`;
      continue;
    }

    if (LIST_ITEM.test(line)) {
      const { items, next } = parseListItems(lines, index);
      html += renderListNodes(buildListTree(items));
      index = next;
      continue;
    }

    if (line.includes('|')) {
      const aligns = tableAlignments(lines[index + 1] || '');
      if (aligns && splitTableRow(line).length === aligns.length) {
        const rows = [];
        index += 2;
        while (index < lines.length && lines[index].trim() !== '' && lines[index].includes('|')) {
          rows.push(splitTableRow(lines[index]));
          index += 1;
        }
        html += renderTable(line, aligns, rows);
        continue;
      }
    }

    const paragraph = [];
    while (index < lines.length && lines[index].trim() !== '' && !(paragraph.length > 0 && isBlockStart(lines, index))) {
      paragraph.push(lines[index]);
      index += 1;
    }
    html += `<p>${renderInline(paragraph.join('\n'))}</p>`;
  }
  return html;
}

// MARK: - Editing helpers

const clampIndex = (value, length) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.min(length, Math.max(0, Math.round(number)));
};

/** Wraps the selection (or inserts `placeholder`) with `before` and `after`. */
export function wrapSelection(value, start, end, before, after = before, placeholder = '') {
  const text = String(value ?? '');
  const from = clampIndex(start, text.length);
  const to = Math.max(from, clampIndex(end, text.length));
  const selected = text.slice(from, to);
  const middle = selected || placeholder;
  const next = text.slice(0, from) + before + middle + after + text.slice(to);
  const innerStart = from + before.length;
  return { value: next, selectionStart: innerStart, selectionEnd: innerStart + middle.length };
}

/** Inserts `text` in place of the selection and puts the caret after it. */
export function insertText(value, start, end, text) {
  const source = String(value ?? '');
  const from = clampIndex(start, source.length);
  const to = Math.max(from, clampIndex(end, source.length));
  const inserted = String(text ?? '');
  return {
    value: source.slice(0, from) + inserted + source.slice(to),
    selectionStart: from + inserted.length,
    selectionEnd: from + inserted.length,
  };
}

/** Turns `[label](url)` with the URL selected so it can be typed over. */
export function insertLink(value, start, end, defaultUrl = 'https://', fallbackText = 'link') {
  const text = String(value ?? '');
  const from = clampIndex(start, text.length);
  const to = Math.max(from, clampIndex(end, text.length));
  const label = text.slice(from, to) || fallbackText;
  const insertion = `[${label}](${defaultUrl})`;
  const next = text.slice(0, from) + insertion + text.slice(to);
  const urlStart = from + label.length + 3;
  return { value: next, selectionStart: urlStart, selectionEnd: urlStart + defaultUrl.length };
}

/**
 * Adds or removes a prefix on every line the selection touches.
 * If all lines already start with `prefix`, it is removed; if they start with
 * one of `alternatives` (longest match first), that is replaced by `prefix`;
 * otherwise `prefix` is added.
 */
export function toggleLinePrefix(value, start, end, prefix, alternatives = []) {
  const text = String(value ?? '');
  const from = clampIndex(start, text.length);
  const to = Math.max(from, clampIndex(end, text.length));
  const lineStart = text.lastIndexOf('\n', from - 1) + 1;
  let lineEnd = text.indexOf('\n', to);
  if (lineEnd === -1) lineEnd = text.length;
  if (to > from && text[to - 1] === '\n') lineEnd = to - 1;
  const block = text.slice(lineStart, lineEnd);
  const lines = block.split('\n');
  const choices = [prefix, ...alternatives].slice().sort((a, b) => b.length - a.length);
  const matching = (line) => choices.find((candidate) => line.startsWith(candidate)) || '';
  let nextLines;
  if (lines.every((line) => line.startsWith(prefix))) {
    nextLines = lines.map((line) => line.slice(prefix.length));
  } else if (lines.every((line) => line.trim() === '' || matching(line))) {
    nextLines = lines.map((line) => {
      if (line.trim() === '') return line;
      const found = matching(line);
      return found ? prefix + line.slice(found.length) : prefix + line;
    });
  } else {
    nextLines = lines.map((line) => prefix + line);
  }
  const nextBlock = nextLines.join('\n');
  return {
    value: text.slice(0, lineStart) + nextBlock + text.slice(lineEnd),
    selectionStart: lineStart,
    selectionEnd: lineStart + nextBlock.length,
  };
}

/** Inserts a block (such as a table) on its own lines and puts the caret after it. */
export function insertBlock(value, start, end, block) {
  const text = String(value ?? '');
  const from = clampIndex(start, text.length);
  const to = Math.max(from, clampIndex(end, text.length));
  const before = text.slice(0, from);
  const after = text.slice(to);
  const lead = before ? (before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n') : '';
  const trail = after ? (after.startsWith('\n') ? '\n' : '\n\n') : '';
  const insertion = `${lead}${block}${trail}`;
  return {
    value: before + insertion + after,
    selectionStart: from + lead.length + block.length,
    selectionEnd: from + lead.length + block.length,
  };
}

/** A GFM table with a header row and `rows - 1` empty body rows. */
export function buildTable(rows = 3, cols = 3, headerPrefix = 'Column') {
  const rowCount = Math.min(20, Math.max(2, Math.round(Number(rows) || 2)));
  const colCount = Math.min(10, Math.max(1, Math.round(Number(cols) || 1)));
  const header = `| ${Array.from({ length: colCount }, (_, index) => `${headerPrefix} ${index + 1}`).join(' | ')} |`;
  const divider = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`;
  const body = Array.from({ length: rowCount - 1 }, () => `| ${Array.from({ length: colCount }, () => '').join(' | ')} |`);
  return [header, divider, ...body].join('\n');
}

/** Word, character and line counts plus a 200 words-per-minute reading time. */
export function stats(text) {
  const value = String(text ?? '');
  const characters = Array.from(value).length;
  const lines = value === '' ? 0 : value.split('\n').length;
  const trimmed = value.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const minutes = words > 0 ? Math.ceil(words / 200) : 0;
  return { words, chars: characters, lines, minutes };
}

/** "notes-20261214-1530.md" for the exported Markdown file. */
export function exportName(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
  return `notes-${stamp}.md`;
}
