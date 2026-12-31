/**
 * Sketch — a small, original Arduino-style interpreter for Board Lab.
 *
 * It is intentionally not an AVR emulator: sketch-parser.js parses a useful subset of Arduino C++
 * and this module runs it as a JavaScript generator, so delay() can suspend without blocking the
 * UI. It uses no dynamic code execution, so it complies with the app's strict script-src CSP.
 */
import { LIBRARY_TYPES, WIRE, callMethod, callStringMethod, createLibraryObject, createSerial } from './sketch-libs.js';
import { CONSTANTS, FLOAT_CONSTANTS, parseSketch } from './sketch-parser.js';
import {
  ArrayValue, CharValue, FloatValue, SketchRuntimeError, TYPE_SIZES,
  coerce, defaultValue, formatWith, isText, toInt, toNumber, toText, truthy,
} from './sketch-values.js';

export { SketchError, SketchRuntimeError } from './sketch-values.js';

const STEPS_PER_SLICE = 8000;
const LOOP_COST_MS = 0.05;
const MAX_CALL_DEPTH = 48;
const MAX_ARRAY_ITEMS = 2048;
const BREAK = { signal: 'break' };
const CONTINUE = { signal: 'continue' };

const float = (n) => new FloatValue(n);
const isFloat = (value) => value instanceof FloatValue;
const math = (fn) => (args) => float(fn(...args.map(toNumber)));
/** Keeps integers as integers and floats as floats. */
const likeInput = (args, n) => (args.some(isFloat) ? float(n) : Math.trunc(n));

/** Built-ins that need no board access: [minimum argument count, function]. */
const PURE = {
  min: [2, (args) => likeInput(args, Math.min(toNumber(args[0]), toNumber(args[1])))],
  max: [2, (args) => likeInput(args, Math.max(toNumber(args[0]), toNumber(args[1])))],
  abs: [1, (args) => likeInput(args, Math.abs(toNumber(args[0])))],
  constrain: [3, (args) => likeInput(args, Math.min(Math.max(toNumber(args[0]), toNumber(args[1])), toNumber(args[2])))],
  sq: [1, (args) => likeInput(args, toNumber(args[0]) ** 2)],
  round: [1, (args) => Math.sign(toNumber(args[0])) * Math.round(Math.abs(toNumber(args[0])))],
  floor: [1, (args) => Math.floor(toNumber(args[0]))],
  ceil: [1, (args) => Math.ceil(toNumber(args[0]))],
  sqrt: [1, math(Math.sqrt)],
  pow: [2, math((a, b) => a ** b)],
  sin: [1, math(Math.sin)],
  cos: [1, math(Math.cos)],
  tan: [1, math(Math.tan)],
  atan: [1, math(Math.atan)],
  atan2: [2, math(Math.atan2)],
  log: [1, math(Math.log)],
  exp: [1, math(Math.exp)],
  fabs: [1, math(Math.abs)],
  isnan: [1, (args) => (Number.isNaN(toNumber(args[0])) ? 1 : 0)],
  map: [5, (args) => {
    const [value, inMin, inMax, outMin, outMax] = args.map(toInt);
    if (inMax === inMin) return outMin;
    return Math.trunc(((value - inMin) * (outMax - outMin)) / (inMax - inMin)) + outMin;
  }],
  random: [0, (args) => {
    const low = args.length > 1 ? toInt(args[0]) : 0;
    const high = args.length ? toInt(args.at(-1)) : 2147483647;
    return high > low ? Math.floor(Math.random() * (high - low)) + low : low;
  }],
  randomSeed: [0, () => 0],
  bitRead: [2, (args) => (toInt(args[0]) >>> toInt(args[1])) & 1],
  lowByte: [1, (args) => toInt(args[0]) & 255],
  highByte: [1, (args) => (toInt(args[0]) >> 8) & 255],
  bit: [1, (args) => (1 << toInt(args[0])) >>> 0],
  isDigit: [1, (args) => (/^\d$/.test(String.fromCharCode(toInt(args[0]))) ? 1 : 0)],
  isAlpha: [1, (args) => (/^[A-Za-z]$/.test(String.fromCharCode(toInt(args[0]))) ? 1 : 0)],
  isSpace: [1, (args) => (/^\s$/.test(String.fromCharCode(toInt(args[0]))) ? 1 : 0)],
  strlen: [1, (args) => toText(args[0]).length],
  F: [1, (args) => args[0]],
  String: [0, (args) => (args.length > 1 ? formatWith(args[0], toInt(args[1])) : toText(args[0] ?? ''))],
  digitalPinToInterrupt: [1, (args) => (toInt(args[0]) === 2 ? 0 : toInt(args[0]) === 3 ? 1 : -1)],
  interrupts: [0, () => 0],
  noInterrupts: [0, () => 0],
};
const BIT_WRITERS = { bitSet: 2, bitClear: 2, bitWrite: 3 };
const BOARD_CALLS = [
  'pinMode', 'digitalWrite', 'digitalRead', 'analogRead', 'analogWrite', 'shiftOut', 'delay', 'delayMicroseconds',
  'millis', 'micros', 'tone', 'noTone', 'pulseIn', 'attachInterrupt', 'detachInterrupt',
];
const BUILTINS = new Set([...Object.keys(PURE), ...Object.keys(BIT_WRITERS), ...BOARD_CALLS]);

/** Parses and checks a sketch. Throws SketchError with a line number; returns the program. */
export function compileSketch(code) {
  return parseSketch(code, BUILTINS);
}

class Env {
  constructor(parent = null) {
    this.vars = new Map();
    this.parent = parent;
  }

  define(name, type, value) {
    const cell = { type, value };
    this.vars.set(name, cell);
    return cell;
  }

  find(name) {
    for (let env = this; env; env = env.parent) {
      const cell = env.vars.get(name);
      if (cell) return cell;
    }
    return null;
  }
}

/**
 * Creates a runnable machine for a compiled program. The caller drives time: call start(now), then
 * poll(now) every frame and advance(now) whenever ready(now) is true. The machine keeps its own
 * clock, so several short delays can finish within one frame and none of them drift.
 */
export function createSketchMachine(program, io) {
  let gen = null;
  let clock = 0;
  let target = 0;
  let waitUntil = 0;
  let steps = 0;
  let callDepth = 0;
  let inInterrupt = false;
  const statics = new Map();
  const interrupts = new Map();
  const root = new Env();
  const globals = new Env(root);
  const serial = createSerial(io);

  const fail = (message, line) => new SketchRuntimeError(message, line || 1);

  function need(name, args, count, line) {
    if (args.length < count) throw fail(`${name}() needs ${count} argument${count === 1 ? '' : 's'}.`, line);
  }

  // ---------------------------------------------------------------- time

  function* sleep(ms, line) {
    if (inInterrupt) throw fail('delay() does not work inside an interrupt function.', line);
    const wake = clock + Math.max(0, ms);
    if (wake > target) {
      waitUntil = wake;
      yield;
    }
    clock = wake;
  }

  /** Shares the frame when a sketch does a lot of work without waiting. */
  function* step(line) {
    steps += 1;
    if (steps <= STEPS_PER_SLICE) return;
    if (inInterrupt) throw fail('This interrupt function takes too long.', line);
    clock = Math.max(clock, target);
    waitUntil = target + 0.001;
    yield;
  }

  /** Ends one pass of a loop. A pass that did not wait still takes a little time. */
  function* endPass(startedAt, line) {
    yield* step(line);
    if (inInterrupt || clock !== startedAt) return;
    clock += LOOP_COST_MS;
    if (clock > target) {
      waitUntil = clock;
      yield;
    }
  }

  // ---------------------------------------------------------------- values

  function binary(op, left, right, line) {
    if (isText(left) || isText(right)) {
      if (op === '+') return toText(left) + toText(right);
      if (op === '==' || op === '!=') return (toText(left) === toText(right)) === (op === '==') ? 1 : 0;
    }
    const a = toNumber(left);
    const b = toNumber(right);
    const float2 = isFloat(left) || isFloat(right);
    const unsigned = a > 2147483647 || b > 2147483647;
    const bits = (n) => (unsigned ? n >>> 0 : n);
    switch (op) {
      case '+': return float2 ? float(a + b) : a + b;
      case '-': return float2 ? float(a - b) : a - b;
      case '*': return float2 ? float(a * b) : a * b;
      case '/':
        if (b === 0) throw fail('Division by zero.', line);
        return float2 ? float(a / b) : Math.trunc(a / b);
      case '%':
        if (float2) throw fail('% needs whole numbers.', line);
        if (b === 0) throw fail('Division by zero.', line);
        return a % b;
      case '&': return bits(a & b);
      case '|': return bits(a | b);
      case '^': return bits(a ^ b);
      case '<<': return bits(a << b);
      case '>>': return unsigned ? a >>> b : a >> b;
      case '==': return a === b ? 1 : 0;
      case '!=': return a !== b ? 1 : 0;
      case '<': return a < b ? 1 : 0;
      case '<=': return a <= b ? 1 : 0;
      case '>': return a > b ? 1 : 0;
      case '>=': return a >= b ? 1 : 0;
      default: throw fail(`Unsupported operator "${op}".`, line);
    }
  }

  function* makeArray(type, dims, init, env, line) {
    const size = dims[0] ? toInt(yield* evalExpr(dims[0], env)) : null;
    let given = [];
    if (init?.kind === 'InitList') given = init.items;
    else if (init) {
      const text = type === 'char' ? yield* evalExpr(init, env) : null;
      if (!isText(text)) throw fail('Give the array a list of values, like {1, 2, 3}.', line);
      given = [...toText(text), '\0'].map((character) => ({ kind: 'Char', value: character.charCodeAt(0), line }));
      if (size !== null && given.length > size) throw fail('This text does not fit in the array.', line);
    }
    const count = size ?? given.length;
    if (count < 1 || count > MAX_ARRAY_ITEMS) throw fail(`An array needs 1 to ${MAX_ARRAY_ITEMS} items.`, line);
    if (given.length > count) throw fail(`This array holds ${count} items, but the list has ${given.length}.`, line);
    const items = [];
    for (let i = 0; i < count; i += 1) {
      if (dims.length > 1) items.push(yield* makeArray(type, dims.slice(1), given[i] || null, env, line));
      else if (given[i]) items.push(coerce(type, yield* evalExpr(given[i], env)));
      else items.push(LIBRARY_TYPES.includes(type) ? createLibraryObject(type, [], io, line) : defaultValue(type));
    }
    return new ArrayValue(type, items);
  }

  function* initialValue(decl, env) {
    if (decl.dims.length) return yield* makeArray(decl.type, decl.dims, decl.init, env, decl.line);
    const args = [];
    for (const arg of decl.args || []) args.push(yield* evalExpr(arg, env));
    if (LIBRARY_TYPES.includes(decl.type)) {
      if (decl.init) return yield* evalExpr(decl.init, env);
      return createLibraryObject(decl.type, args, io, decl.line);
    }
    if (decl.args) return coerce(decl.type, args[0]);
    if (!decl.init) return defaultValue(decl.type);
    const init = decl.init.kind === 'InitList' ? decl.init.items[0] : decl.init;
    return init ? coerce(decl.type, yield* evalExpr(init, env)) : defaultValue(decl.type);
  }

  /** A readable and writable place: a variable, an array item or one character of a String. */
  function* place(node, env) {
    if (node.kind === 'Identifier') {
      const cell = env.find(node.name);
      if (!cell) throw fail(`Unknown name "${node.name}".`, node.line);
      return { type: cell.type, get: () => cell.value, set: (value) => { cell.value = coerce(cell.type, value); } };
    }
    const object = yield* evalExpr(node.object, env);
    const index = toInt(yield* evalExpr(node.index, env));
    if (object instanceof ArrayValue) {
      if (index < 0 || index >= object.items.length) {
        throw fail(`Array index ${index} is outside 0 to ${object.items.length - 1}.`, node.line);
      }
      return { type: object.type, get: () => object.items[index], set: (value) => { object.items[index] = coerce(object.type, value); } };
    }
    if (typeof object === 'string') {
      return {
        type: 'char',
        get: () => new CharValue(object.charCodeAt(index) || 0),
        *setLater(value) {
          if (index < 0 || index >= object.length) return;
          (yield* place(node.object, env)).set(object.slice(0, index) + toText(coerce('char', value)) + object.slice(index + 1));
        },
      };
    }
    throw fail('Only arrays and String values can use [ ].', node.line);
  }

  function* write(node, target, value) {
    if (target.get() instanceof ArrayValue) throw fail('Assign to one array item at a time.', node.line);
    if (target.setLater) yield* target.setLater(value);
    else target.set(value);
    return target.get();
  }

  function sizeOf(value, type) {
    if (value instanceof ArrayValue) return value.items.reduce((sum, item) => sum + sizeOf(item, value.type), 0);
    return TYPE_SIZES[type] ?? 2;
  }

  // ---------------------------------------------------------------- expressions

  function* evalExpr(node, env) {
    switch (node.kind) {
      case 'Literal': return node.value;
      case 'Float': return float(node.value);
      case 'Char': return new CharValue(node.value);
      case 'Identifier': {
        const cell = env.find(node.name);
        if (cell) return cell.value;
        const fn = program.functions.get(node.name);
        if (fn) return { fn };
        throw fail(`Unknown name "${node.name}".`, node.line);
      }
      case 'Index': return (yield* place(node, env)).get();
      case 'Cast': return coerce(node.type, yield* evalExpr(node.argument, env));
      case 'Sizeof': {
        if (node.type) return TYPE_SIZES[node.type] ?? 2;
        if (node.argument.kind !== 'Identifier' && node.argument.kind !== 'Index') return sizeOf(yield* evalExpr(node.argument, env), 'int');
        const target = yield* place(node.argument, env);
        return sizeOf(target.get(), target.type);
      }
      case 'New': {
        const args = [];
        for (const arg of node.args) args.push(yield* evalExpr(arg, env));
        return createLibraryObject(node.type, args, io, node.line);
      }
      case 'Sequence': {
        let last = 0;
        for (const item of node.items) last = yield* evalExpr(item, env);
        return last;
      }
      case 'Unary': {
        const value = yield* evalExpr(node.argument, env);
        if (node.op === '!') return truthy(value) ? 0 : 1;
        if (node.op === '~') return ~toInt(value);
        const n = node.op === '-' ? 0 - toNumber(value) : toNumber(value);
        return isFloat(value) ? float(n) : n;
      }
      case 'Update': {
        const target = yield* place(node.target, env);
        const old = target.get();
        const next = yield* write(node, target, binary(node.op[0], old, 1, node.line));
        return node.prefix ? next : old;
      }
      case 'Binary': {
        const left = yield* evalExpr(node.left, env);
        return binary(node.op, left, yield* evalExpr(node.right, env), node.line);
      }
      case 'Logical': {
        const left = truthy(yield* evalExpr(node.left, env));
        if (left === (node.op === '||')) return left ? 1 : 0;
        return truthy(yield* evalExpr(node.right, env)) ? 1 : 0;
      }
      case 'Conditional':
        return yield* evalExpr(truthy(yield* evalExpr(node.test, env)) ? node.consequent : node.alternate, env);
      case 'Assign': {
        const value = yield* evalExpr(node.value, env);
        const target = yield* place(node.target, env);
        return yield* write(node, target, node.op === '=' ? value : binary(node.op.slice(0, -1), target.get(), value, node.line));
      }
      case 'Method': return yield* evalMethod(node, env);
      case 'Call': return yield* evalCall(node, env);
      default: throw fail('Unsupported expression.', node.line);
    }
  }

  function* evalMethod(node, env) {
    const object = yield* evalExpr(node.object, env);
    const args = [];
    for (const arg of node.args) args.push(yield* evalExpr(arg, env));
    if (object && object.methods) return callMethod(object, node.method, args, node.line);
    if (typeof object !== 'string') throw fail(`This value has no ${node.method}() method.`, node.line);
    const { result, next } = callStringMethod(object, node.method, args, node.line);
    if (next !== undefined && (node.object.kind === 'Identifier' || node.object.kind === 'Index')) {
      yield* write(node, yield* place(node.object, env), next);
    }
    return result;
  }

  function* evalCall(node, env) {
    const { name, line } = node;
    const args = [];
    for (const arg of node.args) args.push(yield* evalExpr(arg, env));
    const fn = program.functions.get(name);
    if (fn) return yield* callUserFunction(fn, args, line);
    if (Object.hasOwn(PURE, name)) {
      need(name, args, PURE[name][0], line);
      return PURE[name][1](args);
    }
    if (Object.hasOwn(BIT_WRITERS, name)) {
      need(name, args, BIT_WRITERS[name], line);
      if (node.args[0].kind !== 'Identifier' && node.args[0].kind !== 'Index') throw fail(`${name}() needs a variable.`, line);
      const mask = 1 << toInt(args[1]);
      const on = name === 'bitSet' || (name === 'bitWrite' && truthy(args[2]));
      return yield* write(node, yield* place(node.args[0], env), on ? toInt(args[0]) | mask : toInt(args[0]) & ~mask);
    }
    switch (name) {
      case 'pinMode':
        need(name, args, 2, line);
        io.pinMode(toInt(args[0]), toInt(args[1]));
        return 0;
      case 'digitalWrite':
        need(name, args, 2, line);
        io.digitalWrite(toInt(args[0]), truthy(args[1]) ? 1 : 0);
        return 0;
      case 'digitalRead':
        need(name, args, 1, line);
        return io.digitalRead(toInt(args[0]));
      case 'analogRead':
        need(name, args, 1, line);
        return io.analogRead(toInt(args[0]));
      case 'analogWrite':
        need(name, args, 2, line);
        io.analogWrite(toInt(args[0]), toInt(args[1]));
        return 0;
      case 'shiftOut':
        need(name, args, 4, line);
        io.shiftOut(toInt(args[0]), toInt(args[1]), toInt(args[2]) === 0 ? 0 : 1, toInt(args[3]));
        return 0;
      case 'delay':
        need(name, args, 1, line);
        yield* sleep(toInt(args[0]), line);
        return 0;
      case 'delayMicroseconds':
        need(name, args, 1, line);
        yield* sleep(toInt(args[0]) / 1000, line);
        return 0;
      case 'millis': return Math.floor(clock);
      case 'micros': return Math.floor(clock * 1000);
      case 'tone':
        need(name, args, 2, line);
        io.tone(toInt(args[0]), toNumber(args[1]), args.length > 2 ? toNumber(args[2]) : 0, clock);
        return 0;
      case 'noTone':
        need(name, args, 1, line);
        io.noTone(toInt(args[0]));
        return 0;
      case 'pulseIn': {
        need(name, args, 2, line);
        const timeout = args.length > 2 ? toInt(args[2]) : 1000000;
        const us = io.pulseIn(toInt(args[0]), toInt(args[1]));
        const found = us > 0 && us <= timeout;
        yield* sleep((found ? us : timeout) / 1000, line);
        return found ? us : 0;
      }
      case 'attachInterrupt': {
        need(name, args, 3, line);
        const pin = toInt(args[0]) + 2;
        if (pin !== 2 && pin !== 3) throw fail('Interrupts work on D2 and D3. Use digitalPinToInterrupt(2).', line);
        if (!args[1] || !args[1].fn) throw fail('attachInterrupt() needs the name of a function without ().', line);
        interrupts.set(pin, { fn: args[1].fn, mode: toInt(args[2]), level: io.readLevel(pin), line });
        return 0;
      }
      case 'detachInterrupt':
        need(name, args, 1, line);
        interrupts.delete(toInt(args[0]) + 2);
        return 0;
      default: throw fail(`Unknown function "${name}()".`, line);
    }
  }

  function* callUserFunction(fn, args, line) {
    if (callDepth >= MAX_CALL_DEPTH) throw fail(`Too many nested calls while running ${fn.name}().`, line);
    callDepth += 1;
    yield* step(line);
    const scope = new Env(globals);
    fn.params.forEach((param, index) => {
      const value = args[index];
      if (param.dims.length && !(value instanceof ArrayValue) && !(param.type === 'char' && isText(value))) {
        throw fail(`${fn.name}() needs an array for "${param.name}".`, line);
      }
      scope.define(param.name, param.type, param.dims.length ? value : coerce(param.type, value));
    });
    const signal = yield* execList(fn.body.body, scope);
    callDepth -= 1;
    return signal && 'value' in signal ? coerce(fn.returnType, signal.value) : 0;
  }

  // ---------------------------------------------------------------- statements

  /** Statements return nothing, BREAK, CONTINUE or { value } for return. */
  function* execList(statements, env) {
    for (const statement of statements) {
      const signal = yield* execStmt(statement, env);
      if (signal) return signal;
    }
    return undefined;
  }

  function* execStmt(node, env) {
    yield* step(node.line);
    switch (node.kind) {
      case 'Empty': return undefined;
      case 'VarDecl':
        for (const decl of node.decls) {
          let cell = decl.isStatic ? statics.get(decl) : null;
          if (!cell) cell = { type: decl.type, value: yield* initialValue(decl, env) };
          if (decl.isStatic) statics.set(decl, cell);
          env.vars.set(decl.name, cell);
        }
        return undefined;
      case 'ExprStmt':
        yield* evalExpr(node.expr, env);
        return undefined;
      case 'Block': return yield* execList(node.body, new Env(env));
      case 'If':
        if (truthy(yield* evalExpr(node.test, env))) return yield* execStmt(node.then, new Env(env));
        return node.else ? yield* execStmt(node.else, new Env(env)) : undefined;
      case 'While':
      case 'DoWhile':
      case 'For': return yield* execLoop(node, new Env(env));
      case 'Switch': return yield* execSwitch(node, new Env(env));
      case 'Return': return { value: node.expr ? yield* evalExpr(node.expr, env) : 0 };
      case 'Break': return BREAK;
      case 'Continue': return CONTINUE;
      default: throw fail('Unsupported statement.', node.line);
    }
  }

  function* execLoop(node, env) {
    if (node.init) yield* execStmt(node.init, env);
    let first = node.kind === 'DoWhile';
    while (true) {
      const startedAt = clock;
      if (!first && node.test && !truthy(yield* evalExpr(node.test, env))) return undefined;
      first = false;
      const signal = yield* execStmt(node.body, new Env(env));
      if (signal === BREAK) return undefined;
      if (signal && signal !== CONTINUE) return signal;
      if (node.update) yield* evalExpr(node.update, env);
      yield* endPass(startedAt, node.line);
    }
  }

  function* execSwitch(node, env) {
    const value = toNumber(yield* evalExpr(node.value, env));
    let start = -1;
    for (let i = 0; i < node.cases.length && start < 0; i += 1) {
      if (node.cases[i].test && toNumber(yield* evalExpr(node.cases[i].test, env)) === value) start = i;
    }
    if (start < 0) start = node.cases.findIndex((item) => !item.test);
    if (start < 0) return undefined;
    for (const item of node.cases.slice(start)) {
      const signal = yield* execList(item.body, env);
      if (signal) return signal === BREAK ? undefined : signal;
    }
    return undefined;
  }

  function* runProgram() {
    for (const declaration of program.globals) yield* execStmt(declaration, globals);
    const setup = program.functions.get('setup');
    if (setup) yield* callUserFunction(setup, [], setup.line);
    const loop = program.functions.get('loop');
    while (true) {
      const startedAt = clock;
      yield* callUserFunction(loop, [], loop.line);
      yield* endPass(startedAt, loop.line);
    }
  }

  function advance(now) {
    if (!gen) return;
    target = now;
    steps = 0;
    gen.next();
  }

  function runInterrupt(entry, now) {
    const saved = { clock, callDepth, steps };
    clock = Math.max(clock, now);
    callDepth = 0;
    steps = 0;
    inInterrupt = true;
    try {
      const run = callUserFunction(entry.fn, [], entry.line);
      while (!run.next().done);
    } finally {
      inInterrupt = false;
      ({ clock, callDepth, steps } = saved);
    }
  }

  return {
    start(now = 0) {
      if (gen) throw fail('A sketch machine can only be started once.');
      for (const [name, value] of Object.entries(CONSTANTS)) root.define(name, null, value);
      for (const [name, value] of Object.entries(FLOAT_CONSTANTS)) root.define(name, 'float', float(value));
      root.define('Serial', null, serial);
      root.define('Wire', null, WIRE);
      clock = now;
      gen = runProgram();
      advance(now);
    },
    /** Runs interrupt functions for pins that changed, even while the sketch is in delay(). */
    poll(now) {
      for (const [pin, entry] of interrupts) {
        const level = io.readLevel(pin);
        if (level === entry.level) continue;
        entry.level = level;
        if (entry.mode === CONSTANTS.CHANGE || entry.mode === (level ? CONSTANTS.RISING : CONSTANTS.FALLING)) runInterrupt(entry, now);
      }
    },
    ready: (now) => Boolean(gen) && now >= waitUntil,
    get waitUntil() {
      return waitUntil;
    },
    advance,
  };
}
