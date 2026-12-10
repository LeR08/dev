/**
 * Expressions with units (SKT-03, PRT-20): `width/2 + 3`, `2*D + 5 mm`,
 * `atan(h / w)`, `30deg`. Parsed to an AST, then evaluated with dimensional
 * analysis. Values are SI (metres, radians).
 *
 * Bare numbers follow SolidWorks: in a length field `5` means 5 mm in a
 * millimetre part, and in `2*D + 5` the 5 takes the unit of `2*D`.
 */
import {
  ANGLE,
  DIMLESS,
  UNITS,
  describeDims,
  divDims,
  documentFactor,
  isDimless,
  mulDims,
  powDims,
  sameDims,
  type Dims,
  type DocumentUnits,
} from "./units.js";

// ------------------------------------------------------------------ AST

export type Expr =
  | { kind: "num"; value: number; unit: string | null; pos: number }
  | { kind: "ident"; name: string; pos: number }
  | { kind: "call"; name: string; args: Expr[]; pos: number }
  | { kind: "unary"; op: "-" | "+"; arg: Expr; pos: number }
  | { kind: "binary"; op: "+" | "-" | "*" | "/" | "^"; left: Expr; right: Expr; pos: number };

export class ExprError extends Error {
  constructor(
    message: string,
    readonly pos: number,
  ) {
    super(message);
    this.name = "ExprError";
  }
}

// ------------------------------------------------------------- tokenizer

type Token =
  | { t: "num"; v: number; pos: number }
  | { t: "id"; v: string; pos: number }
  | { t: "op"; v: string; pos: number }
  | { t: "end"; pos: number };

const IDENT_START = /[A-Za-z_À-ɏµ°"]/;
const IDENT_PART = /[A-Za-z0-9_À-ɏµ]/;

export function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(c)) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i));
      if (!m) throw new ExprError(`Unexpected "${c}"`, i);
      out.push({ t: "num", v: Number(m[0]), pos: i });
      i += m[0].length;
      continue;
    }
    if (c === "°" || c === '"') {
      out.push({ t: "id", v: c, pos: i });
      i++;
      continue;
    }
    if (IDENT_START.test(c)) {
      let j = i + 1;
      while (j < src.length && IDENT_PART.test(src[j]!)) j++;
      out.push({ t: "id", v: src.slice(i, j), pos: i });
      i = j;
      continue;
    }
    if ("+-*/^(),".includes(c)) {
      out.push({ t: "op", v: c, pos: i });
      i++;
      continue;
    }
    throw new ExprError(`Unexpected "${c}"`, i);
  }
  out.push({ t: "end", pos: src.length });
  return out;
}

// ---------------------------------------------------------------- parser

export function parse(src: string): Expr {
  const toks = tokenize(src);
  let k = 0;
  const peek = () => toks[k]!;
  const next = () => toks[k++]!;
  const isOp = (v: string) => {
    const t = peek();
    return t.t === "op" && t.v === v;
  };
  const expect = (v: string) => {
    const t = next();
    if (t.t !== "op" || t.v !== v) throw new ExprError(`Expected "${v}"`, t.pos);
  };

  const expr = (): Expr => {
    let left = term();
    while (isOp("+") || isOp("-")) {
      const t = next() as { v: "+" | "-"; pos: number };
      left = { kind: "binary", op: t.v, left, right: term(), pos: t.pos };
    }
    return left;
  };
  const term = (): Expr => {
    let left = unary();
    for (;;) {
      if (isOp("*") || isOp("/")) {
        const t = next() as { v: "*" | "/"; pos: number };
        left = { kind: "binary", op: t.v, left, right: unary(), pos: t.pos };
        continue;
      }
      const p = peek();
      // Unit after any operand: "pi rad", "(a + b) mm" = operand × 1 unit.
      if (p.t === "id" && p.v in UNITS) {
        next();
        left = { kind: "binary", op: "*", left, right: { kind: "num", value: 1, unit: p.v, pos: p.pos }, pos: p.pos };
        continue;
      }
      // Implicit multiplication: "2 pi", "2(a+b)".
      if (left.kind !== "ident" && left.kind !== "call" && (p.t === "id" || (p.t === "op" && p.v === "("))) {
        left = { kind: "binary", op: "*", left, right: unary(), pos: p.pos };
        continue;
      }
      return left;
    }
    return left;
  };
  const unary = (): Expr => {
    if (isOp("-") || isOp("+")) {
      const t = next() as { v: "-" | "+"; pos: number };
      return { kind: "unary", op: t.v, arg: unary(), pos: t.pos };
    }
    return power();
  };
  const power = (): Expr => {
    const base = primary();
    if (isOp("^")) {
      const t = next();
      return { kind: "binary", op: "^", left: base, right: unary(), pos: t.pos };
    }
    return base;
  };
  const primary = (): Expr => {
    const t = next();
    if (t.t === "num") {
      const u = peek();
      if (u.t === "id" && u.v in UNITS) {
        next();
        return { kind: "num", value: t.v, unit: u.v, pos: t.pos };
      }
      return { kind: "num", value: t.v, unit: null, pos: t.pos };
    }
    if (t.t === "id") {
      if (isOp("(")) {
        next();
        const args: Expr[] = [];
        if (!isOp(")")) {
          args.push(expr());
          while (isOp(",")) {
            next();
            args.push(expr());
          }
        }
        expect(")");
        return { kind: "call", name: t.v, args, pos: t.pos };
      }
      return { kind: "ident", name: t.v, pos: t.pos };
    }
    if (t.t === "op" && t.v === "(") {
      const e = expr();
      expect(")");
      return e;
    }
    throw new ExprError(t.t === "end" ? "Expression is incomplete" : `Unexpected "${t.v}"`, t.pos);
  };

  const result = expr();
  const end = peek();
  if (end.t !== "end") throw new ExprError(`Unexpected "${"v" in end ? end.v : ""}"`, end.pos);
  return result;
}

/** Identifiers an expression refers to (parameters; constants and functions excluded). */
export function identifiers(e: Expr, out = new Set<string>()): Set<string> {
  switch (e.kind) {
    case "ident":
      if (!(e.name in CONSTANTS)) out.add(e.name);
      break;
    case "call":
      e.args.forEach((a) => identifiers(a, out));
      break;
    case "unary":
      identifiers(e.arg, out);
      break;
    case "binary":
      identifiers(e.left, out);
      identifiers(e.right, out);
      break;
  }
  return out;
}

// ------------------------------------------------------------- evaluator

/** A value with dimensions. `bare` marks plain numbers written without a unit. */
export interface Quantity {
  value: number;
  dims: Dims;
  bare: boolean;
}

export type Scope = (name: string) => Quantity | undefined;

const CONSTANTS: Record<string, Quantity> = {
  pi: { value: Math.PI, dims: DIMLESS, bare: true },
  PI: { value: Math.PI, dims: DIMLESS, bare: true },
  e: { value: Math.E, dims: DIMLESS, bare: true },
};

export function evaluate(e: Expr, scope: Scope, units: DocumentUnits): Quantity {
  const ev = (x: Expr): Quantity => evaluate(x, scope, units);
  switch (e.kind) {
    case "num": {
      if (e.unit === null) return { value: e.value, dims: DIMLESS, bare: true };
      const [f, dims] = UNITS[e.unit]!;
      return { value: e.value * f, dims, bare: false };
    }
    case "ident": {
      const c = CONSTANTS[e.name];
      if (c) return c;
      const v = scope(e.name);
      if (!v) throw new ExprError(`Unknown parameter "${e.name}"`, e.pos);
      return v;
    }
    case "unary": {
      const a = ev(e.arg);
      return e.op === "-" ? { ...a, value: -a.value } : a;
    }
    case "call":
      return call(e, e.args.map(ev), units);
    case "binary": {
      const a = ev(e.left);
      const b = ev(e.right);
      switch (e.op) {
        case "+":
        case "-": {
          const [x, y] = reconcile(a, b, units, e.pos);
          return { value: e.op === "+" ? x.value + y.value : x.value - y.value, dims: x.dims, bare: x.bare && y.bare };
        }
        case "*":
          return { value: a.value * b.value, dims: mulDims(a.dims, b.dims), bare: a.bare && b.bare };
        case "/":
          if (b.value === 0) throw new ExprError("Division by zero", e.pos);
          return { value: a.value / b.value, dims: divDims(a.dims, b.dims), bare: a.bare && b.bare };
        case "^": {
          if (!isDimless(b.dims)) throw new ExprError("An exponent must be a plain number", e.pos);
          if (!isDimless(a.dims) && !Number.isInteger(b.value)) {
            throw new ExprError("A quantity with units can only be raised to a whole power", e.pos);
          }
          return { value: a.value ** b.value, dims: powDims(a.dims, b.value), bare: a.bare };
        }
      }
    }
  }
}

/** Make two operands of + or - compatible; a bare number adopts the other's unit in document units. */
function reconcile(a: Quantity, b: Quantity, units: DocumentUnits, pos: number): [Quantity, Quantity] {
  if (sameDims(a.dims, b.dims)) return [a, b];
  const adopt = (bare: Quantity, other: Quantity): Quantity | null => {
    if (!bare.bare || !isDimless(bare.dims)) return null;
    const f = documentFactor(other.dims, units);
    return f === null ? null : { value: bare.value * f, dims: other.dims, bare: false };
  };
  const a2 = adopt(a, b);
  if (a2) return [a2, b];
  const b2 = adopt(b, a);
  if (b2) return [a, b2];
  throw new ExprError(`Cannot add ${describeDims(a.dims)} and ${describeDims(b.dims)}`, pos);
}

const plain = (v: number): Quantity => ({ value: v, dims: DIMLESS, bare: false });

function call(e: Extract<Expr, { kind: "call" }>, args: Quantity[], units: DocumentUnits): Quantity {
  const arity = (n: number) => {
    if (args.length !== n) throw new ExprError(`${e.name}() takes ${n} argument${n > 1 ? "s" : ""}`, e.pos);
  };
  /** Trig input: an angle, or a bare number in document angle units. */
  const angleArg = (q: Quantity): number => {
    if (sameDims(q.dims, ANGLE)) return q.value;
    if (isDimless(q.dims)) return q.bare ? q.value * documentFactor(ANGLE, units)! : q.value;
    throw new ExprError(`${e.name}() needs an angle, got ${describeDims(q.dims)}`, e.pos);
  };
  const ratioArg = (q: Quantity): number => {
    if (!isDimless(q.dims)) throw new ExprError(`${e.name}() needs a plain number, got ${describeDims(q.dims)}`, e.pos);
    return q.value;
  };
  const angle = (v: number): Quantity => ({ value: v, dims: ANGLE, bare: false });
  const same = (fn: (...v: number[]) => number): Quantity => {
    if (args.length === 0) throw new ExprError(`${e.name}() needs arguments`, e.pos);
    let base = args[0]!;
    for (const a of args.slice(1)) [base] = reconcile(base, a, units, e.pos);
    const vals = args.map((a) => reconcile(base, a, units, e.pos)[1].value);
    return { value: fn(...vals), dims: base.dims, bare: args.every((a) => a.bare) };
  };

  switch (e.name) {
    case "sin":
      arity(1);
      return plain(Math.sin(angleArg(args[0]!)));
    case "cos":
      arity(1);
      return plain(Math.cos(angleArg(args[0]!)));
    case "tan":
      arity(1);
      return plain(Math.tan(angleArg(args[0]!)));
    case "asin":
      arity(1);
      return angle(Math.asin(ratioArg(args[0]!)));
    case "acos":
      arity(1);
      return angle(Math.acos(ratioArg(args[0]!)));
    case "atan":
      arity(1);
      return angle(Math.atan(ratioArg(args[0]!)));
    case "atan2": {
      arity(2);
      const [y, x] = reconcile(args[0]!, args[1]!, units, e.pos);
      return angle(Math.atan2(y.value, x.value));
    }
    case "sqrt": {
      arity(1);
      const a = args[0]!;
      if (a.dims.L % 2 !== 0 || a.dims.A % 2 !== 0) throw new ExprError(`sqrt() of ${describeDims(a.dims)} has no unit`, e.pos);
      if (a.value < 0) throw new ExprError("sqrt() of a negative number", e.pos);
      return { value: Math.sqrt(a.value), dims: powDims(a.dims, 0.5), bare: a.bare };
    }
    case "abs":
      arity(1);
      return { ...args[0]!, value: Math.abs(args[0]!.value) };
    case "min":
      return same(Math.min);
    case "max":
      return same(Math.max);
    case "round":
    case "floor":
    case "ceil": {
      arity(1);
      const a = args[0]!;
      const f = isDimless(a.dims) ? 1 : (documentFactor(a.dims, units) ?? 1);
      return { ...a, value: Math[e.name](a.value / f) * f };
    }
    default:
      throw new ExprError(`Unknown function "${e.name}"`, e.pos);
  }
}

/**
 * Evaluate for a field of known dimensions. A bare result is read in
 * document units; a result of other dimensions is an error.
 */
export function coerce(q: Quantity, expected: Dims, units: DocumentUnits): number {
  if (sameDims(q.dims, expected)) return q.value;
  if (isDimless(q.dims) && q.bare) {
    const f = documentFactor(expected, units);
    if (f !== null) return q.value * f;
  }
  if (isDimless(expected) && isDimless(q.dims)) return q.value;
  throw new ExprError(`Expected ${describeDims(expected)}, got ${describeDims(q.dims)}`, 0);
}

/** Rename identifier `from` to `to` in an expression's source text, keeping its formatting. */
export function renameIdentifier(src: string, from: string, to: string): string {
  let toks: Token[];
  try {
    toks = tokenize(src);
  } catch {
    return src;
  }
  let out = "";
  let last = 0;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]!;
    if (t.t !== "id" || t.v !== from) continue;
    const prev = toks[i - 1];
    if (prev?.t === "num" && t.v in UNITS) continue; // it is a unit suffix
    out += src.slice(last, t.pos) + to;
    last = t.pos + from.length;
  }
  return out + src.slice(last);
}
