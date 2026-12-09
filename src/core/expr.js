// A small, safe expression language for adapters.
//
// Expressions are parsed once into an AST and compiled into plain closures, then cached,
// so evaluating `item.score * 2` across 10k rows costs one parse and 10k function calls.
// There is no eval, no `new Function`, no `vm`: only whitelisted helpers and methods can
// run, prototype keys are unreachable, and member access on null/undefined yields undefined.

import { ExprError } from './errors.js';
import { HELPERS, STRING_METHODS, ARRAY_METHODS, NUMBER_METHODS, MATH } from './helpers.js';

const BLOCKED_KEYS = new Set(['__proto__', 'prototype', 'constructor', '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__']);

// ---------------------------------------------------------------- tokenizer

const PUNCT = ['===', '!==', '...', '?.', '??', '==', '!=', '<=', '>=', '&&', '||', '=>',
  '+', '-', '*', '/', '%', '<', '>', '!', '?', ':', '.', ',', '(', ')', '[', ']', '{', '}', '|'];

function isIdStart(c) { return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_' || c === '$'; }
function isIdPart(c) { return isIdStart(c) || (c >= '0' && c <= '9'); }
function isDigit(c) { return c >= '0' && c <= '9'; }

export function tokenize(src) {
  const tokens = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }
    const start = i;
    if (isDigit(c) || (c === '.' && isDigit(src[i + 1] ?? ''))) {
      while (i < n && (isDigit(src[i]) || src[i] === '_')) i++;
      if (src[i] === '.' && isDigit(src[i + 1] ?? '')) { i++; while (i < n && isDigit(src[i])) i++; }
      if (src[i] === 'e' || src[i] === 'E') {
        let j = i + 1;
        if (src[j] === '+' || src[j] === '-') j++;
        if (isDigit(src[j] ?? '')) { i = j; while (i < n && isDigit(src[i])) i++; }
      }
      tokens.push({ t: 'num', v: Number(src.slice(start, i).replaceAll('_', '')), p: start });
      continue;
    }
    if (isIdStart(c)) {
      while (i < n && isIdPart(src[i])) i++;
      tokens.push({ t: 'id', v: src.slice(start, i), p: start });
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      i++;
      let out = '';
      while (i < n && src[i] !== c) {
        if (src[i] === '\\') {
          i++;
          const e = src[i];
          if (e === 'n') out += '\n';
          else if (e === 't') out += '\t';
          else if (e === 'r') out += '\r';
          else if (e === 'u' && /^[0-9a-fA-F]{4}$/.test(src.slice(i + 1, i + 5))) { out += String.fromCharCode(parseInt(src.slice(i + 1, i + 5), 16)); i += 4; }
          else if (e !== undefined) out += e;
          i++;
        } else out += src[i++];
      }
      if (i >= n) throw new ExprError(`Unterminated string in expression: ${src}`);
      i++;
      tokens.push({ t: 'str', v: out, p: start });
      continue;
    }
    const op = PUNCT.find((p) => src.startsWith(p, i));
    if (!op) throw new ExprError(`Unexpected character ${JSON.stringify(c)} at ${i} in expression: ${src}`);
    // `?.` followed by a digit is a ternary + number (a?.5:1), not optional chaining.
    if (op === '?.' && isDigit(src[i + 2] ?? '')) { tokens.push({ t: 'op', v: '?', p: i }); i += 1; continue; }
    tokens.push({ t: 'op', v: op, p: i });
    i += op.length;
  }
  tokens.push({ t: 'eof', p: n });
  return tokens;
}

// ---------------------------------------------------------------- parser

const BINARY_PREC = {
  '??': 1, '||': 1, '&&': 2,
  '==': 3, '!=': 3, '===': 3, '!==': 3,
  '<': 4, '<=': 4, '>': 4, '>=': 4, in: 4,
  '+': 5, '-': 5,
  '*': 6, '/': 6, '%': 6,
};

export function parse(src) {
  const tokens = tokenize(src);
  let pos = 0;
  const peek = (k = 0) => tokens[pos + k];
  const next = () => tokens[pos++];
  const isOp = (v, k = 0) => { const t = tokens[pos + k]; return t.t === 'op' && t.v === v; };
  const expect = (v) => {
    const t = next();
    if (t.t !== 'op' || t.v !== v) throw new ExprError(`Expected "${v}" at ${t.p} in expression: ${src}`);
    return t;
  };

  function parsePipe() {
    let node = parseTernary();
    while (isOp('|')) {
      next();
      const name = next();
      if (name.t !== 'id') throw new ExprError(`Expected filter name after "|" in expression: ${src}`);
      const args = [];
      if (isOp('(')) {
        next();
        if (!isOp(')')) { do { args.push(parseTernary()); } while (isOp(',') && next()); }
        expect(')');
      }
      node = { type: 'filter', name: name.v, input: node, args };
    }
    return node;
  }

  function parseTernary() {
    const test = parseBinary(1);
    if (isOp('?')) {
      next();
      const yes = parseTernary();
      expect(':');
      const no = parseTernary();
      return { type: 'cond', test, yes, no };
    }
    return test;
  }

  function parseBinary(minPrec) {
    let left = parseUnary();
    for (;;) {
      const t = peek();
      const op = t.t === 'op' ? t.v : t.t === 'id' && t.v === 'in' ? 'in' : null;
      const prec = op ? BINARY_PREC[op] : undefined;
      if (prec === undefined || prec < minPrec) return left;
      next();
      const right = parseBinary(prec + 1);
      left = { type: 'bin', op, left, right };
    }
  }

  function parseUnary() {
    if (isOp('!') || isOp('-') || isOp('+')) {
      const op = next().v;
      return { type: 'unary', op, arg: parseUnary() };
    }
    if (peek().t === 'id' && peek().v === 'typeof') { next(); return { type: 'unary', op: 'typeof', arg: parseUnary() }; }
    return parsePostfix(parsePrimary());
  }

  function parsePostfix(node) {
    for (;;) {
      if (isOp('.') || isOp('?.')) {
        next();
        if (isOp('[')) { next(); const prop = parsePipe(); expect(']'); node = { type: 'member', obj: node, prop, computed: true }; continue; }
        if (isOp('(')) { node = { type: 'call', callee: node, args: parseArgs() }; continue; }
        const name = next();
        if (name.t !== 'id') throw new ExprError(`Expected property name at ${name.p} in expression: ${src}`);
        node = { type: 'member', obj: node, prop: { type: 'lit', value: name.v }, computed: false };
      } else if (isOp('[')) {
        next();
        const prop = parsePipe();
        expect(']');
        node = { type: 'member', obj: node, prop, computed: true };
      } else if (isOp('(')) {
        node = { type: 'call', callee: node, args: parseArgs() };
      } else return node;
    }
  }

  function parseArgs() {
    expect('(');
    const args = [];
    if (!isOp(')')) { do { args.push(parseArg()); } while (isOp(',') && next()); }
    expect(')');
    return args;
  }

  // Arguments may be arrow functions: x => x.a, (a, i) => a + i
  function parseArg() {
    if (peek().t === 'id' && isOp('=>', 1)) {
      const name = next().v; next();
      return { type: 'arrow', params: [name], body: parseTernary() };
    }
    if (isOp('(')) {
      let k = 1; const params = [];
      while (peek(k).t === 'id') { params.push(peek(k).v); k++; if (isOp(',', k)) k++; else break; }
      if (isOp(')', k) && isOp('=>', k + 1)) {
        pos += k + 2;
        return { type: 'arrow', params, body: parseTernary() };
      }
    }
    return parseTernary();
  }

  function parsePrimary() {
    const t = next();
    if (t.t === 'num' || t.t === 'str') return { type: 'lit', value: t.v };
    if (t.t === 'id') {
      if (t.v === 'true') return { type: 'lit', value: true };
      if (t.v === 'false') return { type: 'lit', value: false };
      if (t.v === 'null') return { type: 'lit', value: null };
      if (t.v === 'undefined') return { type: 'lit', value: undefined };
      return { type: 'id', name: t.v };
    }
    if (t.t === 'op') {
      if (t.v === '(') { const e = parsePipe(); expect(')'); return e; }
      if (t.v === '[') {
        const items = [];
        if (!isOp(']')) {
          do {
            if (isOp(']')) break;
            if (isOp('...')) { next(); items.push({ type: 'spread', arg: parseTernary() }); }
            else items.push(parseTernary());
          } while (isOp(',') && next());
        }
        expect(']');
        return { type: 'array', items };
      }
      if (t.v === '{') {
        const props = [];
        if (!isOp('}')) {
          do {
            if (isOp('}')) break;
            if (isOp('...')) { next(); props.push({ spread: parseTernary() }); continue; }
            const k = next();
            let key;
            if (k.t === 'id' || k.t === 'str' || k.t === 'num') key = { type: 'lit', value: String(k.v) };
            else if (k.t === 'op' && k.v === '[') { key = parsePipe(); expect(']'); }
            else throw new ExprError(`Bad object key at ${k.p} in expression: ${src}`);
            if (isOp(':')) { next(); props.push({ key, value: parseTernary() }); }
            else if (k.t === 'id') props.push({ key, value: { type: 'id', name: k.v } });
            else throw new ExprError(`Expected ":" at ${peek().p} in expression: ${src}`);
          } while (isOp(',') && next());
        }
        expect('}');
        return { type: 'object', props };
      }
    }
    throw new ExprError(t.t === 'eof' ? `Unexpected end of expression: ${src}` : `Unexpected token "${t.v}" at ${t.p} in expression: ${src}`);
  }

  const ast = parsePipe();
  if (peek().t !== 'eof') throw new ExprError(`Unexpected token "${peek().v}" at ${peek().p} in expression: ${src}`);
  return ast;
}

// ---------------------------------------------------------------- compiler

export function getMember(obj, key) {
  if (obj === null || obj === undefined) return undefined;
  if (typeof key !== 'number') {
    key = String(key);
    if (BLOCKED_KEYS.has(key)) throw new ExprError(`Access to "${key}" is not allowed`);
  }
  if (typeof obj === 'string') {
    if (key === 'length') return obj.length;
    const i = Number(key);
    return Number.isInteger(i) ? (i < 0 ? obj.at(i) : obj[i]) : undefined;
  }
  if (Array.isArray(obj)) {
    if (key === 'length') return obj.length;
    const i = Number(key);
    if (Number.isInteger(i)) return i < 0 ? obj.at(i) : obj[i];
    return undefined;
  }
  if (typeof obj === 'object') return Object.hasOwn(obj, key) ? obj[key] : undefined;
  return undefined;
}

function callMethod(target, name, args) {
  const table = typeof target === 'string' ? STRING_METHODS
    : Array.isArray(target) ? ARRAY_METHODS
      : typeof target === 'number' ? NUMBER_METHODS : null;
  const fn = table && Object.hasOwn(table, name) ? table[name] : null;
  if (fn) return fn(target, ...args);
  if (target && typeof target === 'object' && !Array.isArray(target)) {
    if (target === MATH && Object.hasOwn(MATH, name)) return MATH[name](...args);
    if (target === HELPERS_NS && Object.hasOwn(HELPERS, name)) return HELPERS[name](...args);
    const own = Object.hasOwn(target, name) ? target[name] : undefined;
    if (typeof own === 'function' && own.__sitectlSafe) return own(...args);
  }
  const kind = target === null ? 'null' : Array.isArray(target) ? 'array' : typeof target;
  if (target === null || target === undefined) return undefined;
  throw new ExprError(`Method "${name}" is not available on ${kind}`);
}

const HELPERS_NS = Object.freeze({});

function arith(op, a, b) {
  switch (op) {
    case '+': return a + b;
    case '-': return a - b;
    case '*': return a * b;
    case '/': return a / b;
    case '%': return a % b;
    case '<': return a < b;
    case '<=': return a <= b;
    case '>': return a > b;
    case '>=': return a >= b;
    // Loose equality is almost never wanted in adapters; == behaves like ===
    // except that null and undefined compare equal.
    case '==': return a === b || (a == null && b == null);
    case '!=': return !(a === b || (a == null && b == null));
    case '===': return a === b;
    case '!==': return a !== b;
    case 'in':
      if (Array.isArray(b) || typeof b === 'string') return b.includes(a);
      return b !== null && typeof b === 'object' && Object.hasOwn(b, a);
    default: throw new ExprError(`Unknown operator ${op}`);
  }
}

const JS_GLOBAL = /^(?:[A-Z]\w*|globalThis|window|document|console|process|require|eval|parseInt|parseFloat)$/;

function compileNode(node) {
  switch (node.type) {
    case 'lit': { const v = node.value; return () => v; }
    case 'id': {
      const name = node.name;
      if (name === 'Math') return () => MATH;
      return (s) => {
        if (s.locals && Object.hasOwn(s.locals, name)) return s.locals[name];
        if (Object.hasOwn(s.scope, name)) return s.scope[name];
        if (Object.hasOwn(HELPERS, name)) return HELPERS[name];
        return undefined;
      };
    }
    case 'unary': {
      const arg = compileNode(node.arg);
      switch (node.op) {
        case '!': return (s) => !arg(s);
        case '-': return (s) => -arg(s);
        case '+': return (s) => +arg(s);
        case 'typeof': return (s) => { const v = arg(s); return v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v; };
      }
      break;
    }
    case 'bin': {
      const l = compileNode(node.left);
      const r = compileNode(node.right);
      if (node.op === '&&') return (s) => l(s) && r(s);
      if (node.op === '||') return (s) => l(s) || r(s);
      if (node.op === '??') return (s) => l(s) ?? r(s);
      const op = node.op;
      return (s) => arith(op, l(s), r(s));
    }
    case 'cond': {
      const t = compileNode(node.test), y = compileNode(node.yes), n = compileNode(node.no);
      return (s) => (t(s) ? y(s) : n(s));
    }
    case 'member': {
      const obj = compileNode(node.obj);
      const prop = compileNode(node.prop);
      return (s) => getMember(obj(s), prop(s));
    }
    case 'call': {
      const args = node.args.map(compileNode);
      const evalArgs = (s) => args.map((a) => a(s));
      if (node.callee.type === 'member') {
        const objFn = compileNode(node.callee.obj);
        const propFn = compileNode(node.callee.prop);
        const objName = node.callee.obj.type === 'id' ? node.callee.obj.name : null;
        return (s) => {
          const target = objFn(s);
          const name = String(propFn(s));
          // `Object.keys(x)`, `JSON.parse(x)`...: calling a method on an unknown name is a mistake, not undefined.
          if (target === undefined && objName && JS_GLOBAL.test(objName) && !(s.locals && Object.hasOwn(s.locals, objName)) && !Object.hasOwn(s.scope, objName)) {
            throw new ExprError(`Unknown identifier "${objName}" (no JavaScript globals in expressions; try helpers like keys(), values(), parse_json())`);
          }
          if (BLOCKED_KEYS.has(name)) throw new ExprError(`Access to "${name}" is not allowed`);
          return callMethod(target, name, evalArgs(s));
        };
      }
      if (node.callee.type === 'id') {
        const name = node.callee.name;
        return (s) => {
          const local = s.locals && Object.hasOwn(s.locals, name) ? s.locals[name] : undefined;
          const fn = typeof local === 'function' ? local : Object.hasOwn(HELPERS, name) ? HELPERS[name] : null;
          if (!fn) throw new ExprError(`Unknown function "${name}"`);
          return fn(...evalArgs(s));
        };
      }
      throw new ExprError('Only named functions and methods can be called');
    }
    case 'arrow': {
      const body = compileNode(node.body);
      const params = node.params;
      return (s) => {
        const fn = (...vals) => {
          const locals = Object.create(null);
          if (s.locals) Object.assign(locals, s.locals);
          for (let i = 0; i < params.length; i++) locals[params[i]] = vals[i];
          return body({ scope: s.scope, locals });
        };
        return fn;
      };
    }
    case 'filter': {
      const input = compileNode(node.input);
      const args = node.args.map(compileNode);
      const name = node.name;
      if (!Object.hasOwn(HELPERS, name)) throw new ExprError(`Unknown filter "${name}"`);
      const fn = HELPERS[name];
      return (s) => fn(input(s), ...args.map((a) => a(s)));
    }
    case 'array': {
      const items = node.items.map((it) => (it.type === 'spread' ? { spread: compileNode(it.arg) } : compileNode(it)));
      return (s) => {
        const out = [];
        for (const it of items) {
          if (typeof it === 'function') out.push(it(s));
          else { const v = it.spread(s); if (v != null) out.push(...(Array.isArray(v) ? v : [v])); }
        }
        return out;
      };
    }
    case 'object': {
      const props = node.props.map((p) => (p.spread ? { spread: compileNode(p.spread) } : { key: compileNode(p.key), value: compileNode(p.value) }));
      return (s) => {
        const out = {};
        for (const p of props) {
          if (p.spread) { const v = p.spread(s); if (v && typeof v === 'object') for (const k of Object.keys(v)) if (!BLOCKED_KEYS.has(k)) out[k] = v[k]; continue; }
          const k = String(p.key(s));
          if (BLOCKED_KEYS.has(k)) throw new ExprError(`Key "${k}" is not allowed`);
          out[k] = p.value(s);
        }
        return out;
      };
    }
  }
  throw new ExprError(`Cannot compile node ${node.type}`);
}

const cache = new Map();
const CACHE_MAX = 5000;

/** Compile an expression string to `(scope) => value`. Results are memoised. */
export function compile(src) {
  let fn = cache.get(src);
  if (fn) return fn;
  const compiled = compileNode(parse(src));
  fn = (scope = {}) => compiled({ scope, locals: null });
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(src, fn);
  return fn;
}

/** Evaluate an expression against a scope object (args, item, index, data, vars...). */
export function evaluate(src, scope) {
  return compile(src)(scope);
}
