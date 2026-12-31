/**
 * Sketch — a small, original Arduino-style interpreter for Board Lab.
 *
 * It is intentionally not an AVR emulator: it lexes and parses a useful subset
 * of Arduino C++ (setup/loop, variables, if/for/while, functions, Serial and
 * Servo objects) and runs it as a JavaScript generator so delay() can suspend
 * without blocking the UI. It uses no dynamic code execution, so it complies
 * with the app's strict script-src CSP.
 *
 * Supported built-ins: pinMode, digitalWrite, digitalRead, analogRead,
 * analogWrite, delay, millis, micros, tone, noTone, Serial.begin/print/println,
 * Servo attach/write, and the usual small math helpers.
 */

export class SketchError extends Error {
  constructor(message, line = 1) {
    super(message);
    this.name = 'SketchError';
    this.line = line;
  }
}

export class SketchRuntimeError extends Error {
  constructor(message, line = 1) {
    super(message);
    this.name = 'SketchRuntimeError';
    this.line = line;
  }
}

const TYPE_WORDS = new Set([
  'void', 'int', 'float', 'double', 'long', 'short', 'byte', 'bool', 'boolean',
  'char', 'unsigned', 'signed', 'const', 'String', 'Servo',
]);
const ASSIGN_OPS = ['=', '+=', '-=', '*=', '/=', '%='];

function preprocess(source) {
  return String(source ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('#')) return line;
      const define = /^#\s*define\s+([A-Za-z_]\w*)(?:\s+(.*))?$/.exec(trimmed);
      if (define) {
        let value = (define[2] || '').replace(/\/\/.*$/, '').trim();
        if (!value) return '';
        if (value.endsWith(';')) value = value.slice(0, -1).trim();
        return `const ${define[1]} = ${value};`;
      }
      // #include, #pragma and include guards are accepted and ignored.
      return '';
    })
    .join('\n');
}

function tokenize(source) {
  const tokens = [];
  let i = 0;
  let line = 1;
  const n = source.length;
  const isIdStart = (ch) => /[A-Za-z_]/.test(ch);
  const isId = (ch) => /[A-Za-z0-9_]/.test(ch);
  const isDigit = (ch) => /[0-9]/.test(ch);
  while (i < n) {
    const ch = source[i];
    if (ch === '\n') {
      line += 1;
      i += 1;
      continue;
    }
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '/' && source[i + 1] === '/') {
      while (i < n && source[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      const startLine = line;
      i += 2;
      let closed = false;
      while (i < n) {
        if (source[i] === '*' && source[i + 1] === '/') {
          i += 2;
          closed = true;
          break;
        }
        if (source[i] === '\n') line += 1;
        i += 1;
      }
      if (!closed) throw new SketchError('Unterminated block comment.', startLine);
      continue;
    }
    if (isDigit(ch) || (ch === '.' && isDigit(source[i + 1] || ''))) {
      if (ch === '0' && /[xX]/.test(source[i + 1] || '')) {
        let text = source.slice(i, i + 2);
        i += 2;
        while (i < n && /[0-9a-fA-F]/.test(source[i])) text += source[i++];
        const value = parseInt(text, 16);
        if (!Number.isFinite(value)) throw new SketchError(`Invalid number "${text}".`, line);
        tokens.push({ type: 'num', value, line });
        continue;
      }
      let text = '';
      while (i < n && isDigit(source[i])) text += source[i++];
      if (source[i] === '.') {
        text += '.';
        i += 1;
        while (i < n && isDigit(source[i])) text += source[i++];
      }
      if (/[eE]/.test(source[i] || '') && /[+-0-9]/.test(source[i + 1] || '')) {
        text += source[i++];
        if (/[+-]/.test(source[i])) text += source[i++];
        while (i < n && isDigit(source[i])) text += source[i++];
      }
      const value = Number(text);
      if (!Number.isFinite(value)) throw new SketchError(`Invalid number "${text}".`, line);
      tokens.push({ type: 'num', value, line });
      continue;
    }
    if (isIdStart(ch)) {
      let text = '';
      while (i < n && isId(source[i])) text += source[i++];
      tokens.push({ type: 'id', value: text, line });
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const startLine = line;
      i += 1;
      let text = '';
      let closed = false;
      const escapes = { n: '\n', t: '\t', r: '\r', '"': '"', "'": "'", '\\': '\\', 0: '\0' };
      while (i < n) {
        const c = source[i];
        if (c === '\n') break;
        if (c === '\\') {
          const next = source[i + 1];
          text += next in escapes ? escapes[next] : next || '';
          i += 2;
          continue;
        }
        if (c === quote) {
          i += 1;
          closed = true;
          break;
        }
        text += c;
        i += 1;
      }
      if (!closed) throw new SketchError('Unterminated string.', startLine);
      tokens.push({ type: 'str', value: text, line: startLine });
      continue;
    }
    const two = source.slice(i, i + 2);
    if (['==', '!=', '<=', '>=', '&&', '||', '++', '--', '+=', '-=', '*=', '/=', '%='].includes(two)) {
      tokens.push({ type: 'op', value: two, line });
      i += 2;
      continue;
    }
    if ('+-*/%=<>!?:;,.(){}[]'.includes(ch)) {
      tokens.push({ type: 'op', value: ch, line });
      i += 1;
      continue;
    }
    throw new SketchError(`Unexpected character "${ch}".`, line);
  }
  tokens.push({ type: 'eof', value: '<eof>', line });
  return tokens;
}

function isTypeToken(token) {
  return token.type === 'id' && TYPE_WORDS.has(token.value);
}

class Parser {
  constructor(tokens, endLine = 1) {
    this.tokens = tokens;
    this.pos = 0;
    this.endLine = endLine;
  }

  peek(offset = 0) {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }

  next() {
    return this.tokens[this.pos++];
  }

  at(value) {
    const token = this.peek();
    return (token.type === 'op' || token.type === 'id') && token.value === value;
  }

  match(value) {
    if (!this.at(value)) return false;
    this.pos += 1;
    return true;
  }

  expect(value, message) {
    if (this.at(value)) return this.next();
    const token = this.peek();
    throw new SketchError(message || `Expected "${value}" but found "${token.value}".`, token.line);
  }

  expectId(message) {
    const token = this.peek();
    if (token.type !== 'id') throw new SketchError(message || `Expected a name but found "${token.value}".`, token.line);
    this.pos += 1;
    return token;
  }

  parseDeclHead() {
    const tokens = [];
    while (isTypeToken(this.peek())) tokens.push(this.next());
    if (!tokens.length) return null;
    let isConst = false;
    let type = null;
    for (const token of tokens) {
      if (token.value === 'const') {
        isConst = true;
        continue;
      }
      if (['unsigned', 'signed', 'long', 'short'].includes(token.value)) {
        if (!type) type = 'int';
        continue;
      }
      if (!type) type = token.value;
    }
    return { isConst, type, line: tokens[0].line };
  }

  parseParams() {
    this.expect('(', 'Expected "(" after function name.');
    const params = [];
    if (this.match(')')) return params;
    if (this.at('void') && this.peek(1).value === ')') {
      this.next();
      this.next();
      return params;
    }
    while (true) {
      const head = this.parseDeclHead();
      const name = this.expectId('Expected a parameter name.');
      if (this.at('[')) throw new SketchError('Arrays are not supported in this sketch subset.', this.peek().line);
      params.push({ name: name.value, line: name.line, type: head ? head.type : null });
      if (this.match(')')) break;
      this.expect(',', 'Expected "," or ")" in the parameter list.');
    }
    return params;
  }

  parseVarDeclarators(type, isConst, line, consumeSemi) {
    const decls = [];
    while (true) {
      const name = this.expectId('Expected a variable name.');
      if (this.at('[')) throw new SketchError('Arrays are not supported in this sketch subset.', name.line);
      let init = null;
      if (this.match('=')) init = this.parseExpression();
      if (type === 'Servo' && init) throw new SketchError('Declare a Servo without "=", like "Servo arm;".', name.line);
      if (!init && !type && isConst) throw new SketchError(`Give "${name.value}" a value, like const ${name.value} = 9;`, name.line);
      decls.push({ kind: 'VarDeclarator', name: name.value, init, type, isConst, line: name.line });
      if (!this.match(',')) break;
    }
    if (consumeSemi) this.expect(';', 'Expected ";" after variable declaration.');
    return { kind: 'VarDecl', decls, line };
  }

  parseTopLevel() {
    const head = this.parseDeclHead();
    if (!head) {
      const token = this.peek();
      throw new SketchError('Start each top-level item with a type, like "void loop()" or "int led = 9;".', token.line);
    }
    if (this.peek().type === 'id' && this.peek(1).value === '(') {
      const name = this.next();
      const params = this.parseParams();
      const body = this.parseBlock();
      return { kind: 'Function', name: name.value, params, body, returnType: head.type, line: head.line };
    }
    if (!head.type && !head.isConst) {
      const token = this.peek();
      throw new SketchError(`Expected a function or variable after "${head.type || 'declaration'}".`, token.line);
    }
    return this.parseVarDeclarators(head.type, head.isConst, head.line, true);
  }

  parseProgram() {
    const program = { globals: [], functions: new Map() };
    while (this.peek().type !== 'eof') {
      if (this.match(';')) continue;
      const item = this.parseTopLevel();
      if (item.kind === 'Function') {
        if (program.functions.has(item.name)) throw new SketchError(`Function "${item.name}" is defined twice.`, item.line);
        program.functions.set(item.name, item);
      } else {
        program.globals.push(item);
      }
    }
    const loop = program.functions.get('loop');
    if (!loop) throw new SketchError('Define void loop() { ... } so the board can repeat your sketch.', this.endLine);
    for (const name of ['setup', 'loop']) {
      const fn = program.functions.get(name);
      if (fn && fn.params.length) throw new SketchError(`void ${name}() cannot take parameters.`, fn.line);
    }
    return program;
  }

  parseBlock() {
    const open = this.expect('{', 'Expected "{" to start a block.');
    const body = [];
    while (!this.at('}')) {
      if (this.peek().type === 'eof') throw new SketchError('Missing "}" to close this block.', open.line);
      body.push(this.parseStatement());
    }
    this.expect('}');
    return { kind: 'Block', body, line: open.line };
  }

  parseStatement() {
    const token = this.peek();
    if (this.match(';')) return { kind: 'Empty', line: token.line };
    if (this.at('{')) return this.parseBlock();
    if (this.at('if')) return this.parseIf();
    if (this.at('while')) return this.parseWhile();
    if (this.at('for')) return this.parseFor();
    if (this.at('return')) return this.parseReturn();
    if (this.at('break')) {
      this.next();
      this.expect(';', 'Expected ";" after break.');
      return { kind: 'Break', line: token.line };
    }
    if (this.at('continue')) {
      this.next();
      this.expect(';', 'Expected ";" after continue.');
      return { kind: 'Continue', line: token.line };
    }
    if (this.at('switch') || this.at('do')) {
      throw new SketchError(`"${token.value}" statements are not supported in this sketch subset.`, token.line);
    }
    if (this.at('else')) throw new SketchError('"else" without a matching "if".', token.line);
    if (isTypeToken(token)) {
      const head = this.parseDeclHead();
      if (!head.type && !head.isConst) {
        throw new SketchError(`Expected a variable name after "${this.peek().value}".`, this.peek().line);
      }
      return this.parseVarDeclarators(head.type, head.isConst, head.line, true);
    }
    const expr = this.parseExpression();
    this.expect(';', 'Expected ";" after this statement.');
    return { kind: 'ExprStmt', expr, line: token.line };
  }

  parseIf() {
    const line = this.next().line;
    this.expect('(', 'Expected "(" after if.');
    const test = this.parseExpression();
    this.expect(')', 'Expected ")" after the if condition.');
    const thenBranch = this.parseStatement();
    let elseBranch = null;
    if (this.match('else')) elseBranch = this.parseStatement();
    return { kind: 'If', test, then: thenBranch, else: elseBranch, line };
  }

  parseWhile() {
    const line = this.next().line;
    this.expect('(', 'Expected "(" after while.');
    const test = this.parseExpression();
    this.expect(')', 'Expected ")" after the while condition.');
    const body = this.parseStatement();
    return { kind: 'While', test, body, line };
  }

  parseFor() {
    const line = this.next().line;
    this.expect('(', 'Expected "(" after for.');
    let init = null;
    if (!this.match(';')) {
      if (isTypeToken(this.peek())) {
        const head = this.parseDeclHead();
        init = this.parseVarDeclarators(head.type, head.isConst, head.line, false);
        this.expect(';', 'Expected ";" after the for initializer.');
      } else {
        const expr = this.parseExpression();
        this.expect(';', 'Expected ";" after the for initializer.');
        init = { kind: 'ExprStmt', expr, line };
      }
    }
    let test = null;
    if (!this.match(';')) {
      test = this.parseExpression();
      this.expect(';', 'Expected ";" after the for condition.');
    }
    let update = null;
    if (!this.at(')')) update = this.parseExpression();
    this.expect(')', 'Expected ")" after the for clauses.');
    const body = this.parseStatement();
    return { kind: 'For', init, test, update, body, line };
  }

  parseReturn() {
    const line = this.next().line;
    if (this.match(';')) return { kind: 'Return', expr: null, line };
    const expr = this.parseExpression();
    this.expect(';', 'Expected ";" after return.');
    return { kind: 'Return', expr, line };
  }

  parseExpression() {
    return this.parseAssignment();
  }

  parseAssignment() {
    const left = this.parseConditional();
    const token = this.peek();
    if (token.type === 'op' && ASSIGN_OPS.includes(token.value)) {
      if (left.kind !== 'Identifier') throw new SketchError('Only variables can be assigned to.', token.line);
      this.next();
      const value = this.parseAssignment();
      return { kind: 'Assign', op: token.value, name: left.name, value, line: token.line };
    }
    return left;
  }

  parseConditional() {
    const test = this.parseOr();
    if (!this.match('?')) return test;
    const consequent = this.parseAssignment();
    this.expect(':', 'Expected ":" in the ?: expression.');
    const alternate = this.parseAssignment();
    return { kind: 'Conditional', test, consequent, alternate, line: test.line };
  }

  parseBinaryLevel(nextFn, ops) {
    let left = nextFn.call(this);
    while (this.peek().type === 'op' && ops.includes(this.peek().value)) {
      const op = this.next();
      const right = nextFn.call(this);
      left = { kind: 'Binary', op: op.value, left, right, line: op.line };
    }
    return left;
  }

  parseOr() {
    let left = this.parseAnd();
    while (this.match('||')) {
      const right = this.parseAnd();
      left = { kind: 'Logical', op: '||', left, right, line: left.line };
    }
    return left;
  }

  parseAnd() {
    let left = this.parseEquality();
    while (this.match('&&')) {
      const right = this.parseEquality();
      left = { kind: 'Logical', op: '&&', left, right, line: left.line };
    }
    return left;
  }

  parseEquality() {
    return this.parseBinaryLevel(this.parseRelational, ['==', '!=']);
  }

  parseRelational() {
    return this.parseBinaryLevel(this.parseAdditive, ['<', '<=', '>', '>=']);
  }

  parseAdditive() {
    return this.parseBinaryLevel(this.parseMultiplicative, ['+', '-']);
  }

  parseMultiplicative() {
    return this.parseBinaryLevel(this.parseUnary, ['*', '/', '%']);
  }

  parseUnary() {
    const token = this.peek();
    if (token.type === 'op' && ['!', '-', '+'].includes(token.value)) {
      this.next();
      return { kind: 'Unary', op: token.value, argument: this.parseUnary(), line: token.line };
    }
    if (token.type === 'op' && (token.value === '++' || token.value === '--')) {
      this.next();
      const target = this.parseUnary();
      if (target.kind !== 'Identifier') throw new SketchError('++ and -- need a variable.', token.line);
      return { kind: 'Update', op: token.value, name: target.name, prefix: true, line: token.line };
    }
    return this.parsePostfix();
  }

  parsePostfix() {
    let expr = this.parsePrimary();
    while (true) {
      if (this.match('(')) {
        const args = [];
        if (!this.at(')')) {
          do {
            args.push(this.parseExpression());
          } while (this.match(','));
        }
        this.expect(')', 'Expected ")" after the arguments.');
        expr = { kind: 'Call', callee: expr, args, line: expr.line };
      } else if (this.match('.')) {
        const prop = this.expectId('Expected a method name after ".".');
        expr = { kind: 'Member', object: expr, property: prop.value, line: prop.line };
      } else if (this.at('[')) {
        throw new SketchError('Arrays are not supported in this sketch subset.', this.peek().line);
      } else if (this.at('++') || this.at('--')) {
        const op = this.next();
        if (expr.kind !== 'Identifier') throw new SketchError('++ and -- need a variable.', op.line);
        expr = { kind: 'Update', op: op.value, name: expr.name, prefix: false, line: op.line };
      } else {
        break;
      }
    }
    return expr;
  }

  parsePrimary() {
    const token = this.peek();
    if (token.type === 'num' || token.type === 'str') {
      this.next();
      return { kind: 'Literal', value: token.value, line: token.line };
    }
    if (token.type === 'id') {
      this.next();
      return { kind: 'Identifier', name: token.value, line: token.line };
    }
    if (this.match('(')) {
      const expr = this.parseExpression();
      this.expect(')', 'Expected ")" after the expression.');
      return expr;
    }
    throw new SketchError(`Unexpected token "${token.value}".`, token.line);
  }
}

/**
 * Parses a sketch. Throws SketchError with a line number on invalid or
 * unsupported syntax. Returns the program AST.
 */
export function compileSketch(code) {
  const prepared = preprocess(code);
  const endLine = Math.max(1, prepared.split('\n').length);
  const tokens = tokenize(prepared);
  const parser = new Parser(tokens, endLine);
  return parser.parseProgram();
}

// ------------------------------------------------------------------ interpreter

class Env {
  constructor(parent = null) {
    this.vars = new Map();
    this.parent = parent;
  }

  define(name, value) {
    this.vars.set(name, value);
  }

  get(name, line) {
    let env = this;
    while (env) {
      if (env.vars.has(name)) return env.vars.get(name);
      env = env.parent;
    }
    throw new SketchRuntimeError(`Unknown name "${name}".`, line);
  }

  set(name, value, line) {
    let env = this;
    while (env) {
      if (env.vars.has(name)) {
        env.vars.set(name, value);
        return value;
      }
      env = env.parent;
    }
    throw new SketchRuntimeError(`Unknown name "${name}".`, line);
  }
}

class ReturnSignal {
  constructor(value) {
    this.value = value;
  }
}

const BREAK = { signal: 'break' };
const CONTINUE = { signal: 'continue' };
const SERIAL = { __serial: true };
const STEP_LIMIT = 60000;
const MAX_LOOP_ITERATIONS_PER_SLICE = 40;
const MAX_CALL_DEPTH = 48;

function truthy(value) {
  if (typeof value === 'number') return value !== 0 && !Number.isNaN(value);
  if (typeof value === 'string') return value.length > 0;
  return Boolean(value);
}

function toNumber(value) {
  if (typeof value === 'number') return Number.isNaN(value) ? 0 : value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function formatNumber(value) {
  if (!Number.isFinite(value)) return String(value);
  if (value === 0) return '0';
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(2);
}

function serialFormat(value) {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return formatNumber(value);
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (value === undefined || value === null) return '';
  if (value && value.__servo) return 'Servo';
  return String(value);
}

function serialBase(value, base) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return serialFormat(value);
  const rounded = Math.trunc(value);
  if (base === 16) return (rounded >>> 0).toString(16).toUpperCase();
  if (base === 2) return (rounded >>> 0).toString(2);
  return formatNumber(value);
}

/**
 * Creates a runnable machine for a compiled program. The caller drives time:
 * call start(now), then advance(now) whenever ready(now) is true. delay() yields
 * a wait timestamp; loops without delay yield step checkpoints so the machine
 * can throw a helpful error instead of locking up the UI.
 */
export function createSketchMachine(program, io) {
  let gen = null;
  let started = false;
  let waitUntil = 0;
  let currentNow = 0;
  let callDepth = 0;
  let globalEnv = null;
  let stepsThisSlice = 0;

  function createGlobals() {
    const env = new Env(null);
    const constants = {
      HIGH: 1, LOW: 0, INPUT: 0, OUTPUT: 1, INPUT_PULLUP: 2,
      LED_BUILTIN: 13, A0: 14, A1: 15, A2: 16, A3: 17,
      DEC: 10, HEX: 16, BIN: 2, PI: Math.PI,
      true: 1, false: 0, Serial: SERIAL,
    };
    for (const [key, value] of Object.entries(constants)) env.define(key, value);
    return env;
  }

  function runtimeError(message, line) {
    return new SketchRuntimeError(message, line || 1);
  }

  function need(name, args, count, line) {
    if (args.length < count) throw runtimeError(`${name}() needs ${count} argument${count === 1 ? '' : 's'}.`, line);
  }

  function binary(op, left, right, line) {
    if (op === '+') {
      if (typeof left === 'string' || typeof right === 'string') return serialFormat(left) + serialFormat(right);
      return toNumber(left) + toNumber(right);
    }
    const a = toNumber(left);
    const b = toNumber(right);
    switch (op) {
      case '-': return a - b;
      case '*': return a * b;
      case '/':
        if (b === 0) throw runtimeError('Division by zero.', line);
        return a / b;
      case '%':
        if (b === 0) throw runtimeError('Division by zero.', line);
        return a % b;
      case '==':
        if (typeof left === 'string' && typeof right === 'string') return left === right ? 1 : 0;
        return a === b ? 1 : 0;
      case '!=':
        if (typeof left === 'string' && typeof right === 'string') return left !== right ? 1 : 0;
        return a !== b ? 1 : 0;
      case '<': return a < b ? 1 : 0;
      case '<=': return a <= b ? 1 : 0;
      case '>': return a > b ? 1 : 0;
      case '>=': return a >= b ? 1 : 0;
      default: throw runtimeError(`Unsupported operator "${op}".`, line);
    }
  }

  function* defaultForType(type) {
    if (type === 'String') return '';
    return 0;
  }

  function* evalDeclarator(decl, env) {
    if (decl.type === 'Servo') return { __servo: true, pin: null, name: decl.name };
    if (!decl.init) return yield* defaultForType(decl.type);
    return yield* evalExpr(decl.init, env);
  }

  function* evalExpr(node, env) {
    switch (node.kind) {
      case 'Literal':
        return node.value;
      case 'Identifier':
        return env.get(node.name, node.line);
      case 'Unary': {
        const value = yield* evalExpr(node.argument, env);
        if (node.op === '!') return truthy(value) ? 0 : 1;
        if (node.op === '-') return -toNumber(value);
        return toNumber(value);
      }
      case 'Update': {
        const old = toNumber(env.get(node.name, node.line));
        const next = old + (node.op === '++' ? 1 : -1);
        env.set(node.name, next, node.line);
        return node.prefix ? next : old;
      }
      case 'Binary': {
        const left = yield* evalExpr(node.left, env);
        const right = yield* evalExpr(node.right, env);
        return binary(node.op, left, right, node.line);
      }
      case 'Logical': {
        const left = yield* evalExpr(node.left, env);
        if (node.op === '&&') {
          if (!truthy(left)) return 0;
          return truthy(yield* evalExpr(node.right, env)) ? 1 : 0;
        }
        if (truthy(left)) return 1;
        return truthy(yield* evalExpr(node.right, env)) ? 1 : 0;
      }
      case 'Conditional': {
        const test = yield* evalExpr(node.test, env);
        return yield* evalExpr(truthy(test) ? node.consequent : node.alternate, env);
      }
      case 'Assign': {
        let value = yield* evalExpr(node.value, env);
        if (node.op !== '=') {
          const current = env.get(node.name, node.line);
          value = binary(node.op[0], current, value, node.line);
        }
        env.set(node.name, value, node.line);
        return value;
      }
      case 'Call':
        return yield* evalCall(node, env);
      default:
        throw runtimeError('Unsupported expression.', node.line);
    }
  }

  function* dispatchSerial(method, args, line) {
    if (method === 'begin') return 0;
    if (method === 'print' || method === 'println') {
      let text = '';
      if (args.length) {
        text = args.length > 1 && typeof args[0] === 'number' ? serialBase(args[0], args[1]) : serialFormat(args[0]);
      }
      if (method === 'println') text += '\n';
      io.serialWrite(text);
      return 0;
    }
    if (method === 'available') return 0;
    if (method === 'read') return -1;
    if (method === 'flush') return 0;
    throw runtimeError(`Serial.${method}() is not supported in this sketch subset.`, line);
  }

  function* dispatchServo(target, method, args, line) {
    if (method === 'attach') {
      need('attach', args, 1, line);
      const pin = toNumber(args[0]);
      target.pin = pin;
      io.servoAttach(pin);
      return 0;
    }
    if (method === 'write') {
      need('write', args, 1, line);
      if (target.pin === null) {
        io.warn({ code: 'servo-no-attach' });
        return 0;
      }
      io.servoWrite(target.pin, toNumber(args[0]));
      return 0;
    }
    if (method === 'detach') {
      target.pin = null;
      return 0;
    }
    throw runtimeError(`Servo.${method}() is not supported in this sketch subset.`, line);
  }

  function* evalCall(node, env) {
    if (node.callee.kind === 'Member') {
      const objectNode = node.callee.object;
      if (objectNode.kind !== 'Identifier') throw runtimeError('Only Serial and Servo methods can be called.', node.line);
      const target = env.get(objectNode.name, objectNode.line);
      const args = [];
      for (const arg of node.args) args.push(yield* evalExpr(arg, env));
      if (target === SERIAL) return yield* dispatchSerial(node.callee.property, args, node.line);
      if (target && target.__servo) return yield* dispatchServo(target, node.callee.property, args, node.line);
      throw runtimeError(`Unknown method "${objectNode.name}.${node.callee.property}()".`, node.line);
    }
    if (node.callee.kind !== 'Identifier') throw runtimeError('This expression cannot be called.', node.line);
    const name = node.callee.name;
    const args = [];
    for (const arg of node.args) args.push(yield* evalExpr(arg, env));

    if (BUILTINS.has(name)) {
      switch (name) {
        case 'pinMode':
          need(name, args, 2, node.line);
          io.pinMode(toNumber(args[0]), toNumber(args[1]));
          return 0;
        case 'digitalWrite':
          need(name, args, 2, node.line);
          io.digitalWrite(toNumber(args[0]), truthy(args[1]) ? 1 : 0);
          return 0;
        case 'digitalRead':
          need(name, args, 1, node.line);
          return io.digitalRead(toNumber(args[0]));
        case 'analogRead':
          need(name, args, 1, node.line);
          return io.analogRead(toNumber(args[0]));
        case 'analogWrite':
          need(name, args, 2, node.line);
          io.analogWrite(toNumber(args[0]), toNumber(args[1]));
          return 0;
        case 'delay': {
          need(name, args, 1, node.line);
          yield { type: 'delay', ms: Math.max(0, toNumber(args[0])), line: node.line };
          return 0;
        }
        case 'millis':
          return Math.floor(currentNow);
        case 'micros':
          return Math.floor(currentNow * 1000);
        case 'tone':
          need(name, args, 2, node.line);
          io.tone(toNumber(args[0]), toNumber(args[1]), args.length > 2 ? toNumber(args[2]) : 0, currentNow);
          return 0;
        case 'noTone':
          need(name, args, 1, node.line);
          io.noTone(toNumber(args[0]));
          return 0;
        case 'min':
          need(name, args, 2, node.line);
          return Math.min(toNumber(args[0]), toNumber(args[1]));
        case 'max':
          need(name, args, 2, node.line);
          return Math.max(toNumber(args[0]), toNumber(args[1]));
        case 'abs':
          need(name, args, 1, node.line);
          return Math.abs(toNumber(args[0]));
        case 'round':
          need(name, args, 1, node.line);
          return Math.round(toNumber(args[0]));
        case 'floor':
          need(name, args, 1, node.line);
          return Math.floor(toNumber(args[0]));
        case 'ceil':
          need(name, args, 1, node.line);
          return Math.ceil(toNumber(args[0]));
        case 'sqrt':
          need(name, args, 1, node.line);
          return Math.sqrt(Math.max(0, toNumber(args[0])));
        case 'sq':
          need(name, args, 1, node.line);
          return toNumber(args[0]) ** 2;
        case 'pow':
          need(name, args, 2, node.line);
          return toNumber(args[0]) ** toNumber(args[1]);
        case 'constrain': {
          need(name, args, 3, node.line);
          const value = toNumber(args[0]);
          const a = toNumber(args[1]);
          const b = toNumber(args[2]);
          return Math.min(Math.max(value, Math.min(a, b)), Math.max(a, b));
        }
        case 'map': {
          need(name, args, 5, node.line);
          const value = toNumber(args[0]);
          const inMin = toNumber(args[1]);
          const inMax = toNumber(args[2]);
          const outMin = toNumber(args[3]);
          const outMax = toNumber(args[4]);
          if (inMax === inMin) return outMin;
          return outMin + ((value - inMin) * (outMax - outMin)) / (inMax - inMin);
        }
        case 'random': {
          if (!args.length) return Math.floor(Math.random() * 2147483647);
          if (args.length === 1) return Math.floor(Math.random() * Math.max(0, toNumber(args[0])));
          const low = toNumber(args[0]);
          const high = toNumber(args[1]);
          return Math.floor(Math.random() * (high - low) + low);
        }
        case 'randomSeed':
          return 0;
        default:
          throw runtimeError(`Unknown function "${name}()".`, node.line);
      }
    }

    const fn = program.functions.get(name);
    if (!fn) throw runtimeError(`Unknown function "${name}()".`, node.line);
    return yield* callUserFunction(fn, args, node.line);
  }

  function* callUserFunction(fn, args, line) {
    if (callDepth >= MAX_CALL_DEPTH) throw runtimeError(`Too many nested calls while running ${fn.name}().`, line);
    callDepth += 1;
    const scope = new Env(globalEnv);
    fn.params.forEach((param, index) => scope.define(param.name, args[index] === undefined ? 0 : args[index]));
    try {
      for (const statement of fn.body.body) yield* execStmt(statement, scope);
      return 0;
    } catch (error) {
      if (error instanceof ReturnSignal) return error.value;
      if (error === BREAK || error === CONTINUE) throw runtimeError('break/continue must be inside a loop.', line);
      throw error;
    } finally {
      callDepth -= 1;
    }
  }

  function* execStmt(node, env) {
    switch (node.kind) {
      case 'Empty':
        return;
      case 'VarDecl':
        for (const decl of node.decls) {
          const value = yield* evalDeclarator(decl, env);
          env.define(decl.name, value);
        }
        return;
      case 'ExprStmt':
        yield* evalExpr(node.expr, env);
        return;
      case 'Block': {
        const scope = new Env(env);
        for (const statement of node.body) yield* execStmt(statement, scope);
        return;
      }
      case 'If': {
        const test = yield* evalExpr(node.test, env);
        if (truthy(test)) yield* execStmt(node.then, env);
        else if (node.else) yield* execStmt(node.else, env);
        return;
      }
      case 'While': {
        while (truthy(yield* evalExpr(node.test, env))) {
          try {
            yield* execStmt(node.body, env);
          } catch (error) {
            if (error === BREAK) break;
            if (error !== CONTINUE) throw error;
          }
          stepsThisSlice += 1;
          if (stepsThisSlice > STEP_LIMIT) throw runtimeError('This loop runs without delay(). Add delay() or use millis().', node.line);
          yield { type: 'step', line: node.line };
        }
        return;
      }
      case 'For': {
        const scope = new Env(env);
        if (node.init) yield* execStmt(node.init, scope);
        while (true) {
          if (node.test && !truthy(yield* evalExpr(node.test, scope))) break;
          try {
            yield* execStmt(node.body, scope);
          } catch (error) {
            if (error === BREAK) break;
            if (error !== CONTINUE) throw error;
          }
          if (node.update) yield* evalExpr(node.update, scope);
          stepsThisSlice += 1;
          if (stepsThisSlice > STEP_LIMIT) throw runtimeError('This loop runs without delay(). Add delay() or use millis().', node.line);
          yield { type: 'step', line: node.line };
        }
        return;
      }
      case 'Return': {
        let value;
        if (node.expr) value = yield* evalExpr(node.expr, env);
        throw new ReturnSignal(value);
      }
      case 'Break':
        throw BREAK;
      case 'Continue':
        throw CONTINUE;
      default:
        throw runtimeError('Unsupported statement.', node.line);
    }
  }

  function* runProgram() {
    for (const declaration of program.globals) yield* execStmt(declaration, globalEnv);
    const setup = program.functions.get('setup');
    if (setup) {
      const scope = new Env(globalEnv);
      try {
        for (const statement of setup.body.body) yield* execStmt(statement, scope);
      } catch (error) {
        if (!(error instanceof ReturnSignal)) {
          if (error === BREAK || error === CONTINUE) throw runtimeError('break/continue must be inside a loop.', setup.line);
          throw error;
        }
      }
    }
    const loop = program.functions.get('loop');
    while (true) {
      const scope = new Env(globalEnv);
      try {
        for (const statement of loop.body.body) yield* execStmt(statement, scope);
      } catch (error) {
        if (!(error instanceof ReturnSignal)) {
          if (error === BREAK || error === CONTINUE) throw runtimeError('break/continue must be inside a loop.', loop.line);
          throw error;
        }
      }
      yield { type: 'loopEnd' };
    }
  }

  function runSlice(now) {
    currentNow = now;
    stepsThisSlice = 0;
    let loopIterations = 0;
    while (true) {
      const result = gen.next();
      if (result.done) {
        waitUntil = Infinity;
        return 'done';
      }
      const value = result.value;
      if (!value) continue;
      if (value.type === 'delay') {
        waitUntil = now + Math.max(0, Number(value.ms) || 0);
        return 'waiting';
      }
      if (value.type === 'loopEnd') {
        loopIterations += 1;
        if (loopIterations >= MAX_LOOP_ITERATIONS_PER_SLICE) {
          waitUntil = now + 1;
          return 'budget';
        }
        continue;
      }
      // Loop back-edges also yield step checkpoints.
    }
  }

  return {
    start(now = 0) {
      if (started) throw runtimeError('A sketch machine can only be started once.');
      globalEnv = createGlobals();
      gen = runProgram();
      started = true;
      waitUntil = now;
      return runSlice(now);
    },
    ready(now) {
      return started && now >= waitUntil;
    },
    get waitUntil() {
      return waitUntil;
    },
    advance(now) {
      if (!started) return 'done';
      return runSlice(now);
    },
  };
}

const BUILTINS = new Set([
  'pinMode', 'digitalWrite', 'digitalRead', 'analogRead', 'analogWrite',
  'delay', 'millis', 'micros', 'tone', 'noTone',
  'min', 'max', 'abs', 'round', 'floor', 'ceil', 'sqrt', 'sq', 'pow',
  'constrain', 'map', 'random', 'randomSeed',
]);
