import { parsePlot } from '../../apps/circuit-bench/src/serial-plot.js';
import { addSketch, loadLibrary } from '../../apps/circuit-bench/src/sketch-library.js';

const board = (code: string) => ({ code, parts: [{ id: 'led1', type: 'led', pin: 9, color: 'red', resistor: 220 }] });

describe('Circuit Bench saved sketches', () => {
  test('the 1.0.0 sketch moves into the list once', () => {
    const legacy = { presetId: 'custom', modified: false, ...board('void loop() {}') };
    const first = loadLibrary(null, legacy, 'My sketch');
    expect(first).toEqual([expect.objectContaining({ id: 'my-1', name: 'My sketch', code: 'void loop() {}' })]);
    expect(loadLibrary(first, legacy, 'My sketch')).toEqual(first);
    // Deleting it must not bring the old copy back.
    expect(loadLibrary([], legacy, 'My sketch')).toEqual([]);
    expect(loadLibrary(null, null, 'My sketch')).toEqual([]);
  });

  test('saving two edits of one example keeps both', () => {
    const one = addSketch([], { name: 'Blink', ...board('a') });
    const two = addSketch(one.sketches, { name: 'Blink', ...board('b') });
    expect(two.sketches.map((sketch: any) => [sketch.id, sketch.name, sketch.code])).toEqual([['my-1', 'Blink', 'a'], ['my-2', 'Blink 2', 'b']]);
  });

  test('broken entries are dropped', () => {
    const list = [{ id: 'my-3', name: '', ...board('x') }, { id: 'my-3', ...board('y') }, { id: 'nope', ...board('z') }, null];
    expect(loadLibrary(list, null, 'My sketch').map((sketch: any) => [sketch.id, sketch.name])).toEqual([['my-3', 'My sketch']]);
  });
});

describe('Circuit Bench serial plotter', () => {
  test('reads plain, separated and named values', () => {
    expect(parsePlot('1,2\n3,4\n')).toEqual([{ name: '1', values: [1, 3] }, { name: '2', values: [2, 4] }]);
    expect(parsePlot('a:1 b:2\na:3\n')).toEqual([{ name: 'a', values: [1, 3] }, { name: 'b', values: [2, null] }]);
    expect(parsePlot('Light: 205\n')).toEqual([{ name: 'Light', values: [205] }]);
  });

  test('skips text and the unfinished last line, and keeps the newest 200 rows', () => {
    expect(parsePlot('Button pressed\n12')).toEqual([]);
    const [line] = parsePlot(Array.from({ length: 250 }, (_, i) => `${i}\n`).join(''));
    expect(line.values).toHaveLength(200);
    expect(line.values[199]).toBe(249);
  });
});
