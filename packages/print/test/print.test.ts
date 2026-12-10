import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { createNodeKernel } from "@forgecad/kernel/node";
import { checkMesh, weld, write3mf, writeStlAscii, writeStlBinary } from "../src/index.js";

async function plateWithHole() {
  const k = await createNodeKernel();
  const plate = k.makeBox(0.04, 0.03, 0.01);
  const pin = k.makeCylinder(0.005, 0.03, [0.02, 0.015, -0.01]);
  const part = k.boolean("cut", plate.id, pin.id);
  return { k, part, mesh: k.tessellate(part.id, "fine") };
}

describe("3D print export", () => {
  it("TST-06 the welded mesh of a B-rep part is watertight and outward-facing", async () => {
    const { k, part, mesh } = await plateWithHole();
    const w = weld(mesh);
    const c = checkMesh(w);
    expect(c).toMatchObject({ watertight: true, boundaryEdges: 0, badEdges: 0 });
    const exact = k.massProperties(part.id).volume * 1e9;
    expect(Math.abs(c.volume - exact) / exact).toBeLessThan(1e-3); // chord 0.01 mm
  });

  it("TST-06 a mesh with a missing triangle is not watertight", async () => {
    const { mesh } = await plateWithHole();
    const w = weld(mesh);
    const broken = { vertices: w.vertices, triangles: w.triangles.slice(3) };
    expect(checkMesh(broken)).toMatchObject({ watertight: false, boundaryEdges: 3 });
  });

  it("AM-01 binary STL has the right size, count and units", async () => {
    const { mesh } = await plateWithHole();
    const w = weld(mesh);
    const stl = writeStlBinary(w, "plate");
    const n = w.triangles.length / 3;
    expect(stl.length).toBe(84 + 50 * n);
    const dv = new DataView(stl.buffer);
    expect(dv.getUint32(80, true)).toBe(n);
    let maxX = 0;
    for (let i = 0; i < n; i++) for (let v = 0; v < 3; v++) maxX = Math.max(maxX, dv.getFloat32(84 + 50 * i + 12 + 12 * v, true));
    expect(maxX).toBeCloseTo(40, 3); // millimetres
  });

  it("AM-01 ASCII STL", async () => {
    const { mesh } = await plateWithHole();
    const txt = writeStlAscii(weld(mesh), "my plate");
    expect(txt.startsWith("solid my_plate\n")).toBe(true);
    expect(txt.trimEnd().endsWith("endsolid my_plate")).toBe(true);
    expect(txt.match(/facet normal/g)!.length).toBe(weld(mesh).triangles.length / 3);
  });

  it("AM-01 3MF package: millimetres, colour, one object per body", async () => {
    const { mesh } = await plateWithHole();
    const w = weld(mesh);
    const bytes = write3mf([{ name: "Plate", mesh: w, color: "#336699", material: "PETG" }], "Plate & co");
    const files = unzipSync(bytes);
    expect(Object.keys(files).sort()).toEqual(["3D/3dmodel.model", "[Content_Types].xml", "_rels/.rels"]);
    const model = strFromU8(files["3D/3dmodel.model"]!);
    expect(model).toContain('unit="millimeter"');
    expect(model).toContain('displaycolor="#336699FF"');
    expect(model).toContain("Plate &#38; co");
    expect(model.match(/<triangle /g)!.length).toBe(w.triangles.length / 3);
    expect(model.match(/<object /g)!.length).toBe(1);
  });
});
