import { describe, expect, it } from "vitest";
import { DEFAULT_UNITS, evaluateParameters } from "../src/index.js";

const ev = (params: Array<[string, string]>) =>
  evaluateParameters(
    params.map(([name, expr]) => ({ name, expr })),
    DEFAULT_UNITS,
  );

describe("parameters", () => {
  it("PRT-20 evaluates in dependency order regardless of table order", () => {
    const r = ev([
      ["L", "2*D + 5"],
      ["D", "10 mm"],
      ["H", "L / 5"],
    ]);
    const L = r.get("L")!;
    expect(L.ok && L.quantity.value).toBeCloseTo(0.025, 12);
    const H = r.get("H")!;
    expect(H.ok && H.quantity.value).toBeCloseTo(0.005, 12);
  });

  it("PRT-20 detects cycles and names them", () => {
    const r = ev([
      ["A", "B + 1"],
      ["B", "C * 2"],
      ["C", "A"],
      ["Z", "4"],
    ]);
    for (const n of ["A", "B", "C"]) {
      const x = r.get(n)!;
      expect(x.ok).toBe(false);
      if (!x.ok) expect(x.error).toMatch(/Circular reference: .*→/);
    }
    expect(r.get("Z")!.ok).toBe(true);
  });

  it("PRT-20 propagates errors to dependants with a plain message", () => {
    const r = ev([
      ["A", "3 +"],
      ["B", "A * 2"],
      ["C", "Q"],
    ]);
    expect(r.get("A")).toMatchObject({ ok: false, error: "Expression is incomplete" });
    expect(r.get("B")).toMatchObject({ ok: false, error: 'Depends on "A", which has an error' });
    expect(r.get("C")).toMatchObject({ ok: false, error: 'Unknown parameter "Q"' });
  });
});
