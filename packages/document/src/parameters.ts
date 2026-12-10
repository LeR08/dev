import { ExprError, evaluate, identifiers, parse, type Expr, type Quantity } from "./expr.js";
import type { DocumentUnits } from "./units.js";

/** PRT-20: a named global parameter (SolidWorks "global variable"). */
export interface Parameter {
  name: string;
  /** Expression source, e.g. "2*D + 5" or "12.5 mm". */
  expr: string;
  comment?: string;
}

export type ParameterResult =
  | { ok: true; quantity: Quantity }
  | { ok: false; error: string };

export const PARAMETER_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED = new Set(["pi", "PI", "e", "mm", "cm", "m", "in", "ft", "um", "deg", "rad"]);

export function checkParameterName(name: string, existing: readonly Parameter[], self?: string): string | null {
  if (!PARAMETER_NAME.test(name)) return "A parameter name starts with a letter and has only letters, digits and _";
  if (RESERVED.has(name)) return `"${name}" is reserved (unit or constant)`;
  if (existing.some((p) => p.name === name && p.name !== self)) return `A parameter "${name}" already exists`;
  return null;
}

/**
 * Evaluate every parameter in dependency order. Errors (syntax, unknown
 * names, cycles, unit mismatches) are reported per parameter; parameters
 * depending on a failed one fail too, with a message naming it.
 */
export function evaluateParameters(params: readonly Parameter[], units: DocumentUnits): Map<string, ParameterResult> {
  const results = new Map<string, ParameterResult>();
  const parsed = new Map<string, Expr | ExprError>();
  for (const p of params) {
    try {
      parsed.set(p.name, parse(p.expr));
    } catch (err) {
      parsed.set(p.name, err instanceof ExprError ? err : new ExprError(String(err), 0));
    }
  }
  const visiting = new Set<string>();

  const visit = (name: string, chain: string[]): ParameterResult => {
    const done = results.get(name);
    if (done) return done;
    const ast = parsed.get(name);
    if (!ast) return { ok: false, error: `Unknown parameter "${name}"` };
    if (visiting.has(name)) {
      const cycle = [...chain.slice(chain.indexOf(name)), name].join(" → ");
      return { ok: false, error: `Circular reference: ${cycle}` };
    }
    if (ast instanceof ExprError) {
      const r: ParameterResult = { ok: false, error: ast.message };
      results.set(name, r);
      return r;
    }
    visiting.add(name);
    let r: ParameterResult;
    const failed: string[] = [];
    const deps = new Map<string, Quantity>();
    let cycleError: string | null = null;
    for (const dep of identifiers(ast)) {
      if (!parsed.has(dep)) continue; // reported by evaluate() as unknown
      const d = visit(dep, [...chain, name]);
      if (d.ok) deps.set(dep, d.quantity);
      else if (d.error.startsWith("Circular reference")) cycleError = d.error;
      else failed.push(dep);
    }
    visiting.delete(name);
    if (cycleError) r = { ok: false, error: cycleError };
    else if (failed.length) r = { ok: false, error: `Depends on ${failed.map((f) => `"${f}"`).join(", ")}, which has an error` };
    else {
      try {
        r = { ok: true, quantity: evaluate(ast, (n) => deps.get(n), units) };
      } catch (err) {
        r = { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
    results.set(name, r);
    return r;
  };

  for (const p of params) visit(p.name, []);
  return results;
}
