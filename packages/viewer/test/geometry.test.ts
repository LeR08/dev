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
