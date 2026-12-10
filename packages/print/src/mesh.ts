import type { MeshData } from "@forgecad/kernel";

/** A triangle soup welded into an indexed mesh, in millimetres. */
export interface WeldedMesh {
  vertices: Float64Array;
  triangles: Uint32Array;
}

/**
 * Merge vertices closer than `tol` (mm). The display mesh duplicates vertices
 * along B-rep edges (one copy per face); printing formats need them shared.
 */
export function weld(mesh: MeshData, tol = 1e-4): WeldedMesh {
  const scale = 1000; // m -> mm
  const key = (x: number, y: number, z: number) => `${Math.round(x / tol)},${Math.round(y / tol)},${Math.round(z / tol)}`;
  const map = new Map<string, number>();
  const verts: number[] = [];
  const remap = new Uint32Array(mesh.positions.length / 3);
  for (let i = 0; i < remap.length; i++) {
    const x = mesh.positions[3 * i]! * scale;
    const y = mesh.positions[3 * i + 1]! * scale;
    const z = mesh.positions[3 * i + 2]! * scale;
    const k = key(x, y, z);
    let idx = map.get(k);
    if (idx === undefined) {
      idx = verts.length / 3;
      map.set(k, idx);
      verts.push(x, y, z);
    }
    remap[i] = idx;
  }
  const tris: number[] = [];
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const a = remap[mesh.indices[t]!]!, b = remap[mesh.indices[t + 1]!]!, c = remap[mesh.indices[t + 2]!]!;
    if (a !== b && b !== c && a !== c) tris.push(a, b, c); // drop slivers collapsed by welding
  }
  return { vertices: new Float64Array(verts), triangles: new Uint32Array(tris) };
}

export interface MeshCheck {
  triangles: number;
  /** Every edge is shared by exactly two triangles with opposite directions. */
  watertight: boolean;
  /** Edges used by one triangle only (holes). */
  boundaryEdges: number;
  /** Edges used by more than two triangles, or twice in the same direction. */
  badEdges: number;
  /** mm^3, positive for outward-facing triangles. */
  volume: number;
}

/** AM-02 / TST-06: watertightness and orientation check of a welded mesh. */
export function checkMesh(m: WeldedMesh): MeshCheck {
  const edges = new Map<string, number>(); // directed edge -> count
  const t = m.triangles;
  for (let i = 0; i < t.length; i += 3) {
    for (const [a, b] of [
      [t[i]!, t[i + 1]!],
      [t[i + 1]!, t[i + 2]!],
      [t[i + 2]!, t[i]!],
    ] as const) {
      const k = `${a}>${b}`;
      edges.set(k, (edges.get(k) ?? 0) + 1);
    }
  }
  let boundary = 0;
  let bad = 0;
  for (const [k, n] of edges) {
    const [a, b] = k.split(">");
    const back = edges.get(`${b}>${a}`) ?? 0;
    if (n > 1) bad++;
    else if (back === 0) boundary++;
  }
  let vol = 0;
  const v = m.vertices;
  for (let i = 0; i < t.length; i += 3) {
    const a = 3 * t[i]!, b = 3 * t[i + 1]!, c = 3 * t[i + 2]!;
    vol +=
      v[a]! * (v[b + 1]! * v[c + 2]! - v[b + 2]! * v[c + 1]!) -
      v[a + 1]! * (v[b]! * v[c + 2]! - v[b + 2]! * v[c]!) +
      v[a + 2]! * (v[b]! * v[c + 1]! - v[b + 1]! * v[c]!);
  }
  return { triangles: t.length / 3, watertight: boundary === 0 && bad === 0, boundaryEdges: boundary, badEdges: bad, volume: vol / 6 };
}
