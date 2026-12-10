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
