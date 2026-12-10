import { describe, expect, it } from "vitest";
import { KernelError } from "../src/index.js";
import { newKernel } from "./helpers.js";

const MM = 1e-3;
const rel = (a: number, b: number) => Math.abs(a - b) / Math.abs(b);

describe("primitives and booleans", () => {
  it("KRN-01 cylinder and sphere have analytic volumes", async () => {
    const k = await newKernel();
    const cyl = k.makeCylinder(5 * MM, 20 * MM);
    expect(cyl).toMatchObject({ solids: 1, faces: 3, valid: true });
    expect(rel(k.massProperties(cyl.id).volume, Math.PI * 25e-6 * 20e-3)).toBeLessThan(1e-9);
    const sph = k.makeSphere(10 * MM, [0, 0, 0.05]);
    expect(rel(k.massProperties(sph.id).volume, (4 / 3) * Math.PI * 1e-6)).toBeLessThan(1e-6);
    expect(sph.bbox.min[2]).toBeCloseTo(0.04, 6);
  });

  it("KRN-01 cylinder axis is honoured", async () => {
    const k = await newKernel();
    const cyl = k.makeCylinder(MM, 10 * MM, [0, 0, 0], [1, 0, 0]);
    expect(cyl.bbox.max[0]).toBeCloseTo(0.01, 6);
    expect(cyl.bbox.max[2]).toBeCloseTo(0.001, 6);
    expect(() => k.makeCylinder(MM, MM, [0, 0, 0], [0, 0, 0])).toThrow(/non-zero vector/);
  });

  it("KRN-02 subtract a through hole from a plate", async () => {
    const k = await newKernel();
    const plate = k.makeBox(40 * MM, 40 * MM, 10 * MM);
    const pin = k.makeCylinder(5 * MM, 30 * MM, [20 * MM, 20 * MM, -10 * MM]);
    const r = k.boolean("cut", plate.id, pin.id);
    expect(r.valid).toBe(true);
    expect(r.faces).toBe(7); // 6 box faces + 1 hole wall (a single periodic cylindrical face)
    const expected = 40 * 40 * 10 * 1e-9 - Math.PI * 25e-6 * 10e-3;
    expect(rel(k.massProperties(r.id).volume, expected)).toBeLessThan(1e-9);
  });

  it("KRN-02 union merges coplanar faces (UnifySameDomain)", async () => {
    const k = await newKernel();
    const a = k.makeBox(10 * MM, 10 * MM, 10 * MM);
    const b = k.makeBox(10 * MM, 10 * MM, 10 * MM, [10 * MM, 0, 0]);
    const r = k.boolean("fuse", a.id, b.id);
    expect(r).toMatchObject({ solids: 1, faces: 6, edges: 12, valid: true });
    expect(rel(k.massProperties(r.id).volume, 2e-6)).toBeLessThan(1e-9);
  });

  it("KRN-02 intersect keeps the common volume", async () => {
    const k = await newKernel();
    const a = k.makeBox(10 * MM, 10 * MM, 10 * MM);
    const b = k.makeBox(10 * MM, 10 * MM, 10 * MM, [5 * MM, 5 * MM, 5 * MM]);
    const r = k.boolean("common", a.id, b.id);
    expect(rel(k.massProperties(r.id).volume, 125e-9)).toBeLessThan(1e-9);
  });

  it("KRN-02 reports empty results in plain words", async () => {
    const k = await newKernel();
    const a = k.makeBox(MM, MM, MM);
    const big = k.makeBox(10 * MM, 10 * MM, 10 * MM, [-5 * MM, -5 * MM, -5 * MM]);
    const far = k.makeBox(MM, MM, MM, [1, 1, 1]);
    expect(() => k.boolean("cut", a.id, big.id)).toThrow("Subtract removes the whole body");
    let err: unknown;
    try {
      k.boolean("common", a.id, far.id);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(KernelError);
    expect((err as KernelError).code).toBe("EMPTY_RESULT");
  });

  it("KRN-01 translate copies a shape", async () => {
    const k = await newKernel();
    const a = k.makeBox(MM, MM, MM);
    const t = k.translate(a.id, [0.1, 0, 0]);
    expect(t.bbox.min[0]).toBeCloseTo(0.1, 6);
    expect(k.summary(a.id).bbox.min[0]).toBeCloseTo(0, 6);
  });
});

describe("STEP", () => {
  it("TST-04 STEP round trip keeps volume and face count", async () => {
    const k = await newKernel();
    const plate = k.makeBox(40 * MM, 30 * MM, 8 * MM);
    const pin = k.makeCylinder(4 * MM, 20 * MM, [15 * MM, 15 * MM, -5 * MM]);
    const part = k.boolean("cut", plate.id, pin.id);
    const step = k.exportStep(part.id);
    expect(step).toMatch(/^ISO-10303-21;/);
    expect(step).toMatch(/SI_UNIT\(\.MILLI\.,\.METRE\.\)/);
    const back = k.importStep(step);
    expect(back.faces).toBe(part.faces);
    expect(rel(k.massProperties(back.id).volume, k.massProperties(part.id).volume)).toBeLessThan(1e-6);
    expect(back.bbox.max[0]).toBeCloseTo(0.04, 5);
  });

  it("TST-04 rejects garbage", async () => {
    const k = await newKernel();
    expect(() => k.importStep("hello")).toThrow(KernelError);
  });
});
