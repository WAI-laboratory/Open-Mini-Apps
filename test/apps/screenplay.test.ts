import { analyzeFountain, estimatePages, parseFountain, screenplayStats } from '../../apps/screenplay/src/fountain.js';

const SAMPLE = `Title: The Coffee Shop
Credit: Written by
Author: Mina Park
Draft date: January 2027

INT. COFFEE SHOP - MORNING

Steam rises from a cup on the counter. MAYA (20s) types on her phone.

MAYA
(without looking up)
They said the script was due today?

JOHN
It is due today.

Maya looks up. John smiles.

JOHN (V.O.)
Every deadline starts with coffee.

CUT TO:

EXT. CITY STREET - DAY #2#

Maya runs through the rain with her notebook.

FADE OUT.`;

describe('Fountain parser', () => {
  test('parses title page entries and stops at the first blank line', () => {
    const result = parseFountain(SAMPLE);
    expect(result.titlePage).toEqual([
      { key: 'Title', value: 'The Coffee Shop' },
      { key: 'Credit', value: 'Written by' },
      { key: 'Author', value: 'Mina Park' },
      { key: 'Draft date', value: 'January 2027' },
    ]);
    expect(result.nodes[0]).toEqual({ type: 'scene', text: 'INT. COFFEE SHOP - MORNING', number: '' });
  });

  test('does not treat a project without a title page as title page', () => {
    const result = parseFountain('INT. ROOM - DAY\n\nAction happens.');
    expect(result.titlePage).toEqual([]);
    expect(result.nodes.map((node) => node.type)).toEqual(['scene', 'action']);
  });

  test('parses scene headings, forced scenes and scene numbers', () => {
    const result = parseFountain('int. small room - night\n\n.EXT. FORCED LOCATION\n\nEXT. STREET #12A#');
    expect(result.nodes.map((node) => [node.type, node.text, node.number])).toEqual([
      ['scene', 'INT. SMALL ROOM - NIGHT', ''],
      ['scene', 'EXT. FORCED LOCATION', ''],
      ['scene', 'EXT. STREET', '12A'],
    ]);
  });

  test('parses character cues, extensions, parentheticals and dialogue', () => {
    const result = parseFountain('JOHN (V.O.)\n(quietly)\nHello there.\nSecond line.\n\nJOHN\nAgain.');
    expect(result.nodes.map((node) => node.type)).toEqual(['character', 'parenthetical', 'dialogue', 'character', 'dialogue']);
    expect(result.nodes[0]).toMatchObject({ name: 'JOHN', extension: '(V.O.)', text: 'JOHN (V.O.)' });
    expect(result.nodes[1]).toEqual({ type: 'parenthetical', text: '(quietly)', character: 'JOHN' });
    expect(result.nodes[2]).toMatchObject({ type: 'dialogue', text: 'Hello there.\nSecond line.', character: 'JOHN' });
    expect(result.nodes[4]).toMatchObject({ type: 'dialogue', text: 'Again.', character: 'JOHN' });
  });

  test('supports forced characters and dual dialogue markers', () => {
    const result = parseFountain('@maya\nhello.\n\nJOHN^\nHi.');
    expect(result.nodes[0]).toMatchObject({ type: 'character', name: 'maya', text: '@maya', forced: true });
    expect(result.nodes[2]).toMatchObject({ type: 'character', name: 'JOHN', text: 'JOHN' });
  });

  test('does not treat an uppercase action line without dialogue as a character', () => {
    const result = parseFountain('A LOUD CRASH.\n\nJOHN\nWhat was that?');
    expect(result.nodes[0]).toEqual({ type: 'action', text: 'A LOUD CRASH.' });
    expect(result.nodes[1]).toMatchObject({ type: 'character', name: 'JOHN' });
  });

  test('parses transitions, forced transitions and centered text', () => {
    const result = parseFountain('CUT TO:\n\n> SMASH TO:\n\n> THE END <\n\nFADE OUT.');
    expect(result.nodes.map((node) => [node.type, node.text])).toEqual([
      ['transition', 'CUT TO:'],
      ['transition', 'SMASH TO:'],
      ['centered', 'THE END'],
      ['transition', 'FADE OUT.'],
    ]);
  });

  test('strips inline notes and skips boneyards, sections, synopses and page breaks', () => {
    const result = parseFountain('INT. ROOM - DAY\n\nShe waves. [[a note]]\n\n/* a long\nboneyard comment */\n\n# Act One\n\n= Synopsis here\n\n===\n\nHe leaves.');
    expect(result.nodes.map((node) => [node.type, node.text])).toEqual([
      ['scene', 'INT. ROOM - DAY'],
      ['action', 'She waves.'],
      ['action', 'He leaves.'],
    ]);
  });

  test('treats multi-line action block as one action node', () => {
    const result = parseFountain('First action line.\nSecond action line.\n\nJOHN\nHi.');
    expect(result.nodes[0]).toEqual({ type: 'action', text: 'First action line.\nSecond action line.' });
  });
});

describe('Fountain stats and estimates', () => {
  test('counts scenes, words and cast sorted by dialogue words', () => {
    const result = analyzeFountain(SAMPLE);
    expect(result.stats.scenes).toBe(2);
    expect(result.stats.characters.map((person) => [person.name, person.words])).toEqual([
      ['JOHN', 9],
      ['MAYA', 7],
    ]);
    expect(result.stats.characterCount).toBe(2);
    expect(result.stats.dialogueWords).toBe(16);
    expect(result.stats.actionWords).toBeGreaterThan(15);
    expect(result.stats.totalWords).toBe(result.stats.actionWords + result.stats.dialogueWords);
  });

  test('merges duplicate character names case-insensitively', () => {
    const { nodes } = parseFountain('JOHN\nHello.\n\nJOHN\nAgain.\n\n@john\nHey.');
    const stats = screenplayStats(nodes);
    expect(stats.characterCount).toBe(1);
    expect(stats.characters[0].words).toBe(3);
  });

  test('estimatePages handles empty input and grows with content', () => {
    expect(estimatePages([])).toEqual({ lines: 0, pages: 0, minutes: 0 });
    const short = estimatePages(parseFountain('INT. ROOM - DAY\n\nHe sits.').nodes);
    expect(short.pages).toBeGreaterThan(0);
    const longSource = 'INT. ROOM - DAY\n\n' + Array.from({ length: 12 }, (_, i) => `Action line ${i} fills the page with words.`).join(' ');
    const long = estimatePages(parseFountain(longSource).nodes);
    expect(long.pages).toBeGreaterThan(short.pages);
    expect(long.minutes).toBe(long.pages);
  });

  test('estimatePages rounds to tenths and has a minimum page estimate', () => {
    const one = estimatePages(parseFountain('JOHN\nHi.').nodes);
    expect(one.pages).toBe(0.1);
    expect(one.minutes).toBe(0.1);
    const sample = analyzeFountain(SAMPLE);
    expect(sample.estimate.pages).toBeGreaterThanOrEqual(0.5);
    expect(sample.estimate.lines).toBeGreaterThan(20);
  });
});
