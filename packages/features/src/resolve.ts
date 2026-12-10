import {
  ANGLE,
  DIMLESS,
  ExprError,
  LENGTH,
  coerce,
  evaluate,
  parse,
  type DocumentUnits,
  type InputValue,
  type Quantity,
} from "@forgecad/document";
import type { InputSpec, InputSpecs, Resolved } from "./types.js";

function isRef(v: unknown): boolean {
  const r = v as { kind?: unknown; name?: unknown; sig?: { point?: unknown; size?: unknown; type?: unknown } };
  return (
    !!r &&
    (r.kind === "edge" || r.kind === "face") &&
    typeof r.name === "string" &&
    !!r.sig &&
    Array.isArray(r.sig.point) &&
    r.sig.point.length === 3 &&
    typeof r.sig.size === "number" &&
    typeof r.sig.type === "string"
  );
}

export interface ResolveError {
  input: string;
  message: string;
}

/** Evaluate a feature's stored inputs against its spec and the parameter values. */
export function resolveInputs<S extends InputSpecs>(
  specs: S,
  stored: Readonly<Record<string, InputValue>>,
  scope: (name: string) => Quantity | undefined,
  units: DocumentUnits,
): { ok: true; value: Resolved<S> } | { ok: false; errors: ResolveError[] } {
  const out: Record<string, unknown> = {};
  const errors: ResolveError[] = [];
  for (const [key, spec] of Object.entries(specs)) {
    const raw = (stored[key] ?? spec.default) as InputValue;
    try {
      out[key] = resolveOne(spec, raw, scope, units);
    } catch (err) {
      errors.push({ input: key, message: `${spec.label}: ${err instanceof Error ? err.message : String(err)}` });
    }
  }
  return errors.length ? { ok: false, errors } : { ok: true, value: out as Resolved<S> };
}

function num(src: InputValue, dims: typeof LENGTH, scope: (n: string) => Quantity | undefined, units: DocumentUnits): number {
  const text = typeof src === "number" ? String(src) : src;
  if (typeof text !== "string" || text.trim() === "") throw new ExprError("a value is required", 0);
  const v = coerce(evaluate(parse(text), scope, units), dims, units);
  if (!Number.isFinite(v)) throw new ExprError("the value is not a finite number", 0);
  return v;
}

function triple(raw: InputValue): readonly [InputValue, InputValue, InputValue] {
  if (!Array.isArray(raw) || raw.length !== 3) throw new ExprError("three values are required (x, y, z)", 0);
  return raw as unknown as [InputValue, InputValue, InputValue];
}

function resolveOne(spec: InputSpec, raw: InputValue, scope: (n: string) => Quantity | undefined, units: DocumentUnits): unknown {
  switch (spec.kind) {
    case "length": {
      const v = num(raw, LENGTH, scope, units);
      if (spec.positive && !(v > 0)) throw new ExprError("must be greater than zero", 0);
      if (spec.min !== undefined && v < spec.min) throw new ExprError(`must be at least ${spec.min * 1000} mm`, 0);
      return v;
    }
    case "angle":
      return num(raw, ANGLE, scope, units);
    case "number": {
      const v = num(raw, DIMLESS, scope, units);
      if (spec.integer && !Number.isInteger(v)) throw new ExprError("must be a whole number", 0);
      if (spec.min !== undefined && v < spec.min) throw new ExprError(`must be at least ${spec.min}`, 0);
      if (spec.max !== undefined && v > spec.max) throw new ExprError(`must be at most ${spec.max}`, 0);
      return v;
    }
    case "boolean":
      if (typeof raw !== "boolean") throw new ExprError("must be yes or no", 0);
      return raw;
    case "enum":
      if (typeof raw !== "string" || !spec.options.some((o) => o.value === raw)) {
        throw new ExprError(`must be one of ${spec.options.map((o) => o.label).join(", ")}`, 0);
      }
      return raw;
    case "point":
      return triple(raw).map((c) => num(c, LENGTH, scope, units)) as unknown as readonly [number, number, number];
    case "direction": {
      const v = triple(raw).map((c) => num(c, DIMLESS, scope, units));
      if (Math.hypot(v[0]!, v[1]!, v[2]!) < 1e-12) throw new ExprError("the direction cannot be zero", 0);
      return v as unknown as readonly [number, number, number];
    }
    case "edges":
      if (!Array.isArray(raw) || !raw.every(isRef)) throw new ExprError("must be a list of edges", 0);
      return raw.map((r) => structuredClone(r));
  }
}
