import { BufferAttribute, BufferGeometry } from "three";
import type { MeshData } from "@forgecad/kernel";

/**
 * Convert kernel mesh data (metres) into Three.js geometries. One draw group
 * per B-rep face, so later milestones can highlight a face by group index.
 * Pure function: no WebGL needed, unit-tested in Node.
 */
export function meshToGeometry(mesh: MeshData): { faces: BufferGeometry; edges: BufferGeometry } {
  const faces = new BufferGeometry();
  faces.setAttribute("position", new BufferAttribute(mesh.positions, 3));
  faces.setAttribute("normal", new BufferAttribute(mesh.normals, 3));
  faces.setIndex(new BufferAttribute(mesh.indices, 1));
  for (let f = 0; f < mesh.faceRanges.length; f += 2) {
    faces.addGroup(mesh.faceRanges[f]!, mesh.faceRanges[f + 1]!, 0);
  }
  faces.computeBoundingBox();
  faces.computeBoundingSphere();

  const edges = new BufferGeometry();
  edges.setAttribute("position", new BufferAttribute(mesh.edgeSegments, 3));
  edges.computeBoundingSphere();
  return { faces, edges };
}

export function triangleCount(mesh: MeshData): number {
  return mesh.indices.length / 3;
}

/**
 * UI-03: which item a mesh element belongs to. `ranges` holds pairs
 * (first, count) in ascending order (faceRanges counts indices, edgeRanges
 * counts segments). Returns -1 when `at` falls outside every range.
 */
export function rangeIndex(ranges: ArrayLike<number>, at: number): number {
  let lo = 0;
  let hi = ranges.length / 2 - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const first = ranges[2 * mid]!;
    const count = ranges[2 * mid + 1]!;
    if (at < first) hi = mid - 1;
    else if (at >= first + count) {
      // Empty ranges share their start with the next one: keep searching right.
      lo = mid + 1;
    } else return mid;
  }
  return -1;
}

/**
 * Distance in pixels from (px, py) to the 2D segment a-b, and the parameter
 * (0..1) of the closest point.
 */
export function segmentDistance2D(px: number, py: number, ax: number, ay: number, bx: number, by: number): { d: number; t: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return { d: Math.hypot(px - (ax + t * dx), py - (ay + t * dy)), t };
}
