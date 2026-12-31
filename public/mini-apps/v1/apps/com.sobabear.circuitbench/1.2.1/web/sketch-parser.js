/**
 * Lexer, parser and static checks for the Arduino C++ subset. Everything a real compiler would
 * reject and we can detect cheaply is a SketchError with a line number.
 */
import { SketchError } from './sketch-values.js';
import { LIBRARY_CONSTANTS, LIBRARY_TYPES } from './sketch-libs.js';

const NAMED_TYPES = {
  void: 'void', float: 'float', double: 'float', bool: 'bool', boolean: 'bool', byte: 'byte', String: 'String',
  word: 'uint', size_t: 'uint', uint8_t: 'byte', int8_t: 'int8', uint16_t: 'uint', int16_t: 'int',
  uint32_t: 'ulong', int32_t: 'long',
  ...Object.fromEntries(LIBRARY_TYPES.map((type) => [type, type])),
};
const INTEGER_WORDS = new Set(['int', 'long', 'short', 'char', 'unsigned', 'signed']);
const QUALIFIERS = new Set(['const', 'static', 'volatile', 'constexpr']);
const UNSUPPORTED_WORDS = new Set(['struct', 'class', 'union', 'typedef', 'template', 'using', 'namespace', 'goto', 'try', 'new', 'delete']);
const ASSIGN_OPS = ['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>='];
const THREE = ['<<=', '>>='];
const TWO = ['==', '!=', '<=', '>=', '&&', '||', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<', '>>', '->', '::'];
const LOOP_ONLY = 'break/continue must be inside a loop.';

/** Applies conditional directives, collects #define values and keeps every line in place. */
function preprocess(source) {
  const defines = new Map();
  const branches = [];
  const active = () => branches.every((branch) => branch.on);
  const lines = String(source ?? '').replace(/\r\n?/g, '\n').split('\n').map((text, index) => {
    const line = index + 1;
    const directive = /^\s*#\s*(\w+)\s*(.*)$/.exec(text);
    if (!directive) return active() ? text : '';
    const [, name, rest] = directive;
    if (name === 'ifdef' || name === 'ifndef') {
      branches.push({ on: defines.has(rest.trim().split(/\W/)[0]) === (name === 'ifdef'), line });
    } else if (name === 'else' || name === 'endif') {
      if (!branches.length) throw new SketchError(`#${name} without a matching #ifdef.`, line);
      if (name === 'endif') branches.pop();
      else branches.at(-1).on = !branches.at(-1).on;
    } else if (name === 'if' || name === 'elif') {
      throw new SketchError(`#${name} is not supported. Use #ifdef or #ifndef.`, line);
    } else if (active() && name === 'define') {
      const match = /^([A-Za-z_]\w*)(\(?)(.*)$/.exec(rest);
      if (!match) throw new SketchError('#define needs a name.', line);
      if (match[2]) throw new SketchError(`#define ${match[1]}(...) with arguments is not supported. Write a function instead.`, line);
      const tokens = tokenize(match[3]).slice(0, -1);
      if (tokens.at(-1)?.value === ';') tokens.pop();
      defines.set(match[1], tokens);
    } else if (active() && name === 'undef') {
      defines.delete(rest.trim());
    }
    return '';
  });
  if (branches.length) throw new SketchError('Missing #endif.', branches.at(-1).line);
  return { text: lines.join('\n'), defines };
}

function expand(tokens, defines, hidden = []) {
  return tokens.flatMap((token) => {
    if (token.type !== 'id' || !defines.has(token.value) || hidden.includes(token.value)) return [token];
    const body = defines.get(token.value).map((item) => ({ ...item, line: token.line }));
    return expand(body, defines, [...hidden, token.value]);
  });
}

function tokenize(source) {
  const tokens = [];
  let i = 0;
  let line = 1;
  const push = (type, value, at = line) => tokens.push({ type, value, line: at });
  while (i < source.length) {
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
    if (source.startsWith('//', i)) {
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }
    if (source.startsWith('/*', i)) {
      const end = source.indexOf('*/', i + 2);
      if (end < 0) throw new SketchError('Unterminated block comment.', line);
      line += source.slice(i, end).split('\n').length - 1;
      i = end + 2;
      continue;
    }
    const rest = source.slice(i, i + 64);
    const number = /^(?:0[xX][0-9a-fA-F]+|0[bB][01]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/.exec(rest);
    if (number) {
      const text = number[0];
      const suffix = /^[uUlLfF]*/.exec(rest.slice(text.length))[0];
      const radix = /^0[xXbB]/.test(text);
      if (/^\w/.test(rest.slice(text.length + suffix.length))) throw new SketchError(`Invalid number "${/^[\w.]+/.exec(rest)[0]}".`, line);
      const octal = /^0[0-7]+$/.test(text);
      const value = octal ? parseInt(text, 8) : Number(text);
      if (!Number.isFinite(value)) throw new SketchError(`Invalid number "${text}".`, line);
      push(!radix && (/[.eE]/.test(text) || /f/i.test(suffix)) ? 'float' : 'num', value);
      i += text.length + suffix.length;
      continue;
    }
    const word = /^[A-Za-z_]\w*/.exec(source.slice(i, i + 256));
    if (word) {
      // binary.h constants such as B101.
      if (/^B[01]{2,8}$/.test(word[0])) push('num', parseInt(word[0].slice(1), 2));
      else push('id', word[0]);
      i += word[0].length;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const escapes = { n: '\n', t: '\t', r: '\r', 0: '\0' };
      let text = '';
      i += 1;
      while (source[i] !== ch) {
        if (i >= source.length || source[i] === '\n') throw new SketchError('Unterminated string.', line);
        if (source[i] === '\\') {
          i += 1;
          text += escapes[source[i]] ?? source[i] ?? '';
        } else text += source[i];
        i += 1;
      }
      i += 1;
      if (ch === '"') push('str', text);
      else {
        if (text.length !== 1) throw new SketchError(`Use double quotes for text: "${text}".`, line);
        push('char', text.charCodeAt(0));
      }
      continue;
    }
    const op = [source.slice(i, i + 3), source.slice(i, i + 2), ch]
      .find((text) => THREE.includes(text) || TWO.includes(text) || (text.length === 1 && '+-*/%=<>!?:;,.(){}[]&|^~'.includes(text)));
    if (!op) throw new SketchError(`Unexpected character "${ch}".`, line);
    push('op', op);
    i += op.length;
  }
  push('eof', 'end of sketch');
  return tokens;
}

class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.pos = 0;
    this.enums = new Set();
    this.loops = 0;
    this.switches = 0;
  }

  peek(offset = 0) {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }

  next() {
    return this.tokens[this.pos++];
  }

  at(value, offset = 0) {
    const token = this.peek(offset);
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
    // A missing ";" belongs to the line that should have ended, not the next one.
    const line = value === ';' && this.pos ? this.peek(-1).line : token.line;
    throw new SketchError(message || `Expected "${value}" but found "${token.value}".`, line);
  }

  expectId(message) {
    const token = this.peek();
    if (token.type !== 'id') throw new SketchError(message || `Expected a name but found "${token.value}".`, token.line);
    this.pos += 1;
    return token;
  }

  isType(offset = 0) {
    const token = this.peek(offset);
    if (token.type !== 'id') return false;
    return INTEGER_WORDS.has(token.value) || Object.hasOwn(NAMED_TYPES, token.value) || this.enums.has(token.value);
  }

  startsDeclaration() {
    const token = this.peek();
    if (token.type !== 'id') return false;
    return QUALIFIERS.has(token.value) || token.value === 'enum' || (this.isType() && !this.at('(', 1));
  }

  rejectUnsupported() {
    const token = this.peek();
    if (token.type !== 'id') return;
    if (UNSUPPORTED_WORDS.has(token.value)) throw new SketchError(`"${token.value}" is not supported in this simulator.`, token.line);
    if (token.value === 'LiquidCrystal') throw new SketchError('Use LiquidCrystal_I2C lcd(0x27, 16, 2); for the LCD on this board.', token.line);
    if (this.peek(1).type === 'id' && !this.isType() && !QUALIFIERS.has(token.value) && !['return', 'case', 'else', 'do', 'enum'].includes(token.value)) {
      throw new SketchError(`Unknown type "${token.value}".`, token.line);
    }
  }

  /** Reads qualifiers and a type, or returns null. */
  parseTypeHead() {
    const start = this.pos;
    const { line } = this.peek();
    const flags = { const: false, static: false };
    const integer = [];
    let named = null;
    while (this.peek().type === 'id') {
      const { value } = this.peek();
      if (QUALIFIERS.has(value)) {
        if (value === 'const' || value === 'constexpr') flags.const = true;
        if (value === 'static') flags.static = true;
      } else if (INTEGER_WORDS.has(value) && !named) integer.push(value);
      else if (this.isType() && !named && !integer.length) named = value;
      else break;
      this.pos += 1;
    }
    if (this.pos === start) return null;
    let type = named ? NAMED_TYPES[named] || 'int' : null;
    if (integer.length) {
      const unsigned = integer.includes('unsigned');
      if (integer.includes('char')) type = unsigned ? 'byte' : 'char';
      else if (integer.includes('long')) type = unsigned ? 'ulong' : 'long';
      else type = unsigned ? 'uint' : 'int';
    }
    if (!type) throw new SketchError(`Expected a type before "${this.peek().value}".`, this.peek().line);
    let isConst = flags.const;
    while (this.at('*')) {
      if (type !== 'char') throw new SketchError('Pointers are not supported, except char* for text.', line);
      this.next();
      type = 'cstr';
      // const char* text can be pointed at other text.
      isConst = this.match('const');
    }
    if (this.at('&')) throw new SketchError('Reference parameters (&) are not supported. Return a value or use a global variable.', line);
    return { type, isConst, isStatic: flags.static, line };
  }

  parseParams() {
    this.expect('(', 'Expected "(" after function name.');
    const params = [];
    if (this.match(')')) return params;
    if (this.at('void') && this.at(')', 1)) {
      this.pos += 2;
      return params;
    }
    do {
      const { line } = this.peek();
      const head = this.parseTypeHead();
      if (!head) throw new SketchError('Expected a parameter type.', line);
      const name = this.peek().type === 'id' ? this.next().value : null;
      const dims = this.parseDims();
      params.push({ name, line, type: head.type, isConst: head.isConst, dims });
    } while (this.match(','));
    this.expect(')', 'Expected "," or ")" in the parameter list.');
    return params;
  }

  parseDims() {
    const dims = [];
    while (this.match('[')) {
      dims.push(this.at(']') ? null : this.parseAssignment());
      this.expect(']');
    }
    if (dims.length > 2) throw new SketchError('Arrays can have at most two dimensions.', this.peek().line);
    return dims;
  }

  parseInit() {
    const { line } = this.peek();
    if (!this.match('{')) return this.parseAssignment();
    const items = [];
    while (!this.match('}')) {
      items.push(this.parseInit());
      if (!this.at('}')) this.expect(',', 'Expected "," or "}" in the list of values.');
    }
    return { kind: 'InitList', items, line };
  }

  parseVarDeclarators(head) {
    const decls = [];
    do {
      const name = this.expectId('Expected a variable name.');
      const dims = this.parseDims();
      const decl = { name: name.value, line: name.line, type: head.type, isConst: head.isConst, isStatic: head.isStatic, dims, init: null, args: null };
      if (head.type === 'void') throw new SketchError(`"${name.value}" cannot have the type void.`, name.line);
      if (this.match('=')) decl.init = this.parseInit();
      else if (this.at('(')) {
        this.next();
        decl.args = this.parseArgs();
      }
      if (head.type === 'Servo' && (decl.init || decl.args)) throw new SketchError('Declare a Servo without a value, like "Servo arm;".', name.line);
      if (head.isConst && !decl.init && !decl.args) throw new SketchError(`Give "${name.value}" a value, like const int ${name.value} = 9;`, name.line);
      if (dims.includes(null) && !decl.init) throw new SketchError(`Give the array "${name.value}" a size, like ${name.value}[4].`, name.line);
      decls.push(decl);
    } while (this.match(','));
    return { kind: 'VarDecl', decls, line: head.line };
  }

  parseEnum() {
    const { line } = this.next();
    if (this.at('class')) throw new SketchError('"enum class" is not supported. Use enum.', line);
    if (this.peek().type === 'id') {
      const name = this.next().value;
      if (!this.at('{')) {
        if (!this.enums.has(name)) throw new SketchError(`Unknown type "${name}".`, line);
        const result = this.parseVarDeclarators({ type: 'int', isConst: false, isStatic: false, line });
        this.expect(';');
        return result;
      }
      this.enums.add(name);
    }
    this.expect('{');
    const decls = [];
    while (!this.match('}')) {
      const name = this.expectId();
      const previous = decls.at(-1);
      let init = { kind: 'Literal', value: 0, line: name.line };
      if (this.match('=')) init = this.parseAssignment();
      else if (previous) {
        init = { kind: 'Binary', op: '+', left: { kind: 'Identifier', name: previous.name, line: name.line }, right: { kind: 'Literal', value: 1, line: name.line }, line: name.line };
      }
      decls.push({ name: name.value, line: name.line, type: 'int', isConst: true, isStatic: false, dims: [], init, args: null });
      if (!this.at('}')) this.expect(',');
    }
    if (this.peek().type === 'id') decls.push(...this.parseVarDeclarators({ type: 'int', isConst: false, isStatic: false, line }).decls);
    this.expect(';', 'Expected ";" after the enum.');
    return { kind: 'VarDecl', decls, line };
  }

  parseTopLevel() {
    this.rejectUnsupported();
    if (this.at('enum')) return this.parseEnum();
    const head = this.parseTypeHead();
    if (!head) {
      throw new SketchError('Start each top-level item with a type, like "void loop()" or "int led = 9;".', this.peek().line);
    }
    const takesArguments = !this.at(')', 2) && !this.isType(2) && !QUALIFIERS.has(this.peek(2).value);
    const constructs = LIBRARY_TYPES.includes(head.type) || takesArguments;
    if (this.peek().type === 'id' && this.at('(', 1) && !constructs) {
      const name = this.next().value;
      const params = this.parseParams();
      if (this.match(';')) return { kind: 'Prototype' };
      return { kind: 'Function', name, params, body: this.parseBlock(), returnType: head.type, line: head.line };
    }
    const declaration = this.parseVarDeclarators(head);
    this.expect(';', 'Expected ";" after variable declaration.');
    return declaration;
  }

  parseProgram() {
    const program = { globals: [], functions: new Map() };
    while (this.peek().type !== 'eof') {
      if (this.match(';')) continue;
      const item = this.parseTopLevel();
      if (item.kind === 'Function') {
        if (program.functions.has(item.name)) throw new SketchError(`Function "${item.name}" is defined twice.`, item.line);
        if (item.params.some((param) => !param.name)) throw new SketchError(`Name each parameter of ${item.name}().`, item.line);
        program.functions.set(item.name, item);
      } else if (item.kind === 'VarDecl') program.globals.push(item);
    }
    if (!program.functions.has('loop')) {
      throw new SketchError('Define void loop() { ... } so the board can repeat your sketch.', this.peek().line);
    }
    for (const name of ['setup', 'loop']) {
      const fn = program.functions.get(name);
      if (fn && fn.params.length) throw new SketchError(`void ${name}() cannot take parameters.`, fn.line);
    }
    return program;
  }

  parseBlock() {
    const open = this.expect('{', 'Expected "{" to start a block.');
    const body = [];
    while (!this.match('}')) {
      if (this.peek().type === 'eof') throw new SketchError('Missing "}" to close this block.', open.line);
      body.push(this.parseStatement());
    }
    return { kind: 'Block', body, line: open.line };
  }

  parseCondition(name) {
    this.expect('(', `Expected "(" after ${name}.`);
    const test = this.parseExpression();
    this.expect(')', `Expected ")" after the ${name} condition.`);
    return test;
  }

  parseLoopBody() {
    this.loops += 1;
    const body = this.parseStatement();
    this.loops -= 1;
    return body;
  }

  parseStatement() {
    const token = this.peek();
    const { line } = token;
    if (this.match(';')) return { kind: 'Empty', line };
    if (this.at('{')) return this.parseBlock();
    if (this.match('if')) {
      const test = this.parseCondition('if');
      const then = this.parseStatement();
      return { kind: 'If', test, then, else: this.match('else') ? this.parseStatement() : null, line };
    }
    if (this.match('while')) return { kind: 'While', test: this.parseCondition('while'), body: this.parseLoopBody(), line };
    if (this.match('do')) {
      const body = this.parseLoopBody();
      this.expect('while', 'Expected "while" after the do block.');
      const test = this.parseCondition('while');
      this.expect(';', 'Expected ";" after do ... while (...).');
      return { kind: 'DoWhile', test, body, line };
    }
    if (this.match('for')) return this.parseFor(line);
    if (this.match('switch')) return this.parseSwitch(line);
    if (this.match('return')) {
      const expr = this.at(';') ? null : this.parseExpression();
      this.expect(';', 'Expected ";" after return.');
      return { kind: 'Return', expr, line };
    }
    if (this.at('break') || this.at('continue')) {
      const { value } = this.next();
      if (!this.loops && !(value === 'break' && this.switches)) throw new SketchError(LOOP_ONLY, line);
      this.expect(';', `Expected ";" after ${value}.`);
      return { kind: value === 'break' ? 'Break' : 'Continue', line };
    }
    if (this.at('else')) throw new SketchError('"else" without a matching "if".', line);
    if (this.at('case') || this.at('default')) throw new SketchError(`"${token.value}" must be inside a switch.`, line);
    this.rejectUnsupported();
    if (this.at('enum')) return this.parseEnum();
    if (this.startsDeclaration()) {
      const declaration = this.parseVarDeclarators(this.parseTypeHead());
      this.expect(';', 'Expected ";" after variable declaration.');
      return declaration;
    }
    const expr = this.parseExpression();
    this.expect(';', 'Expected ";" after this statement.');
    return { kind: 'ExprStmt', expr, line };
  }

  parseFor(line) {
    this.expect('(', 'Expected "(" after for.');
    let init = null;
    if (!this.at(';')) {
      init = this.startsDeclaration()
        ? this.parseVarDeclarators(this.parseTypeHead())
        : { kind: 'ExprStmt', expr: this.parseExpression(), line };
    }
    this.expect(';', 'Expected ";" after the for initializer.');
    const test = this.at(';') ? null : this.parseExpression();
    this.expect(';', 'Expected ";" after the for condition.');
    const update = this.at(')') ? null : this.parseExpression();
    this.expect(')', 'Expected ")" after the for clauses.');
    return { kind: 'For', init, test, update, body: this.parseLoopBody(), line };
  }

  parseSwitch(line) {
    const value = this.parseCondition('switch');
    this.expect('{', 'Expected "{" after switch (...).');
    const cases = [];
    this.switches += 1;
    while (!this.match('}')) {
      const token = this.peek();
      if (token.type === 'eof') throw new SketchError('Missing "}" to close this switch.', line);
      if (this.match('case')) {
        const test = this.parseConditional();
        this.expect(':', 'Expected ":" after the case value.');
        cases.push({ test, body: [], line: token.line });
      } else if (this.match('default')) {
        this.expect(':', 'Expected ":" after default.');
        cases.push({ test: null, body: [], line: token.line });
      } else if (!cases.length) throw new SketchError('Start a switch with "case".', token.line);
      else cases.at(-1).body.push(this.parseStatement());
    }
    this.switches -= 1;
    return { kind: 'Switch', value, cases, line };
  }

  parseExpression() {
    const first = this.parseAssignment();
    if (!this.at(',')) return first;
    const items = [first];
    while (this.match(',')) items.push(this.parseAssignment());
    return { kind: 'Sequence', items, line: first.line };
  }

  parseAssignment() {
    const left = this.parseConditional();
    const token = this.peek();
    if (token.type !== 'op' || !ASSIGN_OPS.includes(token.value)) return left;
    if (left.kind !== 'Identifier' && left.kind !== 'Index') throw new SketchError('Only variables can be assigned to.', token.line);
    this.next();
    return { kind: 'Assign', op: token.value, target: left, value: this.parseAssignment(), line: token.line };
  }

  parseConditional() {
    const test = this.parseBinary(0);
    if (!this.match('?')) return test;
    const consequent = this.parseAssignment();
    this.expect(':', 'Expected ":" in the ?: expression.');
    return { kind: 'Conditional', test, consequent, alternate: this.parseAssignment(), line: test.line };
  }

  parseBinary(level) {
    if (level === PRECEDENCE.length) return this.parseUnary();
    let left = this.parseBinary(level + 1);
    while (this.peek().type === 'op' && PRECEDENCE[level].includes(this.peek().value)) {
      const op = this.next();
      left = { kind: level < 2 ? 'Logical' : 'Binary', op: op.value, left, right: this.parseBinary(level + 1), line: op.line };
    }
    return left;
  }

  parseUnary() {
    const token = this.peek();
    const { line } = token;
    if (token.type === 'op') {
      if (['!', '-', '+', '~'].includes(token.value)) {
        this.next();
        return { kind: 'Unary', op: token.value, argument: this.parseUnary(), line };
      }
      if (token.value === '++' || token.value === '--') {
        this.next();
        return this.update(token, this.parseUnary(), true);
      }
      if (token.value === '*' || token.value === '&') throw new SketchError('Pointers are not supported in this simulator.', line);
      if (token.value === '(' && (this.isType(1) || this.at('const', 1))) {
        this.next();
        const { type } = this.parseTypeHead();
        this.expect(')', 'Expected ")" after the type.');
        return { kind: 'Cast', type, argument: this.parseUnary(), line };
      }
    }
    return this.parsePostfix();
  }

  update(op, target, prefix) {
    if (target.kind !== 'Identifier' && target.kind !== 'Index') throw new SketchError('++ and -- need a variable.', op.line);
    return { kind: 'Update', op: op.value, target, prefix, line: op.line };
  }

  /** Arguments after "(" up to and including ")". */
  parseArgs() {
    const args = [];
    if (this.match(')')) return args;
    do args.push(this.parseAssignment()); while (this.match(','));
    this.expect(')', 'Expected ")" after the arguments.');
    return args;
  }

  parsePostfix() {
    let expr = this.parsePrimary();
    while (this.peek().type === 'op') {
      const token = this.peek();
      if (this.match('(')) {
        if (expr.kind !== 'Identifier') throw new SketchError('This expression cannot be called.', token.line);
        expr = { kind: 'Call', name: expr.name, args: this.parseArgs(), line: expr.line };
      } else if (this.match('.')) {
        const method = this.expectId('Expected a method name after ".".');
        if (!this.match('(')) throw new SketchError(`"${method.value}" needs parentheses. Fields and structs are not supported.`, method.line);
        expr = { kind: 'Method', object: expr, method: method.value, args: this.parseArgs(), line: method.line };
      } else if (this.match('[')) {
        const index = this.parseExpression();
        this.expect(']');
        expr = { kind: 'Index', object: expr, index, line: token.line };
      } else if (this.match('++') || this.match('--')) expr = this.update(token, expr, false);
      else break;
    }
    return expr;
  }

  parsePrimary() {
    const token = this.peek();
    const { line } = token;
    if (token.type === 'num') {
      this.next();
      return { kind: 'Literal', value: token.value, line };
    }
    if (token.type === 'float' || token.type === 'char') {
      this.next();
      return { kind: token.type === 'float' ? 'Float' : 'Char', value: token.value, line };
    }
    if (token.type === 'str') {
      let value = '';
      while (this.peek().type === 'str') value += this.next().value;
      return { kind: 'Literal', value, line };
    }
    if (this.match('(')) {
      const expr = this.parseExpression();
      this.expect(')', 'Expected ")" after the expression.');
      return expr;
    }
    if (this.match('sizeof')) {
      this.expect('(', 'Expected "(" after sizeof.');
      const node = { kind: 'Sizeof', type: null, argument: null, line };
      if (this.isType()) node.type = this.parseTypeHead().type;
      else node.argument = this.parseExpression();
      this.expect(')');
      return node;
    }
    if (this.isType()) {
      const { type } = this.parseTypeHead();
      this.expect('(', `Expected a value, but found the type "${token.value}".`);
      const args = this.parseArgs();
      if (LIBRARY_TYPES.includes(type)) return { kind: 'New', type, args, line };
      if (type === 'String') return { kind: 'Call', name: 'String', args, line };
      if (args.length !== 1) throw new SketchError(`${token.value}() needs one value.`, line);
      return { kind: 'Cast', type, argument: args[0], line };
    }
    if (token.type === 'id') {
      this.next();
      return { kind: 'Identifier', name: token.value, line };
    }
    throw new SketchError(`Unexpected token "${token.value}".`, line);
  }
}

// Lowest to highest.
const PRECEDENCE = [
  ['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '<=', '>', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%'],
];

export const CONSTANTS = {
  HIGH: 1, LOW: 0, INPUT: 0, OUTPUT: 1, INPUT_PULLUP: 2, LED_BUILTIN: 13,
  A0: 14, A1: 15, A2: 16, A3: 17, A4: 18, A5: 19, SDA: 18, SCL: 19,
  DEC: 10, HEX: 16, OCT: 8, BIN: 2, B0: 0, B1: 1,
  CHANGE: 1, FALLING: 2, RISING: 3, true: 1, false: 0,
  ...LIBRARY_CONSTANTS,
};
export const FLOAT_CONSTANTS = { PI: Math.PI, TWO_PI: Math.PI * 2, HALF_PI: Math.PI / 2, DEG_TO_RAD: Math.PI / 180, RAD_TO_DEG: 180 / Math.PI };

/** Finds unknown names, duplicate declarations, const writes and wrong argument counts. */
function check(program, builtins) {
  const root = { names: new Map(), parent: null };
  for (const name of [...Object.keys(CONSTANTS), ...Object.keys(FLOAT_CONSTANTS), 'Serial', 'Wire']) root.names.set(name, { isConst: true });
  const globals = { names: new Map(), parent: root };

  const find = (scope, name) => {
    for (let at = scope; at; at = at.parent) if (at.names.has(name)) return at.names.get(name);
    return null;
  };
  const declare = (scope, item) => {
    if (scope.names.has(item.name)) throw new SketchError(`"${item.name}" is already declared here.`, item.line);
    scope.names.set(item.name, item);
  };
  const writable = (target, scope) => {
    let base = target;
    while (base.kind === 'Index') base = base.object;
    if (base.kind !== 'Identifier') return;
    if (find(scope, base.name)?.isConst) throw new SketchError(`"${base.name}" is const, so it cannot change.`, target.line);
  };

  function visit(node, scope) {
    if (!node) return;
    switch (node.kind) {
      case 'Identifier':
        if (!find(scope, node.name) && !program.functions.has(node.name)) throw new SketchError(`Unknown name "${node.name}".`, node.line);
        return;
      case 'Call': {
        const fn = program.functions.get(node.name);
        if (!fn && !builtins.has(node.name)) throw new SketchError(`Unknown function "${node.name}()".`, node.line);
        if (fn && fn.params.length !== node.args.length) {
          throw new SketchError(`${node.name}() takes ${fn.params.length} argument${fn.params.length === 1 ? '' : 's'}, but got ${node.args.length}.`, node.line);
        }
        break;
      }
      case 'Assign':
      case 'Update':
        writable(node.target, scope);
        break;
      case 'VarDecl':
        for (const decl of node.decls) {
          for (const part of [...decl.dims, decl.init, ...(decl.args || [])]) visit(part, scope);
          declare(scope, decl);
        }
        return;
      case 'Block':
      case 'For':
      case 'Switch':
        scope = { names: new Map(), parent: scope };
        break;
      default:
    }
    for (const key of ['object', 'index', 'target', 'argument', 'value', 'left', 'right', 'init', 'test', 'consequent', 'alternate', 'expr', 'then', 'else', 'update']) {
      if (node[key] && typeof node[key] === 'object') visit(node[key], scope);
    }
    for (const list of [node.args, node.items, node.cases]) for (const item of list || []) visit(item, scope);
    if (Array.isArray(node.body)) for (const item of node.body) visit(item, scope);
    else visit(node.body, scope);
  }

  for (const declaration of program.globals) visit(declaration, globals);
  for (const fn of program.functions.values()) {
    const scope = { names: new Map(), parent: globals };
    for (const param of fn.params) declare(scope, param);
    for (const statement of fn.body.body) visit(statement, scope);
  }
}

/** Parses and checks a sketch. Throws SketchError with a line number. */
export function parseSketch(code, builtins) {
  const { text, defines } = preprocess(code);
  const program = new Parser(expand(tokenize(text), defines)).parseProgram();
  check(program, builtins);
  return program;
}
