import {
  buildTable,
  escapeHtml,
  exportName,
  insertBlock,
  insertLink,
  insertText,
  renderInline,
  renderMarkdown,
  stats,
  toggleLinePrefix,
  wrapSelection,
} from '../../apps/markdown/src/markdown.js';

describe('Markdown rendering', () => {
  test('renders headings, paragraphs and inline formatting', () => {
    expect(renderMarkdown('# Hello\n\nWorld')).toBe('<h1>Hello</h1><p>World</p>');
    expect(renderMarkdown('## Sub ###')).toBe('<h2>Sub</h2>');
    expect(renderInline('**bold** and *em* and _em_ and ~~del~~ and `code`')).toBe(
      '<strong>bold</strong> and <em>em</em> and <em>em</em> and <del>del</del> and <code>code</code>',
    );
    expect(renderInline('__also bold__')).toBe('<strong>also bold</strong>');
    expect(renderInline('snake_case_name stays')).toBe('snake_case_name stays');
    expect(renderInline('2 * 3 * 4')).toBe('2 * 3 * 4');
  });

  test('escapes raw HTML and code spans', () => {
    expect(escapeHtml('<b>"x" & \'y\'</b>')).toBe('&lt;b&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/b&gt;');
    expect(renderMarkdown('<b>hi</b>')).toBe('<p>&lt;b&gt;hi&lt;/b&gt;</p>');
    expect(renderInline('<script>alert(1)</script>')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(renderInline('`<b>`')).toBe('<code>&lt;b&gt;</code>');
    expect(renderInline('`**x**`')).toBe('<code>**x**</code>');
  });

  test('links only safe URLs and renders images without remote loading', () => {
    expect(renderInline('[Docs](https://example.com/a?b=1&c=2)')).toBe(
      '<a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">Docs</a>',
    );
    expect(renderInline('[mail](mailto:a@example.com)')).toContain('href="mailto:a@example.com"');
    expect(renderInline('[top](#section)')).toContain('href="#section"');
    const bad = renderInline('[bad](javascript:alert(1))');
    expect(bad).not.toContain('<a');
    expect(renderInline('[bad](data:text/html,hi)')).not.toContain('<a');
    expect(renderInline('![dot](data:image/png;base64,AAAA)')).toBe('<img src="data:image/png;base64,AAAA" alt="dot">');
    expect(renderInline('![pic](https://example.com/a.png)')).toBe(
      '<a class="md-image" href="https://example.com/a.png" target="_blank" rel="noopener noreferrer">pic</a>',
    );
  });

  test('turns hard line breaks into <br>', () => {
    expect(renderInline('one  \ntwo')).toBe('one<br>\ntwo');
    expect(renderInline('one\\\ntwo')).toBe('one<br>\ntwo');
  });

  test('renders quotes, rules and fenced code', () => {
    expect(renderMarkdown('> hi **there**')).toBe('<blockquote><p>hi <strong>there</strong></p></blockquote>');
    expect(renderMarkdown('a\n\n---\n\nb')).toBe('<p>a</p><hr><p>b</p>');
    expect(renderMarkdown('```js\nconst a = 1 < 2;\n```')).toBe(
      '<pre><code class="language-js">const a = 1 &lt; 2;</code></pre>',
    );
    expect(renderMarkdown('~~~\nplain\n~~~')).toBe('<pre><code>plain</code></pre>');
  });

  test('renders unordered, ordered, task and nested lists', () => {
    expect(renderMarkdown('- one\n- two')).toBe('<ul><li>one</li><li>two</li></ul>');
    expect(renderMarkdown('1. first\n2. second')).toBe('<ol><li>first</li><li>second</li></ol>');
    expect(renderMarkdown('- [x] done\n- [ ] todo')).toBe(
      '<ul><li class="md-task"><input type="checkbox" disabled checked> <span>done</span></li>' +
        '<li class="md-task"><input type="checkbox" disabled> <span>todo</span></li></ul>',
    );
    expect(renderMarkdown('- one\n  - two\n  - three\n- four')).toBe(
      '<ul><li>one<ul><li>two</li><li>three</li></ul></li><li>four</li></ul>',
    );
  });

  test('renders GFM tables with alignment and ignores tables without a separator', () => {
    const html = renderMarkdown('| Name | Qty |\n| :--- | ---: |\n| Apple | 3 |');
    expect(html).toBe(
      '<div class="table-scroll"><table><thead><tr><th class="align-left">Name</th>' +
        '<th class="align-right">Qty</th></tr></thead><tbody><tr><td class="align-left">Apple</td>' +
        '<td class="align-right">3</td></tr></tbody></table></div>',
    );
    expect(renderMarkdown('| Name | Qty |\n| Apple | 3 |')).toBe('<p>| Name | Qty |\n| Apple | 3 |</p>');
    expect(renderMarkdown('a | b\n--- | ---\n1 | 2')).toContain('<table>');
  });
});

describe('Markdown editing helpers', () => {
  test('wraps a selection or inserts a placeholder', () => {
    expect(wrapSelection('hello world', 6, 11, '**', '**', 'text')).toEqual({
      value: 'hello **world**',
      selectionStart: 8,
      selectionEnd: 13,
    });
    expect(wrapSelection('hello', 5, 5, '**', '**', 'text')).toEqual({
      value: 'hello**text**',
      selectionStart: 7,
      selectionEnd: 11,
    });
    expect(wrapSelection('abc', -5, 99, '`', '`', 'code')).toEqual({
      value: '`abc`',
      selectionStart: 1,
      selectionEnd: 4,
    });
  });

  test('inserts plain text at the cursor', () => {
    expect(insertText('abc', 1, 1, 'XY')).toEqual({ value: 'aXYbc', selectionStart: 3, selectionEnd: 3 });
    expect(insertText('abcdef', 1, 4, '-')).toEqual({ value: 'a-ef', selectionStart: 2, selectionEnd: 2 });
  });

  test('inserts a link with the URL selected', () => {
    const withText = insertLink('see this', 4, 8, 'https://', 'link');
    expect(withText.value).toBe('see [this](https://)');
    expect(withText.value.slice(withText.selectionStart, withText.selectionEnd)).toBe('https://');
    const empty = insertLink('', 0, 0, 'https://', 'link');
    expect(empty.value).toBe('[link](https://)');
    expect(empty.value.slice(empty.selectionStart, empty.selectionEnd)).toBe('https://');
  });

  test('toggles line prefixes on and off', () => {
    expect(toggleLinePrefix('hello', 0, 0, '- ')).toEqual({
      value: '- hello',
      selectionStart: 0,
      selectionEnd: 7,
    });
    expect(toggleLinePrefix('- hello', 0, 0, '- ').value).toBe('hello');
    expect(toggleLinePrefix('* hello', 0, 0, '- ', ['* ', '+ ']).value).toBe('- hello');
    expect(toggleLinePrefix('one\ntwo', 0, 7, '> ').value).toBe('> one\n> two');
    expect(toggleLinePrefix('a\nb', 0, 3, '- ').value).toBe('- a\n- b');
    expect(toggleLinePrefix('# Title', 0, 7, '## ', ['# ', '### ']).value).toBe('## Title');
    expect(toggleLinePrefix('### Title', 0, 9, '## ', ['# ', '### ']).value).toBe('## Title');
    expect(toggleLinePrefix('## Title', 0, 8, '## ', ['# ', '### ']).value).toBe('Title');
    expect(toggleLinePrefix('a\nb', 0, 2, '- ').value).toBe('- a\nb');
    expect(toggleLinePrefix('hello world', 2, 2, '> ').value).toBe('> hello world');
    expect(toggleLinePrefix('- [ ] task', 0, 10, '- [ ] ', ['- ']).value).toBe('task');
    expect(toggleLinePrefix('- task', 0, 6, '- [ ] ', ['- ']).value).toBe('- [ ] task');
  });

  test('inserts a block with blank lines around it', () => {
    expect(insertBlock('', 0, 0, '| a |')).toEqual({ value: '| a |', selectionStart: 5, selectionEnd: 5 });
    expect(insertBlock('hello', 5, 5, '| a |')).toEqual({
      value: 'hello\n\n| a |',
      selectionStart: 12,
      selectionEnd: 12,
    });
    expect(insertBlock('hello\n', 6, 6, 'table').value).toBe('hello\n\ntable');
    expect(insertBlock('ab', 1, 1, 'X').value).toBe('a\n\nX\n\nb');
  });

  test('builds a GFM table with a header and empty body rows', () => {
    const table = buildTable(3, 2, 'Column');
    const lines = table.split('\n');
    expect(lines).toEqual(['| Column 1 | Column 2 |', '| --- | --- |', '|  |  |', '|  |  |']);
    expect(buildTable(2, 1, '열')).toBe('| 열 1 |\n| --- |\n|  |');
    expect(buildTable(99, 99).split('\n')).toHaveLength(21);
    expect(buildTable(1, 1).split('\n')).toHaveLength(3);
    expect(renderMarkdown(table)).toContain('<th>Column 1</th>');
  });

  test('counts words, characters, lines and reading time', () => {
    expect(stats('')).toEqual({ words: 0, chars: 0, lines: 0, minutes: 0 });
    expect(stats('hello world\nsecond')).toEqual({ words: 3, chars: 18, lines: 2, minutes: 1 });
    expect(stats('안녕 세상')).toEqual({ words: 2, chars: 5, lines: 1, minutes: 1 });
    const long = Array.from({ length: 201 }, () => 'word').join(' ');
    expect(stats(long).minutes).toBe(2);
  });

  test('names the exported file', () => {
    expect(exportName(new Date(2026, 11, 14, 15, 30))).toBe('notes-20261214-1530.md');
    expect(exportName(new Date(2026, 0, 2, 9, 5))).toBe('notes-20260102-0905.md');
  });
});
