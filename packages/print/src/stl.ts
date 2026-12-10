import type { WeldedMesh } from "./mesh.js";

function normal(v: Float64Array, a: number, b: number, c: number): [number, number, number] {
  const ux = v[3 * b]! - v[3 * a]!, uy = v[3 * b + 1]! - v[3 * a + 1]!, uz = v[3 * b + 2]! - v[3 * a + 2]!;
  const wx = v[3 * c]! - v[3 * a]!, wy = v[3 * c + 1]! - v[3 * a + 1]!, wz = v[3 * c + 2]! - v[3 * a + 2]!;
  const n: [number, number, number] = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
  const l = Math.hypot(...n) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
}

/** AM-01 binary STL, millimetres. */
export function writeStlBinary(m: WeldedMesh, name = "ForgeCAD"): Uint8Array {
  const n = m.triangles.length / 3;
  const buf = new ArrayBuffer(84 + 50 * n);
  const dv = new DataView(buf);
  const header = new TextEncoder().encode(`ForgeCAD STL: ${name}`.slice(0, 80));
  new Uint8Array(buf, 0, 80).set(header);
  dv.setUint32(80, n, true);
  let o = 84;
  const v = m.vertices;
  for (let i = 0; i < n; i++) {
    const a = m.triangles[3 * i]!, b = m.triangles[3 * i + 1]!, c = m.triangles[3 * i + 2]!;
    for (const x of normal(v, a, b, c)) {
      dv.setFloat32(o, x, true);
      o += 4;
    }
    for (const idx of [a, b, c]) {
      for (let k = 0; k < 3; k++) {
        dv.setFloat32(o, v[3 * idx + k]!, true);
        o += 4;
      }
    }
    dv.setUint16(o, 0, true);
    o += 2;
  }
  return new Uint8Array(buf);
}

/** AM-01 ASCII STL, millimetres. */
export function writeStlAscii(m: WeldedMesh, name = "ForgeCAD"): string {
  const solid = name.replace(/\s+/g, "_");
  const v = m.vertices;
  const f = (x: number) => x.toExponential(6);
  const lines = [`solid ${solid}`];
  for (let i = 0; i < m.triangles.length; i += 3) {
    const a = m.triangles[i]!, b = m.triangles[i + 1]!, c = m.triangles[i + 2]!;
    lines.push(`  facet normal ${normal(v, a, b, c).map(f).join(" ")}`, "    outer loop");
    for (const idx of [a, b, c]) lines.push(`      vertex ${f(v[3 * idx]!)} ${f(v[3 * idx + 1]!)} ${f(v[3 * idx + 2]!)}`);
    lines.push("    endloop", "  endfacet");
  }
  lines.push(`endsolid ${solid}`, "");
  return lines.join("\n");
}
