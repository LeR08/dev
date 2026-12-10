import { describe, expect, it } from "vitest";
import { KernelError, TESSELLATION, type MeshData } from "../src/index.js";
import { newKernel } from "./helpers.js";

const MM = 1e-3;

function meshVolume(m: MeshData): number {
  // Divergence theorem on the closed triangle mesh.
  let v = 0;
  const p = m.positions;
  for (let i = 0; i < m.indices.length; i += 3) {
    const a = 3 * m.indices[i]!, b = 3 * m.indices[i + 1]!, c = 3 * m.indices[i + 2]!;
    v +=
      p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) -
      p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) +
      p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!);
  }
  return v / 6;
}

describe("OcctKernel", () => {
  it("KRN-01 builds an exact, valid B-rep box with correct topology", async () => {
    const k = await newKernel();
    const box = k.makeBox(10 * MM, 20 * MM, 30 * MM);
    expect(box.valid).toBe(true);
    expect(box).toMatchObject({ solids: 1, faces: 6, edges: 12, vertices: 8 });
    expect(box.bbox.min[0]).toBeCloseTo(0, 6);
    expect(box.bbox.max[2]).toBeCloseTo(0.03, 6);
    expect(k.info().tolerance).toBe(1e-7);
  });

  it("KRN-01 honours the box origin", async () => {
    const k = await newKernel();
    const box = k.makeBox(MM, MM, MM, [0.1, -0.2, 0.3]);
    expect(box.bbox.min[0]).toBeCloseTo(0.1, 6);
    expect(box.bbox.min[1]).toBeCloseTo(-0.2, 6);
    expect(box.bbox.max[2]).toBeCloseTo(0.301, 6);
  });

  it("KRN-01 rejects degenerate boxes with a plain message", async () => {
    const k = await newKernel();
    expect(() => k.makeBox(0, 1, 1)).toThrow(KernelError);
    expect(() => k.makeBox(1, Number.NaN, 1)).toThrow(/dy must be a length/);
    expect(k.liveShapes()).toBe(0);
  });

  it("KRN-06 mass properties of a box match the analytic values", async () => {
    const k = await newKernel();
    const a = 10 * MM, b = 20 * MM, c = 30 * MM;
    const { id } = k.makeBox(a, b, c);
    const rho = 2700; // aluminium
    const mp = k.massProperties(id, rho);
    const vol = a * b * c;
    expect(mp.volume).toBeCloseTo(vol, 15);
    expect(Math.abs(mp.volume - vol) / vol).toBeLessThan(1e-9);
    expect(mp.area).toBeCloseTo(2 * (a * b + b * c + a * c), 12);
    expect(mp.mass).toBeCloseTo(vol * rho, 12);
    expect(mp.centreOfMass[0]).toBeCloseTo(a / 2, 9);
    expect(mp.centreOfMass[1]).toBeCloseTo(b / 2, 9);
    expect(mp.centreOfMass[2]).toBeCloseTo(c / 2, 9);
    const m = mp.mass;
    const rel = (x: number, y: number) => Math.abs(x - y) / y;
    expect(rel(mp.inertia[0], (m * (b * b + c * c)) / 12)).toBeLessThan(1e-9);
    expect(rel(mp.inertia[4], (m * (a * a + c * c)) / 12)).toBeLessThan(1e-9);
    expect(rel(mp.inertia[8], (m * (a * a + b * b)) / 12)).toBeLessThan(1e-9);
    // Principal axes of a box at its centroid: products of inertia vanish.
    for (const i of [1, 2, 3, 5, 6, 7]) expect(Math.abs(mp.inertia[i]!)).toBeLessThan(1e-12);
  });

  it("KRN-05 tessellates into a closed, outward-facing mesh at both levels", async () => {
    const k = await newKernel();
    const { id } = k.makeBox(10 * MM, 20 * MM, 30 * MM);
    for (const q of ["coarse", "fine"] as const) {
      const mesh = k.tessellate(id, q);
      expect(mesh.quality).toBe(q);
      expect(mesh.faceRanges.length).toBe(6 * 2);
      expect(mesh.indices.length % 3).toBe(0);
      expect(mesh.positions.length).toBe(mesh.normals.length);
      // Positive signed volume => triangles wound outward (face orientation honoured).
      expect(meshVolume(mesh)).toBeCloseTo(6e-6, 9);
      expect(mesh.edgeRanges.length).toBe(12 * 2);
      expect(mesh.edgeSegments.length).toBeGreaterThanOrEqual(12 * 6);
    }
  });

  it("KRN-05 tessellation parameters match the specification", () => {
    expect(TESSELLATION.coarse.chord).toBe(1e-4);
    expect(TESSELLATION.fine.chord).toBe(1e-5);
  });

  it("KRN-08 releases shapes and reports unknown handles", async () => {
    const k = await newKernel();
    const { id } = k.makeBox(MM, MM, MM);
    expect(k.liveShapes()).toBe(1);
    k.release(id);
    expect(k.liveShapes()).toBe(0);
    expect(() => k.summary(id)).toThrow(/Unknown shape/);
  });
});
