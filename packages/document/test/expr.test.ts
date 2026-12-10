import { describe, expect, it } from "vitest";
import {
  ANGLE,
  DEFAULT_UNITS,
  DIMLESS,
  ExprError,
  LENGTH,
  coerce,
  evaluate,
  identifiers,
  parse,
  renameIdentifier,
  type Quantity,
} from "../src/index.js";

const mm = DEFAULT_UNITS;
const inch = { length: "in", angle: "deg" } as const;
const len = (v: number): Quantity => ({ value: v, dims: LENGTH, bare: false });
const num = (v: number): Quantity => ({ value: v, dims: DIMLESS, bare: true });

function val(src: string, scope: Record<string, Quantity> = {}, expected = LENGTH, units = mm): number {
  return coerce(evaluate(parse(src), (n) => scope[n], units), expected, units);
}

describe("expressions", () => {
  it("PRT-20 bare numbers are read in document units", () => {
    expect(val("10")).toBeCloseTo(0.01, 12);
    expect(val("10", {}, LENGTH, inch)).toBeCloseTo(0.254, 12);
    expect(val("45", {}, ANGLE)).toBeCloseTo(Math.PI / 4, 12);
  });

  it("PRT-20 explicit units convert to SI", () => {
    expect(val("1 in")).toBeCloseTo(0.0254, 12);
    expect(val("2.5cm")).toBeCloseTo(0.025, 12);
    expect(val("1 in + 4.6 mm")).toBeCloseTo(0.03, 12);
    expect(val("90°", {}, ANGLE)).toBeCloseTo(Math.PI / 2, 12);
    expect(val("1.5e1 mm")).toBeCloseTo(0.015, 12);
  });

  it("PRT-20 the spec example L = 2*D + 5 works with a length or a plain D", () => {
    expect(val("2*D + 5", { D: len(0.01) })).toBeCloseTo(0.025, 12);
    expect(val("2*D + 5", { D: num(10) })).toBeCloseTo(0.025, 12);
    expect(val("width/2 + 3", { width: len(0.06) })).toBeCloseTo(0.033, 12);
  });

  it("SKT-03 operator precedence, unary minus, power and parentheses", () => {
    expect(val("2 + 3 * 4", {}, DIMLESS)).toBe(14);
    expect(val("(2 + 3) * 4", {}, DIMLESS)).toBe(20);
    expect(val("-2^2", {}, DIMLESS)).toBe(-4);
    expect(val("2^3^2", {}, DIMLESS)).toBe(512);
    expect(val("2pi", {}, DIMLESS)).toBeCloseTo(2 * Math.PI, 12);
  });

  it("PRT-20 functions handle units", () => {
    expect(val("sqrt(a*a + b*b)", { a: len(0.003), b: len(0.004) })).toBeCloseTo(0.005, 12);
    expect(val("atan(1)", {}, ANGLE)).toBeCloseTo(Math.PI / 4, 12);
    expect(val("sin(30)", {}, DIMLESS)).toBeCloseTo(0.5, 12);
    expect(val("cos(pi rad)", {}, DIMLESS)).toBeCloseTo(-1, 12);
    expect(val("max(10, 2 cm)")).toBeCloseTo(0.02, 12);
    expect(val("round(12.6)")).toBeCloseTo(0.013, 12);
    expect(val("atan2(1 mm, 1 mm)", {}, ANGLE)).toBeCloseTo(Math.PI / 4, 12);
  });

  it("PRT-20 unit mismatches are plain errors", () => {
    expect(() => val("10 mm + 5 deg")).toThrow("Cannot add a length and an angle");
    expect(() => val("10 mm * 2 mm")).toThrow("Expected a length, got an area");
    expect(() => val("30 deg")).toThrow("Expected a length, got an angle");
    expect(() => val("1/0", {}, DIMLESS)).toThrow("Division by zero");
    expect(() => val("sqrt(2 mm)")).toThrow(/sqrt/);
  });

  it("SKT-03 syntax errors carry a position", () => {
    expect(() => parse("2 +")).toThrow("Expression is incomplete");
    try {
      parse("2 $ 3");
    } catch (e) {
      expect(e).toBeInstanceOf(ExprError);
      expect((e as ExprError).pos).toBe(2);
    }
    expect(() => parse("(1 + 2")).toThrow('Expected ")"');
    expect(() => val("foo(1)")).toThrow('Unknown function "foo"');
    expect(() => val("W")).toThrow('Unknown parameter "W"');
  });

  it("PRT-20 lists referenced parameters, not constants or units", () => {
    expect([...identifiers(parse("2*D + W/2 + pi + 5 mm"))].sort()).toEqual(["D", "W"]);
  });

  it("PRT-20 renames identifiers but not units", () => {
    expect(renameIdentifier("2*m + m/2 + 3 m", "m", "mass")).toBe("2*mass + mass/2 + 3 m");
    expect(renameIdentifier("D+DD", "D", "X")).toBe("X+DD");
  });
});
