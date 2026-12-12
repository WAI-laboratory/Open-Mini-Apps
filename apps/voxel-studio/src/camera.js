const PI = Math.PI;
export const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (v) => {
  const length = Math.hypot(...v);
  return v.map((value) => value / length);
};
const angles = {
  iso: [PI / 4, Math.atan(Math.sqrt(0.5))],
  top: [0, PI / 2],
  front: [0, 0],
  side: [PI / 2, 0],
};

export function basis(camera) {
  const yaw = camera.yaw, pitch = camera.pitch;
  const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
  return { right: [cy, 0, -sy], up: [-sy * sp, cp, -cy * sp], back: [sy * cp, sp, cy * cp] };
}

export function defaultCamera(size) {
  return { yaw: angles.iso[0], pitch: angles.iso[1], span: size * 0.6, target: [size / 2, size / 7, size / 2], projection: 'orthographic', angle: 'iso' };
}

export function setAngle(camera, angle) {
  [camera.yaw, camera.pitch] = angles[angle];
  camera.angle = angle;
  camera.projection = 'orthographic';
}

export function orbit(camera, dx, dy) {
  camera.yaw = (camera.yaw - dx * 0.009) % (PI * 2);
  camera.pitch = clamp(camera.pitch + dy * 0.009, -1.45, 1.57);
  camera.angle = 'free';
}

export function pan(camera, dx, dy, height, size) {
  const { right, up } = basis(camera);
  const scale = camera.span * 2 / height;
  camera.target = camera.target.map((v, axis) => clamp(v + (-dx * right[axis] + dy * up[axis]) * scale, -size, size * 2));
}

export function zoom(camera, factor, size) {
  camera.span = clamp(camera.span * factor, 0.8, size * 2.5);
}

export function fit(camera, box, aspect, size) {
  if (!box) {
    camera.target = [size / 2, 0, size / 2];
    camera.span = Math.min(size * 0.66, size / Math.max(0.8, aspect) / 2);
    return;
  }
  camera.target = box.min.map((v, i) => (v + box.max[i] + 1) / 2);
  const { right, up, back } = basis(camera);
  const half = box.min.map((v, i) => (box.max[i] + 1 - v) / 2);
  const extent = (axis) => dot(half, axis.map(Math.abs));
  const span = Math.max(extent(up), extent(right) / aspect);
  const perspectivePadding = camera.projection === 'perspective' ? extent(back) / 2.6 : 0;
  camera.span = clamp((span + perspectivePadding) * 1.2, 1.65, size * 2.5);
}

export function screenRay(camera, x, y, width, height) {
  const { right, up, back } = basis(camera);
  const dx = (x * 2 - width) / height * camera.span;
  const dy = (1 - 2 * y / height) * camera.span;
  const distance = camera.span * 2.6;
  const eye = camera.target.map((v, i) => v + back[i] * distance);
  const delta = right.map((v, i) => v * dx + up[i] * dy);
  if (camera.projection === 'perspective') {
    return { origin: eye, dir: norm(delta.map((v, i) => v - back[i] * distance)) };
  }
  return { origin: camera.target.map((v, i) => v + back[i] * 512 + delta[i]), dir: back.map((v) => -v) };
}

export function planeHit({ origin, dir }, axis, level, size) {
  if (Math.abs(dir[axis]) < 1e-8) return null;
  const distance = (level - origin[axis]) / dir[axis];
  if (distance < 0) return null;
  const cell = origin.map((v, i) => i === axis ? level : Math.floor(v + dir[i] * distance));
  return cell.every((v) => v >= 0 && v < size) ? { cell, distance } : null;
}

/** Grid traversal visits a voxel once and returns the face the ray entered. */
export function raycast(world, { origin, dir }, slice = null) {
  let entry = 0;
  let exit = Infinity;
  let enteredAxis = -1;
  for (let axis = 0; axis < 3; axis++) {
    if (Math.abs(dir[axis]) < 1e-8) {
      if (origin[axis] < 0 || origin[axis] >= world.size) return null;
      continue;
    }
    const a = -origin[axis] / dir[axis];
    const b = (world.size - origin[axis]) / dir[axis];
    if (Math.min(a, b) > entry) {
      entry = Math.min(a, b);
      enteredAxis = axis;
    }
    exit = Math.min(exit, Math.max(a, b));
  }
  if (entry >= exit) return null;
  const p = origin.map((v, i) => clamp(Math.floor(v + dir[i] * (entry + 1e-7)), 0, world.size - 1));
  const step = dir.map((v) => Math.abs(v) < 1e-8 ? 0 : Math.sign(v));
  const delta = step.map((v, i) => v ? Math.abs(1 / dir[i]) : Infinity);
  const next = step.map((v, i) => v ? (p[i] + (v > 0 ? 1 : 0) - origin[i]) / dir[i] : Infinity);
  while (entry < exit) {
    const color = world.get(p);
    if ((!slice || p[slice.axis] === slice.level) && color !== undefined) {
      const normal = [0, 0, 0];
      if (enteredAxis >= 0) normal[enteredAxis] = -step[enteredAxis];
      else {
        const axis = dir.map(Math.abs).indexOf(Math.max(...dir.map(Math.abs)));
        normal[axis] = -step[axis];
      }
      return { cell: p, color, normal, distance: entry };
    }
    enteredAxis = next.indexOf(Math.min(...next));
    entry = next[enteredAxis];
    next[enteredAxis] += delta[enteredAxis];
    p[enteredAxis] += step[enteredAxis];
  }
  return null;
}
