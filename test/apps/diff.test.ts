import { counts, diffLines, diffWords, splitLines, unified } from '../../apps/diff/src/diff.js';

describe('Diff', () => {
  test('splits CRLF and LF', () => {
    expect(splitLines('a\r\nb\rc\nd')).toEqual(['a', 'b', 'c', 'd']);
  });

  test('line diff for a replacement', () => {
    const result = diffLines('a\nb\nc', 'a\nx\nc');
    expect(result.ops.map((op) => [op.type, op.text])).toEqual([
      ['same', 'a'],
      ['remove', 'b'],
      ['add', 'x'],
      ['same', 'c'],
    ]);
    expect(result.counts).toEqual({ same: 2, remove: 1, add: 1 });
  });

  test('identical texts have no changes', () => {
    const result = diffLines('same\ntext', 'same\ntext');
    expect(result.counts).toEqual({ same: 2, remove: 0, add: 0 });
    expect(unified(result.ops)).toBe('');
  });

  test('empty sides are all added or removed', () => {
    expect(diffLines('', 'a\nb').counts).toEqual({ same: 0, remove: 0, add: 2 });
    expect(diffLines('a\nb', '').counts).toEqual({ same: 0, remove: 2, add: 0 });
  });

  test('ignore whitespace and case', () => {
    const exact = diffLines('Hello  world', 'hello world');
    expect(exact.counts.add).toBe(1);
    const loose = diffLines('Hello  world', 'hello world', { ignoreWhitespace: true, ignoreCase: true });
    expect(loose.counts).toEqual({ same: 1, remove: 0, add: 0 });
  });

  test('unified diff has headers and hunk ranges', () => {
    const result = diffLines('one\ntwo\nthree', 'one\nTWO\nthree');
    const text = unified(result.ops, { context: 1, aLabel: 'a', bLabel: 'b' });
    expect(text).toContain('--- a');
    expect(text).toContain('+++ b');
    expect(text).toContain('@@ -1,3 +1,3 @@');
    expect(text).toContain('-two');
    expect(text).toContain('+TWO');
  });

  test('word diff preserves tokens and marks changes', () => {
    const ops = diffWords('the quick fox', 'the slow fox');
    expect(ops.map((op) => [op.type, op.text])).toEqual([
      ['same', 'the'],
      ['same', ' '],
      ['remove', 'quick'],
      ['add', 'slow'],
      ['same', ' '],
      ['same', 'fox'],
    ]);
  });

  test('unicode words diff', () => {
    const ops = diffWords('안녕 세계', '안녕하세요 세계');
    expect(ops.some((op) => op.type === 'remove')).toBe(true);
    expect(ops.some((op) => op.type === 'add')).toBe(true);
  });

  test('counts is stable for duplicate lines', () => {
    const result = diffLines('a\na\nb', 'a\nb\na');
    expect(result.counts.same + result.counts.remove + result.counts.add).toBe(result.ops.length);
    expect(counts(result.ops)).toEqual(result.counts);
  });
});
