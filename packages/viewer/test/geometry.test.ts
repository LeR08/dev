import { describe, expect, it } from "vitest";
import type { MeshData } from "@forgecad/kernel";
import { meshToGeometry, triangleCount } from "../src/geometry.js";

/** Unit square in XY as two B-rep "faces" of one triangle each. */
function square(): MeshData {
  return {
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    faceRanges: new Uint32Array([0, 3, 3, 3]),
    edgeSegments: new Float32Array([0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 1, 0]),
    edgeRanges: new Uint32Array([0, 1, 1, 1]),
    quality: "fine",
  };
}

describe("meshToGeometry", () => {
  it("KRN-05 maps kernel buffers to Three.js geometry without copying", () => {
    const m = square();
    const { faces, edges } = meshToGeometry(m);
    expect(faces.getAttribute("position").array).toBe(m.positions);
    expect(faces.getIndex()!.count).toBe(6);
    expect(edges.getAttribute("position").count).toBe(4);
    expect(faces.boundingBox!.max.x).toBe(1);
    expect(triangleCount(m)).toBe(2);
  });

  it("UI-03 keeps one draw group per B-rep face for later picking", () => {
    const { faces } = meshToGeometry(square());
    expect(faces.groups).toEqual([
      { start: 0, count: 3, materialIndex: 0 },
      { start: 3, count: 3, materialIndex: 0 },
    ]);
  });
});

describe("picking helpers", () => {
  it("UI-03 maps a triangle index to its B-rep face, skipping empty faces", async () => {
    const { rangeIndex } = await import("../src/geometry.js");
    const ranges = [0, 6, 6, 0, 6, 3, 9, 12];
    expect(rangeIndex(ranges, 0)).toBe(0);
    expect(rangeIndex(ranges, 5)).toBe(0);
    expect(rangeIndex(ranges, 6)).toBe(2);
    expect(rangeIndex(ranges, 20)).toBe(3);
    expect(rangeIndex(ranges, 21)).toBe(-1);
  });

  it("UI-03 measures the screen distance to an edge segment", async () => {
    const { segmentDistance2D } = await import("../src/geometry.js");
    expect(segmentDistance2D(5, 3, 0, 0, 10, 0)).toEqual({ d: 3, t: 0.5 });
    expect(segmentDistance2D(-4, 3, 0, 0, 10, 0)).toEqual({ d: 5, t: 0 });
    expect(segmentDistance2D(1, 1, 2, 2, 2, 2).d).toBeCloseTo(Math.SQRT2);
  });
});
