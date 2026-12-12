// @ts-nocheck
import { makeTemplate, makeTerrain } from '../../apps/voxel-studio/src/art.js';
import { defaultCamera, planeHit, raycast, screenRay, setAngle } from '../../apps/voxel-studio/src/camera.js';
import { Editor } from '../../apps/voxel-studio/src/edit.js';
import { meshChunk, STRIDE } from '../../apps/voxel-studio/src/mesh.js';
import { bounds, chunkAt, History, line, mirrored, pack, selectVoxels, shapeVoxels, unpack, VoxelWorld } from '../../apps/voxel-studio/src/model.js';
import { exportProject, importProject, loadRecord, newProject, saveRecord } from '../../apps/voxel-studio/src/projects.js';

const RED = 0xca5244, BLUE = 0x357f9e, GREEN = 0x71a05a;

describe('Voxel Studio model', () => {
  test('packs integer coordinates and rejects invalid cells without aliasing', () => {
    const world = new VoxelWorld(128);
    expect(unpack(pack([127, 67, 98]))).toEqual([127, 67, 98]);
    expect(world.set([127, 0, 0], RED)).toBe(true);
    for (const point of [[128, 0, 0], [-1, 1, 0], [3, 1.5, 0], [0, 0, 128]]) {
      expect(world.set(point, BLUE)).toBe(false);
      expect(world.get(point)).toBeUndefined();
    }
    expect(world.voxels.size).toBe(1);
    expect(world.get([127, 0, 0])).toBe(RED);
  });

  test('groups strokes and records net edits for undo and redo', () => {
    const world = new VoxelWorld(32);
    const history = new History(world);
    const editor = new Editor(world, history);
    const points = [...line([0, 0, 0], [4, 0, 3])];
    editor.stamp(points, RED, 'build');
    editor.stamp([points[2]], BLUE, 'paint');
    editor.stamp([points[0]], undefined, 'erase');
    expect(history.commit()).toBe(true);
    expect(history.past[0].size).toBe(4);
    expect(world.get(points[2])).toBe(BLUE);
    expect(history.undo()).toBe(true);
    expect(world.voxels.size).toBe(0);
    expect(history.redo()).toBe(true);
    expect(world.voxels.size).toBe(4);
    expect(world.get(points[2])).toBe(BLUE);
    history.write(points[2], GREEN);
    history.cancel();
    expect(world.get(points[2])).toBe(BLUE);
    editor.stamp([points[2]], undefined, 'erase');
    expect(history.commit()).toBe(true);
    expect(world.get(points[2])).toBeUndefined();
    history.undo();
    expect(world.get(points[2])).toBe(BLUE);
    history.write(points[2], GREEN);
    history.commit();
    expect(history.redo()).toBe(false);
  });

  test('mirrors across multiple axes and edits only the active slice', () => {
    const world = new VoxelWorld(16);
    const editor = new Editor(world, new History(world));
    const symmetric = [...mirrored([2, 3, 4], 7, 16)];
    expect(symmetric).toHaveLength(8);
    expect(symmetric).toContainEqual([13, 12, 11]);
    editor.symmetry = 7;
    editor.stamp([[2, 3, 4]], RED, 'build', { axis: 1, level: 3 });
    expect(world.voxels.size).toBe(4);
    expect(world.get([13, 3, 11])).toBe(RED);
    expect(world.get([13, 12, 11])).toBeUndefined();
  });

  test('selects, copies, rotates and moves only occupied positions', () => {
    const world = new VoxelWorld(16);
    const history = new History(world);
    const editor = new Editor(world, history);
    world.set([1, 0, 1], RED);
    world.set([2, 0, 1], BLUE);
    world.set([6, 0, 1], GREEN);
    editor.selection = bounds([1, 0, 1], [3, 1, 1]);
    expect(selectVoxels(world, editor.selection)).toHaveLength(2);
    expect(editor.copy()).toBe('');
    expect(editor.placeAt(editor.clipboard, [8, 0, 2], 1)).toBe('');
    expect(editor.placement.cells).toEqual([[[8, 0, 2], RED], [[8, 0, 3], BLUE]]);
    expect(editor.transform('move', { offset: [5, 0, 0] })).toBe('overlap');
    expect(editor.transform('move', { offset: [-2, 0, 0] })).toBe('outside');
    expect(editor.transform('move', { offset: [0, 0, 4] })).toBe('');
    expect(history.commit()).toBe(true);
    expect(world.get([2, 0, 1])).toBeUndefined();
    expect(world.get([2, 0, 5])).toBe(BLUE);
    history.undo();
    expect(world.get([2, 0, 1])).toBe(BLUE);
  });

  test('generates bounded solid and hollow shapes', () => {
    const box = bounds([0, 0, 0], [4, 4, 4]);
    expect(shapeVoxels('cube', box)).toHaveLength(125);
    expect(shapeVoxels('cube', box, true)).toHaveLength(98);
    expect(shapeVoxels('sphere', box)).toContainEqual([2, 2, 2]);
    expect(shapeVoxels('sphere', box)).not.toContainEqual([0, 0, 0]);
    expect(shapeVoxels('cylinder', box)).toContainEqual([2, 4, 2]);
    expect(shapeVoxels('pyramid', box)).not.toContainEqual([1, 4, 1]);
    expect(shapeVoxels('cone', box)).toContainEqual([2, 4, 2]);
    expect(shapeVoxels('cube', bounds([0, 0, 0], [64, 64, 64]))).toBeNull();
  });

  test('fills connected color and extrudes up to a blocking voxel', () => {
    const world = new VoxelWorld(16);
    const editor = new Editor(world, new History(world));
    world.set([1, 0, 1], RED);
    world.set([2, 0, 1], RED);
    world.set([5, 0, 5], RED);
    world.set([1, 2, 1], GREEN);
    expect(editor.fill([1, 0, 1], BLUE)).toBe('');
    expect(world.get([2, 0, 1])).toBe(BLUE);
    expect(world.get([5, 0, 5])).toBe(RED);
    expect(editor.extrude({ cell: [1, 0, 1], color: BLUE, normal: [0, 1, 0] }, 4, 'face')).toBe('');
    expect(world.get([1, 1, 1])).toBe(BLUE);
    expect(world.get([1, 2, 1])).toBe(GREEN);
    expect(world.get([1, 3, 1])).toBeUndefined();
  });

  test('raycasts matching orthographic and perspective cameras from several angles', () => {
    const world = new VoxelWorld(16);
    world.set([8, 2, 8], RED);
    world.set([8, 4, 8], BLUE);
    const camera = defaultCamera(16);
    camera.target = [8.5, 2.5, 8.5];
    const ray = () => screenRay(camera, 180, 240, 360, 480);
    setAngle(camera, 'top');
    expect(raycast(world, ray())).toMatchObject({ cell: [8, 4, 8], normal: [0, 1, 0] });
    expect(raycast(world, ray(), { axis: 1, level: 2 }).cell).toEqual([8, 2, 8]);
    setAngle(camera, 'front');
    camera.projection = 'perspective';
    expect(raycast(world, ray())).toMatchObject({ cell: [8, 2, 8], normal: [0, 0, 1] });
    setAngle(camera, 'side');
    expect(raycast(world, ray()).normal).toEqual([1, 0, 0]);
    setAngle(camera, 'top');
    expect(planeHit(ray(), 1, 0, world.size).cell).toEqual([8, 0, 8]);
  });

  test('meshes contiguous blocks and culls faces on a chunk boundary', () => {
    const world = new VoxelWorld(32);
    world.set([15, 0, 0], RED);
    world.set([16, 0, 0], RED);
    const left = chunkAt([15, 0, 0]), right = chunkAt([16, 0, 0]);
    expect(meshChunk(world, left)).toHaveLength(5 * 6 * STRIDE);
    expect(meshChunk(world, right)).toHaveLength(5 * 6 * STRIDE);
    expect(meshChunk(world, left, { axis: 0, level: 15 })).toHaveLength(6 * 6 * STRIDE);
    world.dirty.clear();
    world.set([16, 0, 0], undefined);
    expect(world.dirty).toEqual(new Set([right, left]));
    expect(meshChunk(world, left)).toHaveLength(6 * 6 * STRIDE);
    world.set([14, 0, 0], RED);
    expect(meshChunk(world, left)).toHaveLength(6 * 6 * STRIDE);
  });

  test('generates deterministic terrain and in-bounds original templates', () => {
    const options = { seed: 'Pine', height: 8, roughness: .8, floating: true };
    const terrain = makeTerrain(32, options);
    expect(terrain.length).toBeGreaterThan(200);
    expect(makeTerrain(32, options)).toEqual(terrain);
    expect(makeTerrain(32, { ...options, seed: 'Alder' })).not.toEqual(terrain);
    for (const name of ['cabin', 'tower', 'island', 'tree']) {
      expect(makeTemplate(name, 16).every(([key]) => unpack(key).every((v) => v >= 0 && v < 16))).toBe(true);
    }
  });
});

describe('Voxel Studio projects', () => {
  test('round-trips project JSON and a versioned IndexedDB record', () => {
    const project = newProject('Blue tower', 64, [[pack([63, 4, 2]), BLUE]], 1234);
    project.view.slice = { axis: 2, level: 2 };
    project.palette.favorites = [BLUE, RED];
    project.presentation.background = 0;
    const world = new VoxelWorld(project.size, project.voxels);
    const json = exportProject(project, world);
    expect(importProject(json, 'Fallback')).toEqual(project);
    const record = saveRecord(project, world);
    expect(record.voxels).toBeInstanceOf(Uint32Array);
    expect(loadRecord(record)).toEqual(project);
    expect(loadRecord({ ...record, version: 0 })).toBeNull();
  });

  test('rejects malformed import coordinates, colors, format, and duplicate voxels', () => {
    const value = { format: 'voxel-studio', version: 1, size: 16, voxels: [] };
    for (const invalid of [
      { version: 2 }, { format: 'other' }, { size: 17 }, { voxels: null }, { voxels: [[16, 0, 0, RED]] },
      { voxels: [[0, 0, 0.2, RED]] }, { voxels: [[0, 0, 0, '#fff']] }, { voxels: [[0, 0, 0, -1]] },
      { voxels: [[0, 0, 0, RED], [0, 0, 0, BLUE]] },
    ]) expect(() => importProject(JSON.stringify({ ...value, ...invalid }), 'Fallback')).toThrow();
    const bounded = importProject(JSON.stringify({ ...value, name: ' ', view: { plane: 99 }, palette: { recent: [0, -3] } }), 'Fallback');
    expect(bounded).toMatchObject({ name: 'Fallback', view: { plane: 15 }, palette: { recent: [0] } });
  });
});
